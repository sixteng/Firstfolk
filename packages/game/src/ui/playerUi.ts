import baseProduction from '@game/mod-base/production.json';
import type { LogisticsSnapshot } from '@game/logistics';
import type { PopulationSnapshot } from '@game/population';
import type { ProductionSnapshot } from '@game/production';
import type { Highlight, Renderer } from '@game/renderer';
import type { Snapshot } from '@game/sim';
import type { TimeSnapshot } from '@game/time';
import type { ConsoleResult } from '../console/format';
import { el, UI_CSS } from './dom';
import type { BuildRejection, WorldSnapshot } from '@game/world';
import {
  canBuildQuery,
  MapIndex,
  placeCommand,
  placementVerdict,
  reasonText,
  tilesAround,
  type Blueprint,
  type Thing,
} from './placement';

export interface PlayerUiHost {
  renderer: Renderer;
  canvas: HTMLCanvasElement;
  root: HTMLElement;
  /**
   * Run console input in the simulation worker. Every player action is a dev
   * console line, so it goes through the same sim command (and into `history`
   * for replays) as if typed.
   */
  sim(input: string): Promise<ConsoleResult>;
}

export interface PlayerUi {
  update(snapshot: Snapshot): void;
  /**
   * Back out of what the player is doing (placing, the build palette, a
   * selection), as Escape does. False if there was nothing to back out of.
   */
  cancel(): boolean;
  /** For agents: what the UI shows right now. */
  state(): { placing: Blueprint | null; selected: Thing | null; hover: { col: number; row: number } | null };
}

// Labels come from the base mod's data. Ids a mod adds show as their id.
const BUILDING_NAMES = new Map(baseProduction.buildings.map((b) => [b.id, b.name]));
const GOOD_NAMES = new Map(baseProduction.goods.map((g) => [g.id, g.name]));
const TIERS = [...baseProduction.rationTiers].sort((a, b) => a.rank - b.rank);
const buildingName = (id: string) => BUILDING_NAMES.get(id) ?? id;
const goodName = (id: string) => GOOD_NAMES.get(id) ?? id;

const STATUS_TEXT: Record<number, string> = {
  0: 'Working',
  1: 'No workers',
  2: 'No tools',
  3: 'No depot reaches it',
  4: 'Idle: Keep targets met',
  5: 'Out of season',
  6: 'No resource nearby',
  7: 'Waiting for inputs',
  8: 'Waiting for food',
  9: 'Doorstep full',
};

/** A click that moved less than this many pixels is a click, not a pan. */
const CLICK_SLOP = 5;
/** How often open panels ask the simulation for details. */
const POLL_MS = 1000;

const blueprintName = (b: Blueprint) =>
  b.kind === 'found'
    ? 'Headquarters'
    : b.kind === 'house'
      ? 'House'
      : b.kind === 'depot'
        ? 'Depot'
        : buildingName(b.building);

/**
 * The player's mouse-driven UI: HUD, build menu, selection panels and the
 * network panel. It never touches simulation state: it reads snapshots and
 * queries, and every action is a console command.
 */
export function createPlayerUi(host: PlayerUiHost): PlayerUi {
  const { renderer, canvas, root } = host;
  document.head.append(el('style', {}, UI_CSS));

  // ---- State ------------------------------------------------------------
  let index = new MapIndex({});
  let snap: { time?: TimeSnapshot; population?: PopulationSnapshot; logistics?: LogisticsSnapshot } = {};
  let placing: Blueprint | null = null;
  let selected: Thing | null = null;
  let hover: { col: number; row: number } | null = null;
  let networkOpen = false;
  /** True once the first snapshot arrived. */
  let started = false;
  let network = 0;
  let buildingTypes: { id: string; maxWorkers: number; upgradeLevels: number }[] = [];
  /**
   * The simulation's build rules' answers (a reason code, or null for yes), by
   * `can-build` query. Forgotten whenever something is built or removed.
   */
  const verdicts = new Map<string, string | null>();
  const verdictsAsked = new Map<string, Promise<void>>();
  let thingsSignature = '';
  /** The last build-rule rejection the player was told about; -1 before the first snapshot. */
  let lastRejection = -1;

  // ---- Elements ---------------------------------------------------------
  // Everything sits in one root with the "village workshop" style (ui/theme.css).
  const uiRoot = el('div', { id: 'ui-root', class: 'ff' });
  const topbar = el('div', { id: 'ui-top', class: 'ff-bar' });
  const buildBar = el('div', { id: 'ui-build', class: 'ff-bar' });
  const palette = el('div', { id: 'ui-palette', class: 'ff-bar', hidden: true });
  const info = el('div', { id: 'ui-info', class: 'ui-panel ff-panel', hidden: true });
  const netPanel = el('div', { id: 'ui-network', class: 'ui-panel ff-panel', hidden: true });
  const tip = el('div', { id: 'ui-tip', class: 'ff-tip', hidden: true });
  const toast = el('div', { id: 'ui-toast', class: 'ff-toast bad', hidden: true });
  uiRoot.append(topbar, palette, buildBar, info, netPanel, tip, toast);
  root.append(uiRoot);

  let toastTimer = 0;
  const say = (text: string) => {
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => (toast.hidden = true), 3500);
  };

  /** Send one console line; show a failure to the player. */
  const send = async (line: string): Promise<ConsoleResult> => {
    const result = await host.sim(line);
    if (!result.ok) say(result.text.replace(/^error: /, ''));
    return result;
  };
  const query = async <T>(line: string): Promise<T | null> => {
    const result = await host.sim(line);
    return result.ok ? (result.value as T) : null;
  };

  // ---- Build menu -------------------------------------------------------
  const startPlacing = (b: Blueprint) => {
    placing = b;
    selected = null;
    palette.hidden = true;
    renderInfo();
    renderBuildBar();
    refreshHighlights();
  };
  const stopPlacing = () => {
    placing = null;
    tip.hidden = true;
    renderBuildBar();
    refreshHighlights();
  };
  const isPlacing = (b: Blueprint) =>
    placing !== null &&
    placing.kind === b.kind &&
    (b.kind !== 'building' || (placing.kind === 'building' && placing.building === b.building));

  const tool = (label: string, b: Blueprint, hint: string) => {
    const button = el('button', { class: isPlacing(b) ? 'active' : '', title: hint }, label);
    button.onclick = () => (isPlacing(b) ? stopPlacing() : startPlacing(b));
    return button;
  };

  function renderBuildBar(): void {
    // Until the first snapshot we don't know whether the game founded the settlement itself.
    if (!started) {
      buildBar.hidden = true;
      return;
    }
    buildBar.hidden = false;
    buildBar.replaceChildren(
      ...(index.founded
        ? []
        : [
            tool(
              'Found settlement',
              { kind: 'found' },
              'Place your headquarters: the first settlers live here',
            ),
          ]),
      tool('Depot', { kind: 'depot' }, 'Porters and storage. Depots whose areas touch form a network'),
      tool('House', { kind: 'house' }, 'Homes for settlers'),
      (() => {
        const b = el(
          'button',
          { class: palette.hidden ? '' : 'active', title: 'Production buildings (B)' },
          'Buildings ▴',
        );
        b.onclick = () => {
          palette.hidden = !palette.hidden;
          renderBuildBar();
        };
        return b;
      })(),
      (() => {
        const b = el(
          'button',
          { class: networkOpen ? 'active' : '', title: 'Stock, Keep targets, rations (N)' },
          'Network',
        );
        b.onclick = () => toggleNetwork();
        return b;
      })(),
    );
    palette.replaceChildren(
      ...[...buildingTypes]
        .sort((a, b) => (buildingName(a.id) < buildingName(b.id) ? -1 : 1))
        .map((t) =>
          tool(buildingName(t.id), { kind: 'building', building: t.id }, `${t.maxWorkers} workers`),
        ),
    );
  }

  // ---- HUD --------------------------------------------------------------
  function renderTop(): void {
    const parts: string[] = [];
    const d = snap.time?.date;
    if (d) parts.push(`Year ${d.year + 1} · ${capital(d.seasonName)}, day ${d.day + 1}`);
    const nets = snap.population?.networks ?? [];
    let pop = 0;
    let capacity = 0;
    let freeSettlers = 0;
    let porters = 0;
    for (const n of nets) {
      pop += n.pop;
      capacity += n.capacity;
      freeSettlers += n.free;
      porters += n.porters;
    }
    parts.push(`Settlers ${pop} / ${capacity}`, `Idle ${freeSettlers}`, `Porters ${porters}`);
    const cold = nets.reduce((sum, n) => sum + n.coldHouses, 0);
    if (cold > 0) parts.push(`${cold} cold homes`);
    const text = parts.join('|');
    if (text === lastTop) return;
    lastTop = text;
    // A chip per figure; the dot's colour says what kind of figure it is.
    const dots = ['var(--ff-grass)', 'var(--ff-plank)', 'var(--ff-parchment-shade)', 'var(--ff-thatch)'];
    topbar.replaceChildren(
      ...parts.map((part, i) =>
        el(
          'span',
          { class: 'ff-chip' },
          el('i', { style: `--good: ${i < dots.length ? dots[i] : 'var(--ff-tile)'}` }),
          part,
        ),
      ),
    );
  }
  let lastTop = '';

  // ---- Highlights -------------------------------------------------------
  let lastHighlights = '';
  function refreshHighlights(): void {
    const list: Highlight[] = [];
    // Until the renderer draws buildings, mark where things stand.
    for (const t of index.things.values()) list.push({ col: t.col, row: t.row, style: 'site' });
    if (selected?.kind === 'depot') {
      for (const tile of tilesAround(selected.col, selected.row, selected.info.radius))
        list.push({ ...tile, style: 'area' });
    }
    if (selected) list.push({ col: selected.col, row: selected.row, style: 'selected' });
    if (placing && hover) {
      if (placing.kind === 'depot') {
        for (const tile of tilesAround(hover.col, hover.row, 6)) list.push({ ...tile, style: 'area' });
      } else {
        for (const d of index.depots)
          for (const tile of tilesAround(d.col, d.row, d.radius)) list.push({ ...tile, style: 'area' });
      }
      const check = placementAt(hover.col, hover.row);
      list.push({ ...hover, style: check.ok ? 'valid' : 'invalid' });
    } else if (hover) {
      list.push({ ...hover, style: 'hover' });
    }
    const signature = list.map((h) => `${h.col},${h.row},${h.style}`).join(';');
    if (signature === lastHighlights) return;
    lastHighlights = signature;
    renderer.setHighlights(list);
  }

  /** Ask the simulation's build rules about a tile once; resolves when the answer is in. */
  function askRules(blueprint: Blueprint, col: number, row: number): Promise<void> {
    const k = canBuildQuery(blueprint, col, row);
    let asked = verdictsAsked.get(k);
    if (!asked) {
      asked = query<{ reason: string | null }>(k).then((v) => {
        // An answer for a map that changed meanwhile is stale: ask again next time.
        if (verdictsAsked.get(k) !== asked) return;
        verdicts.set(k, v ? v.reason : 'off-map');
        if (placing && hover && canBuildQuery(placing, hover.col, hover.row) === k) onHover();
      });
      verdictsAsked.set(k, asked);
    }
    return asked;
  }
  function placementAt(col: number, row: number) {
    const k = canBuildQuery(placing!, col, row);
    if (!verdicts.has(k)) void askRules(placing!, col, row);
    return placementVerdict(verdicts.get(k));
  }

  /**
   * Place the current blueprint on a tile, waiting for the rules' answer if it
   * is still on its way. The simulation checks the command again when it runs.
   */
  async function placeAt(col: number, row: number, keepTool: boolean): Promise<void> {
    const blueprint = placing;
    if (!blueprint) return;
    const k = canBuildQuery(blueprint, col, row);
    // An answer can go stale on its way if the map changes; then ask again.
    for (let tries = 0; tries < 3 && !verdicts.has(k); tries++) await askRules(blueprint, col, row);
    // The player may have picked another tool meanwhile.
    if (placing !== blueprint) return;
    const check = placementVerdict(verdicts.get(k));
    if (!check.ok) {
      say(check.reason);
      return;
    }
    void send(placeCommand(blueprint, col, row));
    // Shift keeps the tool for placing more; the HQ is placed once.
    if (!keepTool || blueprint.kind === 'found') stopPlacing();
  }

  // ---- Pointer ----------------------------------------------------------
  let down: { x: number; y: number; button: number } | null = null;
  let pointer = { x: 0, y: 0 };
  let hoverQueued = false;
  /** False once the pointer left the map (for a panel, the build bar, another window). */
  let pointerOnMap = false;

  function onHover(): void {
    hoverQueued = false;
    const rect = canvas.getBoundingClientRect();
    hover = pointerOnMap ? renderer.pickTile(pointer.x - rect.left, pointer.y - rect.top) : null;
    if (placing && hover) {
      const check = placementAt(hover.col, hover.row);
      tip.textContent = check.ok
        ? `${blueprintName(placing)}: click to place · right-click to stop`
        : `${blueprintName(placing)}: ${check.reason}`;
      tip.className = `ff-tip ${check.ok ? 'ok' : 'bad'}`;
      tip.style.left = `${Math.min(pointer.x + 16, window.innerWidth - 300)}px`;
      tip.style.top = `${pointer.y + 18}px`;
      tip.hidden = false;
    } else {
      tip.hidden = true;
    }
    refreshHighlights();
  }

  const queueHover = () => {
    if (!hoverQueued) {
      hoverQueued = true;
      requestAnimationFrame(onHover);
    }
  };
  canvas.addEventListener('pointermove', (e) => {
    pointer = { x: e.clientX, y: e.clientY };
    pointerOnMap = true;
    queueHover();
  });
  // Zooming moves the map under a still pointer.
  canvas.addEventListener('wheel', queueHover, { passive: true });
  canvas.addEventListener('pointerleave', () => {
    pointerOnMap = false;
    hover = null;
    tip.hidden = true;
    refreshHighlights();
  });
  canvas.addEventListener('pointerdown', (e) => {
    down = { x: e.clientX, y: e.clientY, button: e.button };
  });
  canvas.addEventListener('pointerup', (e) => {
    const start = down;
    down = null;
    if (!start || Math.hypot(e.clientX - start.x, e.clientY - start.y) > CLICK_SLOP) return;
    const rect = canvas.getBoundingClientRect();
    const tile = renderer.pickTile(e.clientX - rect.left, e.clientY - rect.top);
    if (start.button === 2) {
      if (placing) stopPlacing();
      else select(null);
      return;
    }
    if (start.button !== 0 || !tile) return;
    if (placing) {
      void placeAt(tile.col, tile.row, e.shiftKey);
      return;
    }
    select(index.at(tile.col, tile.row) ?? null);
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    // Escape goes through cancel(), which the game shell calls before it opens its menu.
    if (e.key === 'b' || e.key === 'B') {
      palette.hidden = !palette.hidden;
      renderBuildBar();
    } else if (e.key === 'n' || e.key === 'N') {
      toggleNetwork();
    }
  });

  // ---- Selection panel --------------------------------------------------
  let detail: Record<string, unknown> | null = null;
  let confirmRemove = false;

  function select(thing: Thing | null): void {
    selected = thing;
    detail = null;
    confirmRemove = false;
    lastInfo = '';
    renderInfo();
    refreshHighlights();
    void pollDetail();
  }

  async function pollDetail(): Promise<void> {
    if (selected?.kind !== 'building') return;
    const id = selected.id;
    const value = await query<Record<string, unknown>>(`building ${id}`);
    if (selected?.kind === 'building' && selected.id === id) {
      detail = value;
      renderInfo();
    }
  }

  const row = (label: string, ...value: (Node | string)[]) =>
    el('div', { class: 'row' }, el('span', { class: 'label' }, label), el('span', {}, ...value));
  const button = (label: string, line: string, title = '') => {
    const b = el('button', { title }, label);
    b.onclick = () => void send(line);
    return b;
  };
  const stepper = (value: string, minus: string | null, plus: string | null) =>
    el(
      'span',
      { class: 'stepper' },
      minus ? button('−', minus) : el('button', { disabled: true }, '−'),
      el('b', {}, value),
      plus ? button('+', plus) : el('button', { disabled: true }, '+'),
    );
  const goodsList = (goods: Record<string, number> | undefined) => {
    const entries = Object.entries(goods ?? {}).filter(([, n]) => n > 0);
    return entries.length === 0 ? '—' : entries.map(([g, n]) => `${n} ${goodName(g)}`).join(', ');
  };
  const removeButton = (line: string, what: string) => {
    const b = el('button', { class: 'danger' }, confirmRemove ? `Really remove? ${what}` : 'Remove');
    b.onclick = () => {
      if (!confirmRemove) {
        confirmRemove = true;
        lastInfo = '';
        renderInfo();
        return;
      }
      void send(line);
      select(null);
    };
    return b;
  };

  let lastInfo = '';
  /** Don't rebuild the panel under a pressed mouse button, or the click is lost. */
  let pressingInfo = false;
  info.addEventListener('pointerdown', () => (pressingInfo = true));
  window.addEventListener('pointerup', () => (pressingInfo = false));

  function renderInfo(): void {
    if (!selected) {
      info.hidden = true;
      return;
    }
    const signature = JSON.stringify([selected, detail, confirmRemove, network]);
    if (signature === lastInfo || pressingInfo) return;
    lastInfo = signature;
    info.hidden = false;
    const close = el('button', { class: 'close', title: 'Close (Esc)' }, '✕');
    close.onclick = () => select(null);
    const body: Node[] = [];
    const t = selected;
    if (t.kind === 'building') {
      const b = t.info;
      const type = buildingTypes.find((x) => x.id === b.type);
      body.push(
        el('div', { class: 'ff-title' }, buildingName(b.type), close),
        row('Level', `${b.level + 1}${type ? ` of ${type.upgradeLevels + 1}` : ''}`),
        row(
          'Status',
          el('span', { class: b.status === 0 ? 'good' : 'warn' }, STATUS_TEXT[b.status] ?? String(b.status)),
        ),
        row(
          'Workers',
          stepper(
            `${b.workers} / ${b.workersWanted}`,
            b.workersWanted > 0 ? `workers ${b.id} ${b.workersWanted - 1}` : null,
            b.workersWanted < b.maxWorkers ? `workers ${b.id} ${b.workersWanted + 1}` : null,
          ),
          el('span', { class: 'dim' }, ` max ${b.maxWorkers}`),
        ),
        row(
          'Making',
          b.recipe
            ? el('span', {}, b.recipe, ' ', el('progress', { max: 100, value: b.percent }))
            : el('span', { class: 'dim' }, 'nothing'),
        ),
        row('Fed', b.rationTier ? capital(b.rationTier) : '—'),
        row(
          'Ration cap',
          rationSelect(b.id, (detail?.['rationOverride'] as string | null | undefined) ?? null),
        ),
      );
      if (detail) {
        body.push(
          row('Inputs', goodsList(detail['buffer'] as Record<string, number>)),
          row('Doorstep', goodsList(detail['doorstep'] as Record<string, number>)),
        );
      }
      const actions = el('div', { class: 'actions' });
      if (!type || b.level < type.upgradeLevels)
        actions.append(button('Upgrade', `upgrade ${b.id}`, 'More workers'));
      actions.append(removeButton(`remove ${b.id}`, 'Its goods are lost'));
      body.push(actions);
    } else if (t.kind === 'house') {
      const h = t.info;
      body.push(
        el('div', { class: 'ff-title' }, h.quarters ? 'Headquarters' : 'House', close),
        row('Level', h.quarters ? 'quarters' : String(h.level + 1)),
        row('Residents', `${h.residents} / ${h.capacity}`),
        row('Firewood', String(h.firewood)),
        row(
          'Network',
          h.network >= 0 ? String(h.network) : el('span', { class: 'warn' }, 'none: no depot reaches it'),
        ),
      );
      if (h.cold) body.push(el('div', { class: 'warn' }, 'Cold: short of firewood'));
      if (h.upgrading) body.push(el('div', { class: 'dim' }, 'Upgrading: waiting for goods'));
      const actions = el('div', { class: 'actions' });
      if (!h.quarters && !h.upgrading) actions.append(button('Upgrade', `upgrade-house ${h.id}`));
      actions.append(removeButton(`remove-house ${h.id}`, 'Residents without a home leave'));
      body.push(actions);
    } else {
      const d = t.info;
      body.push(
        el('div', { class: 'ff-title' }, 'Depot', close),
        row('Level', String(d.level + 1)),
        row('Network', String(d.network)),
        row(
          'Porters',
          stepper(
            `${d.staff} / ${d.wanted}`,
            d.wanted > 0 ? `porters ${d.id} ${d.wanted - 1}` : null,
            `porters ${d.id} ${d.wanted + 1}`,
          ),
          el('span', { class: 'dim' }, ` granted ${d.granted}`),
        ),
        row(
          'Priority',
          stepper(
            String(d.priority),
            d.priority > -9 ? `priority ${d.id} ${d.priority - 1}` : null,
            d.priority < 9 ? `priority ${d.id} ${d.priority + 1}` : null,
          ),
        ),
        row('Area', `${d.radius} tiles`),
        row('Stock', goodsList(d.stock)),
      );
      const actions = el('div', { class: 'actions' });
      actions.append(button('Upgrade', `upgrade-depot ${d.id}`, 'More storage, porters and a larger area'));
      const net = el('button', {}, 'Network…');
      net.onclick = () => {
        network = d.network;
        if (!networkOpen) toggleNetwork();
        else void pollNetwork();
      };
      actions.append(net, removeButton(`remove-depot ${d.id}`, 'Its stock is lost'));
      body.push(actions);
    }
    info.replaceChildren(...body);
  }

  function rationSelect(id: number, override: string | null): HTMLSelectElement {
    const select = el(
      'select',
      {},
      el('option', { value: 'network' }, 'Network setting'),
      ...TIERS.map((t) => el('option', { value: t.id }, t.name)),
    );
    select.value = override ?? 'network';
    select.onchange = () => void send(`building-ration ${id} ${select.value}`).then(() => pollDetail());
    return select;
  }

  // ---- Network panel ----------------------------------------------------
  let netData: {
    stock: { good: string; stock: number; keep: number }[];
    settings: { rationCaps: Record<string, string> } | null;
  } | null = null;

  function toggleNetwork(): void {
    networkOpen = !networkOpen;
    netPanel.hidden = !networkOpen;
    renderBuildBar();
    if (networkOpen) void pollNetwork();
  }

  async function pollNetwork(): Promise<void> {
    if (!networkOpen) return;
    const n = network;
    const [stock, settings] = await Promise.all([
      query<{ good: string; stock: number; keep: number }[]>(`stock ${n}`),
      query<{ rationCaps: Record<string, string> }>(`production-settings ${n}`),
    ]);
    if (n !== network) return;
    netData = { stock: stock ?? [], settings };
    renderNetwork();
  }

  let lastNet = '';
  let editingNet = false;
  netPanel.addEventListener('focusin', () => (editingNet = true));
  netPanel.addEventListener('focusout', () => (editingNet = false));

  function renderNetwork(): void {
    if (!networkOpen) return;
    const networks = [...new Set((snap.logistics?.depots ?? []).map((d) => d.network))].sort((a, b) => a - b);
    const pop = snap.population?.networks.find((p) => p.network === network);
    const signature = JSON.stringify([netData, networks, pop, network]);
    if (signature === lastNet || editingNet) return;
    lastNet = signature;

    const close = el('button', { class: 'close', title: 'Close (N)' }, '✕');
    close.onclick = () => toggleNetwork();
    const pick = el('select', {}, ...networks.map((n) => el('option', { value: String(n) }, `Network ${n}`)));
    if (networks.length === 0) pick.append(el('option', { value: '0' }, 'No depots yet'));
    pick.value = String(network);
    pick.onchange = () => {
      network = Number(pick.value);
      netData = null;
      void pollNetwork();
    };

    const body: Node[] = [el('div', { class: 'ff-title' }, pick, close)];
    if (pop) {
      body.push(
        row('Settlers', `${pop.pop} / ${pop.capacity} (${pop.free} idle, ${pop.employed} at work)`),
        row('Porters', String(pop.porters)),
        row('Firewood', `${pop.firewoodHave} (winter needs ${pop.firewoodPerWinterDay} a day)`),
      );
    }

    // Stock and Keep targets: Keep is how much the network holds back before
    // producers stop and consumers may draw it down.
    const table = el(
      'table',
      {},
      el('tr', {}, el('th', {}, 'Good'), el('th', {}, 'Stock'), el('th', {}, 'Keep')),
    );
    for (const line of netData?.stock ?? []) {
      const input = el('input', { type: 'number', min: 0, value: line.keep });
      input.onchange = () =>
        void send(`keep ${line.good} ${Math.max(0, Math.floor(Number(input.value)))} ${network}`).then(
          pollNetwork,
        );
      table.append(
        el(
          'tr',
          {},
          el('td', {}, goodName(line.good)),
          el('td', {}, String(line.stock)),
          el('td', {}, input),
        ),
      );
    }
    const shown = new Set((netData?.stock ?? []).map((l) => l.good));
    const goods = (snap.logistics?.goods ?? []).filter((g) => !shown.has(g));
    if (goods.length > 0) {
      const add = el(
        'select',
        {},
        el('option', { value: '' }, 'Add a Keep line…'),
        ...goods.map((g) => el('option', { value: g }, goodName(g))),
      );
      const amount = el('input', { type: 'number', min: 0, value: 10 });
      const ok = el('button', {}, 'Set');
      ok.onclick = () => {
        if (!add.value) return;
        void send(`keep ${add.value} ${Math.max(0, Math.floor(Number(amount.value)))} ${network}`).then(
          pollNetwork,
        );
      };
      table.append(el('tr', {}, el('td', {}, add), el('td', {}), el('td', {}, amount, ok)));
    }
    body.push(el('h3', {}, 'Stock and Keep'), table);

    // Ration caps: the best meal each building type may eat in this network.
    const caps = netData?.settings?.rationCaps ?? {};
    const rations = el('table', {});
    for (const [building, tier] of Object.entries(caps).sort(([a], [b]) =>
      buildingName(a) < buildingName(b) ? -1 : 1,
    )) {
      const select = el('select', {}, ...TIERS.map((t) => el('option', { value: t.id }, t.name)));
      select.value = tier;
      select.onchange = () => void send(`ration ${building} ${select.value} ${network}`).then(pollNetwork);
      rations.append(el('tr', {}, el('td', {}, buildingName(building)), el('td', {}, select)));
    }
    if (Object.keys(caps).length > 0) body.push(el('h3', {}, 'Ration caps'), rations);
    netPanel.replaceChildren(...body);
  }

  window.setInterval(() => {
    void pollDetail();
    void pollNetwork();
  }, POLL_MS);

  // Last, once every helper above is defined.
  renderBuildBar();
  void query<typeof buildingTypes>('building-types').then((types) => {
    buildingTypes = types ?? [];
    renderBuildBar();
  });

  /** Say why a place command did nothing, once per rejection. */
  function tellRejections(rejections: readonly BuildRejection[]): void {
    const newest = rejections.at(-1)?.seq ?? 0;
    // The first snapshot may carry old rejections from before this page loaded.
    const quiet = lastRejection < 0;
    if (newest <= lastRejection) return;
    lastRejection = newest;
    if (quiet) return;
    const r = rejections.at(-1)!;
    say(`Not built at ${r.col}, ${r.row}: ${reasonText(r.reason)}`);
  }

  return {
    update(snapshot: Snapshot) {
      const m = snapshot.modules;
      snap = {
        time: m['time'] as TimeSnapshot | undefined,
        population: m['population'] as PopulationSnapshot | undefined,
        logistics: m['logistics'] as LogisticsSnapshot | undefined,
      };
      const wasFounded = started ? index.founded : null;
      started = true;
      index = new MapIndex({
        production: m['production'] as ProductionSnapshot | undefined,
        population: snap.population,
        logistics: snap.logistics,
      });
      if (wasFounded !== index.founded) renderBuildBar();
      // Something was built or removed: the rules may answer differently now.
      const signature = [...index.things.keys()].sort().join(';');
      if (signature !== thingsSignature) {
        thingsSignature = signature;
        verdicts.clear();
        verdictsAsked.clear();
      }
      tellRejections((m['world'] as WorldSnapshot | undefined)?.rejections ?? []);
      if (selected) {
        selected = index.same(selected) ?? null;
        if (!selected) detail = null;
      }
      renderTop();
      renderInfo();
      renderNetwork();
      refreshHighlights();
    },
    cancel: () => {
      if (placing) stopPlacing();
      else if (!palette.hidden) {
        palette.hidden = true;
        renderBuildBar();
      } else if (selected) select(null);
      else if (networkOpen) toggleNetwork();
      else return false;
      return true;
    },
    state: () => ({ placing, selected, hover }),
  };
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
