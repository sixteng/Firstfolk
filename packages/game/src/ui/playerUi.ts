import baseProduction from '@game/mod-base/production.json';
import baseUi from '@game/mod-base/ui.json';
import type { LogisticsSnapshot } from '@game/logistics';
import type { PopulationSnapshot } from '@game/population';
import type { ProductionSnapshot } from '@game/production';
import type { Highlight, Renderer } from '@game/renderer';
import type { Snapshot } from '@game/sim';
import type { TimeSnapshot } from '@game/time';
import type { TradeHouseSnapshot, TradeSnapshot } from '@game/trade';
import type { ConsoleResult } from '../console/format';
import { blueprintId, buildMenu, type MenuItem } from './buildMenu';
import { el, UI_CSS } from './dom';
import { icon } from './icons';
import { statsBody, STATS_CSS, type BuildingStats } from './statsView';
import { createStockWindow, STOCK_CSS } from './stockWindow';
import type { BuildRejection, WorldSnapshot } from '@game/world';
import {
  blueprintRadius,
  canBuildQuery,
  depotAreaHighlights,
  MapIndex,
  networkNote,
  networksTouched,
  touchesPlanned,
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
  /** Whether a key press is the player's key for an action (they can rebind them). */
  isKey(action: 'build' | 'network' | 'stock', e: KeyboardEvent): boolean;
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
/** The build menu's own things, which are not production buildings. */
const SPECIAL_NAMES: Record<string, string> = {
  headquarters: 'Headquarters',
  house: 'House',
  depot: 'Depot',
  'trade-house': 'Trade house',
};
const SPECIAL_HINTS: Record<string, string> = {
  headquarters: 'Place your headquarters: the first settlers live here',
  house: 'Homes for settlers. Houses belong to the depot network that reaches them',
  depot: 'Porters and storage. Depots whose areas touch form a network',
  'trade-house': "Caravans bring what this network's Keep list lacks from other networks",
};
/** What a finished site does, for its panel while it is being built. */
const SITE_NOTES: Record<string, string> = {
  house: 'Settlers move in once it is built.',
  depot: 'Its area, porters and storage start once it is built. Until then it is no part of a network.',
  'trade-house': 'Caravans start once it is built.',
};
const buildingName = (id: string) => SPECIAL_NAMES[id] ?? BUILDING_NAMES.get(id) ?? id;
const goodName = (id: string) => GOOD_NAMES.get(id) ?? id;
/** What each building type makes, from the base mod's recipes. */
const MAKES = new Map<string, string[]>();
for (const r of baseProduction.recipes) {
  const list = MAKES.get(r.building) ?? [];
  for (const o of r.outputs) if (!list.includes(o.good)) list.push(o.good);
  MAKES.set(r.building, list);
}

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
  10: 'Under construction',
};

/** One row of the `trade-balance` query. */
interface TradeLine {
  good: string;
  keep: number;
  flag: string;
  stock: number;
  inbound: number;
}

type PanelTab = 'general' | 'storage' | 'stats';
const TAB_LABELS: Record<PanelTab, { label: string; title: string }> = {
  general: { label: 'General', title: 'Workers, status, settings' },
  storage: { label: 'Storage', title: 'Stock and store rules (S)' },
  stats: { label: 'Statistics', title: 'What it made and how its time was spent, day by day' },
};

/** A click that moved less than this many pixels is a click, not a pan. */
const CLICK_SLOP = 5;
/** How often open panels ask the simulation for details. */
const POLL_MS = 1000;

const blueprintName = (b: Blueprint) => buildingName(blueprintId(b));

/** A good's picture with an amount: "3 [planks]". */
const goodAmount = (good: string, amount: number | string) =>
  el('span', { class: 'ff-good', title: goodName(good) }, String(amount), icon(good, goodName(good)));
/** A good's picture before its name. */
const goodLabel = (good: string) =>
  el('span', { class: 'ff-good named' }, icon(good, goodName(good)), goodName(good));

/**
 * The player's mouse-driven UI: HUD, build menu, selection panels and the
 * network panel. It never touches simulation state: it reads snapshots and
 * queries, and every action is a console command.
 */
export function createPlayerUi(host: PlayerUiHost): PlayerUi {
  const { renderer, canvas, root } = host;
  document.head.append(el('style', {}, UI_CSS + STOCK_CSS + STATS_CSS));

  // ---- State ------------------------------------------------------------
  let index = new MapIndex({});
  let snap: {
    time?: TimeSnapshot;
    production?: ProductionSnapshot;
    population?: PopulationSnapshot;
    logistics?: LogisticsSnapshot;
    trade?: TradeSnapshot;
  } = {};
  let placing: Blueprint | null = null;
  let selected: Thing | null = null;
  let hover: { col: number; row: number } | null = null;
  /** A trade house waiting for the player to click the house to link it with. */
  let linking: number | null = null;
  let networkOpen = false;
  /** True once the first snapshot arrived. */
  let started = false;
  let network = 0;
  let buildingTypes: {
    id: string;
    maxWorkers: number;
    upgradeLevels: number;
    cost?: { good: string; amount: number }[];
  }[] = [];
  /** What houses, depots and trade houses cost, by site kind. */
  let siteCosts: { kind: string; cost: { good: string; amount: number }[] }[] = [];
  /** The build menu's open tab. */
  let buildTab = '';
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
  const palette = el('div', { id: 'ui-palette', hidden: true });
  const info = el('div', { id: 'ui-info', class: 'ui-panel ff-panel', hidden: true });
  const netPanel = el('div', { id: 'ui-network', class: 'ui-panel ff-panel', hidden: true });
  const tip = el('div', { id: 'ui-tip', class: 'ff-tip', hidden: true });
  const toast = el('div', { id: 'ui-toast', class: 'ff-toast bad', hidden: true });
  /** The building panel's tab: Storage for depots, Statistics for producers. */
  let infoTab: PanelTab = 'general';
  const stock = createStockWindow(
    {
      send: (line) => send(line),
      query: (line) => query(line),
      selectDepot(id) {
        const thing = [...index.things.values()].find((t) => t.kind === 'depot' && t.id === id);
        if (thing) select(thing);
      },
      close: () => select(null),
      tabs: () => panelTabs('storage', selected),
    },
    () => snap.logistics?.goods ?? [],
  );
  uiRoot.append(topbar, palette, buildBar, info, stock.element, netPanel, tip, toast);
  root.append(uiRoot);
  // Panels open below the top bar, which wraps onto more lines on a narrow screen.
  const topSpace = () => {
    const bottom = topbar.offsetHeight > 0 ? topbar.getBoundingClientRect().bottom : 0;
    uiRoot.style.setProperty('--ui-top-space', `${Math.ceil(bottom) + 8}px`);
  };
  new ResizeObserver(topSpace).observe(topbar);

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

  const togglePalette = () => {
    palette.hidden = !palette.hidden;
    renderBuildBar();
  };

  /** What a menu item costs to build (empty when construction is off). */
  const costOf = (item: MenuItem): { good: string; amount: number }[] => {
    const b = item.blueprint;
    if (b.kind === 'found') return [];
    if (b.kind === 'building') return buildingTypes.find((t) => t.id === b.building)?.cost ?? [];
    return siteCosts.find((c) => c.kind === item.id)?.cost ?? [];
  };

  /** One card of the build menu: picture, name, cost, and what it makes. */
  const card = (item: MenuItem) => {
    const b = item.blueprint;
    const type = b.kind === 'building' ? buildingTypes.find((t) => t.id === b.building) : undefined;
    const cost = costOf(item);
    const makes = MAKES.get(item.id) ?? [];
    const hint = [
      SPECIAL_HINTS[item.id] ?? '',
      makes.length > 0 ? `Makes ${makes.map(goodName).join(', ')}` : '',
      cost.length > 0 ? `Costs ${cost.map((c) => `${c.amount} ${goodName(c.good)}`).join(', ')}` : 'Free',
      type ? `${type.maxWorkers} worker${type.maxWorkers === 1 ? '' : 's'}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const button = el(
      'button',
      {
        class: `ff-card${isPlacing(b) ? ' active' : ''}`,
        title: hint,
        'aria-label': `${buildingName(item.id)}. ${hint}`,
        'data-id': item.id,
      },
      el('span', { class: 'pic' }, icon(item.id, buildingName(item.id), 'ff-card-pic')),
      el('span', { class: 'name' }, buildingName(item.id)),
      el(
        'span',
        { class: 'cost' },
        ...(cost.length > 0
          ? cost.map((c) => goodAmount(c.good, c.amount))
          : [el('span', { class: 'free' }, 'free')]),
      ),
      ...(makes.length > 0
        ? [
            el(
              'span',
              { class: 'makes', title: `Makes ${makes.map(goodName).join(', ')}` },
              '→',
              ...makes.map((g) => icon(g, goodName(g))),
            ),
          ]
        : []),
    );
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
    const tabs = buildMenu(
      baseUi.buildMenu,
      buildingTypes.map((t) => t.id),
      index.founded,
    );
    // Before the settlement is founded, open on the headquarters.
    if (!index.founded && !buildTab)
      buildTab = tabs.find((t) => t.items.some((i) => i.id === 'headquarters'))?.id ?? '';
    const tab = tabs.find((t) => t.id === buildTab) ?? tabs[0];
    const toggle = el(
      'button',
      { class: palette.hidden ? '' : 'active', title: 'Everything you can build (B)' },
      placing ? `Build: ${blueprintName(placing)}` : 'Build ▴',
    );
    toggle.onclick = togglePalette;
    const net = el(
      'button',
      { class: networkOpen ? 'active' : '', title: 'Stock, Keep targets, rations (N)' },
      'Network',
    );
    net.onclick = () => toggleNetwork();
    buildBar.replaceChildren(
      ...(index.founded
        ? []
        : [
            (() => {
              const found: MenuItem = { id: 'headquarters', blueprint: { kind: 'found' } };
              const b = el(
                'button',
                {
                  class: `primary${isPlacing(found.blueprint) ? ' active' : ''}`,
                  title: SPECIAL_HINTS['headquarters'],
                },
                'Found settlement',
              );
              b.onclick = () => (isPlacing(found.blueprint) ? stopPlacing() : startPlacing(found.blueprint));
              return b;
            })(),
          ]),
      toggle,
      net,
    );
    if (!tab) {
      palette.replaceChildren();
      return;
    }
    const tabBar = el(
      'div',
      { class: 'ff-tabs', role: 'tablist' },
      ...tabs.map((t, i) => {
        const b = el(
          'button',
          { role: 'tab', 'aria-selected': t.id === tab.id ? 'true' : 'false', title: `${t.name} (${i + 1})` },
          t.name,
        );
        b.onclick = () => {
          buildTab = t.id;
          renderBuildBar();
        };
        return b;
      }),
    );
    const close = el('button', { class: 'close', title: 'Close (B or Esc)' }, '✕');
    close.onclick = togglePalette;
    palette.replaceChildren(
      tabBar,
      el(
        'div',
        { class: 'ff-panel' },
        el('div', { class: 'ff-title' }, tab.name, close),
        el('div', { class: 'cards' }, ...tab.items.map(card)),
      ),
    );
  }
  /** Number keys pick a tab while the build menu is open. */
  function pickTab(n: number): boolean {
    const tabs = buildMenu(
      baseUi.buildMenu,
      buildingTypes.map((t) => t.id),
      index.founded,
    );
    const t = tabs[n - 1];
    if (!t) return false;
    buildTab = t.id;
    renderBuildBar();
    return true;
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
    // Until the renderer draws buildings, mark where things stand, construction sites included.
    for (const t of index.things.values()) list.push({ col: t.col, row: t.row, style: 'site' });
    for (const c of snap.production?.sites ?? []) list.push({ col: c.col, row: c.row, style: 'site' });
    if (selected?.kind === 'depot') {
      for (const tile of tilesAround(selected.col, selected.row, selected.info.radius))
        list.push({ ...tile, style: 'area', network: selected.info.network });
    }
    if (selected?.kind === 'tradeHouse') {
      for (const id of selected.info.links) {
        const other = snap.trade?.houses.find((h) => h.id === id);
        if (other) list.push({ col: other.col, row: other.row, style: 'valid' });
      }
    }
    if (selected) list.push({ col: selected.col, row: selected.row, style: 'selected' });
    if (placing && hover) {
      // Every depot's area in its network's colour, depots being built, and a new depot's own area.
      const radius = blueprintRadius(placing);
      list.push(
        ...depotAreaHighlights(
          index.depots,
          snap.logistics?.building ?? [],
          radius === null ? null : { ...hover, radius },
        ),
      );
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
      const radius = blueprintRadius(placing);
      // A depot says what it does to the networks: the coloured areas show the same.
      const note =
        radius !== null && placing.kind === 'depot'
          ? ` · ${networkNote(
              networksTouched(index.depots, hover.col, hover.row, radius),
              touchesPlanned(snap.logistics?.building ?? [], hover.col, hover.row, radius),
            )}`
          : '';
      tip.textContent = check.ok
        ? `${blueprintName(placing)}${note}: click to place · right-click to stop`
        : `${blueprintName(placing)}: ${check.reason}`;
      tip.className = `ff-tip ${check.ok ? 'ok' : 'bad'}`;
      tip.hidden = false;
      if (radius === null) {
        tip.style.left = `${Math.min(pointer.x + 16, window.innerWidth - 300)}px`;
        tip.style.top = `${pointer.y + 18}px`;
      } else placeTipOutside(hover, radius, rect);
    } else if (linking !== null && hover) {
      const t = index.at(hover.col, hover.row);
      const ok = t?.kind === 'tradeHouse' && t.id !== linking;
      tip.textContent = ok
        ? 'Click to link these trade houses'
        : 'Click another trade house to link it · Esc to stop';
      tip.className = `ff-tip ${ok ? 'ok' : 'bad'}`;
      tip.style.left = `${Math.min(pointer.x + 16, window.innerWidth - 300)}px`;
      tip.style.top = `${pointer.y + 18}px`;
      tip.hidden = false;
    } else {
      tip.hidden = true;
    }
    refreshHighlights();
  }

  /**
   * Put the tip next to the area under the pointer instead of on it: below the
   * area if it fits above the build bar, else above it, else by the pointer.
   */
  function placeTipOutside(at: { col: number; row: number }, radius: number, rect: DOMRect): void {
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    const below = renderer.tileToScreen(at.col, at.row + radius + 1);
    const above = renderer.tileToScreen(at.col, at.row - radius - 1);
    const bottomLimit = window.innerHeight - 90;
    let y = pointer.y + 18;
    if (below && rect.top + below.y + h < bottomLimit) y = rect.top + below.y;
    else if (above && rect.top + above.y - h > 60) y = rect.top + above.y - h;
    const x = Math.max(8, Math.min(pointer.x - w / 2, window.innerWidth - w - 8));
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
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
      if (linking !== null) stopLinking();
      else if (placing) stopPlacing();
      else select(null);
      return;
    }
    if (start.button !== 0 || !tile) return;
    if (linking !== null) {
      const from = linking;
      const t = index.at(tile.col, tile.row);
      stopLinking();
      if (t?.kind === 'tradeHouse' && t.id !== from) void send(`trade-link ${from} ${t.id}`);
      else say('Not linked: click another trade house');
      return;
    }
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
    if (host.isKey('build', e)) {
      togglePalette();
    } else if (!palette.hidden && /^[1-9]$/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) {
      if (pickTab(Number(e.key))) e.preventDefault();
    } else if (host.isKey('network', e)) {
      toggleNetwork();
    } else if (host.isKey('stock', e) && selected?.kind === 'depot') {
      setTab(infoTab === 'storage' ? 'general' : 'storage');
    }
  });

  // ---- Selection panel --------------------------------------------------
  let detail: Record<string, unknown> | null = null;
  let confirmRemove = false;

  function startLinking(house: number): void {
    linking = house;
    stopPlacing();
    say('Click the trade house to link with');
  }
  function stopLinking(): void {
    linking = null;
    tip.hidden = true;
  }

  function select(thing: Thing | null): void {
    const selected0 = selected;
    selected = thing;
    if (thing?.kind !== selected0?.kind || !tabsOf(thing).includes(infoTab)) infoTab = 'general';
    detail = null;
    confirmRemove = false;
    lastInfo = '';
    renderInfo();
    renderStock();
    refreshHighlights();
    void pollDetail();
  }

  async function pollDetail(): Promise<void> {
    if (selected?.kind === 'tradeHouse') {
      const id = selected.id;
      const n = selected.info.network;
      const [houses, balance] = await Promise.all([
        query<{ id: number; doorstep: Record<string, number> }[]>('trade-houses'),
        query<TradeLine[]>(`trade-balance ${n}`),
      ]);
      if (selected?.kind === 'tradeHouse' && selected.id === id) {
        detail = { doorstep: houses?.find((h) => h.id === id)?.doorstep ?? {}, balance: balance ?? [] };
        renderInfo();
      }
      return;
    }
    if (selected?.kind !== 'building') return;
    const id = selected.id;
    const [value, stats] = await Promise.all([
      query<Record<string, unknown>>(`building ${id}`),
      infoTab === 'stats' ? query<BuildingStats>(`building-stats ${id}`) : null,
    ]);
    if (selected?.kind === 'building' && selected.id === id) {
      // On the Statistics tab, `stats: null` means the query answered nothing (not "still loading").
      detail = value && infoTab === 'stats' ? { ...value, stats } : value;
      renderInfo();
    }
  }

  /** The selected thing's picture under the panel's title. */
  const picture = (id: string) => el('div', { class: 'info-pic' }, icon(id, buildingName(id), 'ff-info-pic'));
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
  const goodsList = (goods: Record<string, number> | undefined): Node | string => {
    const entries = Object.entries(goods ?? {}).filter(([, n]) => n > 0);
    return entries.length === 0
      ? '—'
      : el('span', { class: 'goods' }, ...entries.map(([g, n]) => goodAmount(g, n)));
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

  /** Progress, materials and builders of a construction site. */
  const siteRows = (
    construction: number,
    materials: Record<string, { have: number; need: number }> | undefined,
    builders: number | undefined,
  ): Node[] => {
    const goods = Object.entries(materials ?? {}).map(([good, m]) => goodAmount(good, `${m.have}/${m.need}`));
    return [
      row('Building', el('progress', { max: 100, value: construction }), ` ${construction}%`),
      row('Materials', goods.length > 0 ? el('span', { class: 'goods' }, ...goods) : 'none needed'),
      row(
        'Builder',
        builders ? 'at work' : el('span', { class: 'warn' }, 'waiting for a free settler or goods'),
      ),
    ];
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
    const t0 = selected;
    const signature = JSON.stringify([selected, detail, confirmRemove, network, infoTab]);
    if (signature === lastInfo || pressingInfo) return;
    lastInfo = signature;
    // The Storage tab takes the panel's place.
    info.hidden = infoTab === 'storage' && t0.kind === 'depot';
    if (info.hidden) return;
    info.classList.toggle('wide', infoTab === 'stats');
    const close = el('button', { class: 'close', title: 'Close (Esc)' }, '✕');
    close.onclick = () => select(null);
    const body: Node[] = [];
    const t = selected;
    if (t.kind === 'building' && infoTab === 'stats') {
      body.push(
        el('div', { class: 'ff-title' }, buildingName(t.info.type), close),
        panelTabs('stats', t),
        ...statsBody(
          detail && 'stats' in detail ? ((detail['stats'] as BuildingStats | null) ?? 'none') : null,
          MAKES.get(t.info.type) ?? [],
          snap.time?.ticksPerDay ?? 600,
        ),
      );
    } else if (t.kind === 'building') {
      const b = t.info;
      const type = buildingTypes.find((x) => x.id === b.type);
      body.push(
        el('div', { class: 'ff-title' }, buildingName(b.type), close),
        panelTabs('general', t),
        picture(b.type),
        row('Level', `${b.level + 1}${type ? ` of ${type.upgradeLevels + 1}` : ''}`),
        row(
          'Status',
          el('span', { class: b.status === 0 ? 'good' : 'warn' }, STATUS_TEXT[b.status] ?? String(b.status)),
        ),
      );
      if (b.construction !== undefined) body.push(...siteRows(b.construction, b.materials, b.builders));
      body.push(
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
      if (b.construction === undefined && (!type || b.level < type.upgradeLevels))
        actions.append(button('Upgrade', `upgrade ${b.id}`, 'More workers'));
      actions.append(removeButton(`remove ${b.id}`, 'Its goods are lost'));
      body.push(actions);
    } else if (t.kind === 'house') {
      const h = t.info;
      body.push(
        el('div', { class: 'ff-title' }, h.quarters ? 'Headquarters' : 'House', close),
        picture(h.quarters ? 'headquarters' : 'house'),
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
    } else if (t.kind === 'tradeHouse') {
      body.push(...tradeHouseInfo(t.info, close));
    } else if (t.kind === 'site') {
      const c = t.info;
      body.push(
        el('div', { class: 'ff-title' }, buildingName(c.kind), close),
        picture(c.kind),
        row('Status', el('span', { class: 'warn' }, 'Under construction')),
        ...siteRows(c.construction, c.materials, c.builders),
        el('div', { class: 'dim' }, SITE_NOTES[c.kind] ?? 'It starts working once it is built.'),
      );
    } else {
      const d = t.info;
      const q = t.quarters;
      const stored = Object.values(d.stock).reduce((a, b) => a + b, 0);
      body.push(
        el('div', { class: 'ff-title' }, d.hq ? 'Headquarters' : `Depot ${d.id}`, close),
        panelTabs('general', t),
        picture(d.hq ? 'headquarters' : 'depot'),
        ...(d.hq
          ? [
              el(
                'div',
                { class: 'dim' },
                'Your first settlers live here. It holds the settlement’s first stores.',
              ),
              ...(q
                ? [
                    // Settlers in the quarters and porters in their bunks: everyone who lives here.
                    row(
                      'Residents',
                      `${q.residents + d.staff} / ${q.capacity + d.wanted}`,
                      el('span', { class: 'dim' }, ` ${q.residents} settlers, ${d.staff} porters`),
                    ),
                    row('Firewood', String(q.firewood)),
                  ]
                : []),
            ]
          : [row('Level', String(d.level + 1)), row('Network', String(d.network))]),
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
        row('Storage', `${stored} / ${d.storage}`),
      );
      if (q?.cold) body.push(el('div', { class: 'warn' }, 'Cold: short of firewood'));
      const rules = Object.values(d.rules);
      if (rules.length > 0) {
        const denied = rules.filter((r) => r === 'deny').length;
        const clearing = rules.length - denied;
        body.push(
          row(
            'Rules',
            [denied > 0 ? `${denied} denied` : '', clearing > 0 ? `${clearing} clearing out` : '']
              .filter(Boolean)
              .join(' · '),
          ),
        );
      }
      const actions = el('div', { class: 'actions' });
      if (!d.hq)
        actions.append(button('Upgrade', `upgrade-depot ${d.id}`, 'More storage, porters and a larger area'));
      const net = el('button', {}, 'Network…');
      net.onclick = () => {
        network = d.network;
        if (!networkOpen) toggleNetwork();
        else void pollNetwork();
      };
      actions.append(net);
      // The HQ stays for the whole game.
      if (!d.hq) actions.append(removeButton(`remove-depot ${d.id}`, 'Its stock is lost'));
      body.push(actions);
    }
    info.replaceChildren(...body);
  }

  /** The building panel's tabs a thing has: Storage for depots, Statistics for finished producers. */
  function tabsOf(t: Thing | null): PanelTab[] {
    if (t?.kind === 'depot') return ['general', 'storage'];
    if (
      t?.kind === 'building' &&
      t.info.construction === undefined &&
      (MAKES.get(t.info.type)?.length ?? 0) > 0
    )
      return ['general', 'stats'];
    return ['general'];
  }

  /** The building panel's tab strip; nothing when a thing has only General. */
  function panelTabs(active: PanelTab, t: Thing | null): Node {
    const tabs = tabsOf(t);
    if (tabs.length < 2) return document.createTextNode('');
    return el(
      'div',
      { class: 'ff-tabs panel-tabs', role: 'tablist' },
      ...tabs.map((id) => {
        const { label, title } = TAB_LABELS[id];
        const b = el(
          'button',
          { role: 'tab', 'aria-selected': id === active ? 'true' : 'false', title, 'data-tab': id },
          label,
        );
        b.onclick = () => setTab(id);
        return b;
      }),
    );
  }

  /** Show a tab of the selected thing's panel. */
  function setTab(tab: PanelTab): void {
    infoTab = tabsOf(selected).includes(tab) ? tab : 'general';
    lastInfo = '';
    renderInfo();
    renderStock();
    void pollDetail();
  }

  function renderStock(): void {
    const depot = infoTab === 'storage' && selected?.kind === 'depot' ? selected.info : null;
    stock.render(depot, snap.logistics?.depots ?? []);
  }

  /** Opens the network panel on a network. */
  function openNetwork(n: number): void {
    network = n;
    if (!networkOpen) toggleNetwork();
    else void pollNetwork();
  }

  function tradeHouseInfo(h: TradeHouseSnapshot, close: HTMLElement): Node[] {
    const houses = snap.trade?.houses ?? [];
    const links = el('div', { class: 'links' });
    for (const id of h.links) {
      const other = houses.find((x) => x.id === id);
      const unlink = el('button', { class: 'small quiet', title: 'Remove this link' }, '×');
      unlink.onclick = () => void send(`trade-unlink ${h.id} ${id}`);
      links.append(
        el(
          'div',
          {},
          `Trade house ${id}`,
          el('span', { class: 'dim' }, ` network ${other?.network ?? '?'} `),
          unlink,
        ),
      );
    }
    if (h.links.length === 0)
      links.append(el('span', { class: 'dim' }, 'none: trades with any unlinked house'));
    const balance = (detail?.['balance'] as TradeLine[] | undefined) ?? [];
    const lines = el(
      'table',
      {},
      el('tr', {}, el('th', {}, 'Keep'), el('th', {}, 'Stock'), el('th', {}, 'Coming')),
    );
    for (const l of balance) {
      lines.append(
        el(
          'tr',
          {},
          el('td', {}, flagChip(l.good, l.flag), ` ${l.keep}`),
          el('td', {}, String(l.stock)),
          el('td', {}, l.inbound > 0 ? `+${l.inbound}` : '—'),
        ),
      );
    }
    const actions = el('div', { class: 'actions' });
    const link = el('button', { title: 'Then click another trade house' }, 'Link…');
    link.onclick = () => startLinking(h.id);
    const keep = el('button', { title: "This network's Keep list" }, 'Keep list…');
    keep.onclick = () => openNetwork(h.network);
    actions.append(
      link,
      keep,
      removeButton(`remove-trade-house ${h.id}`, 'Its caravans and their loads are lost'),
    );
    return [
      el('div', { class: 'ff-title' }, 'Trade house', close),
      picture('trade-house'),
      row('Network', h.network >= 0 ? String(h.network) : el('span', { class: 'warn' }, 'none')),
      row(
        'Caravans',
        stepper(
          `${h.caravans} / ${h.wanted}`,
          h.wanted > 0 ? `caravans ${h.id} ${h.wanted - 1}` : null,
          `caravans ${h.id} ${h.wanted + 1}`,
        ),
      ),
      row(
        'Priority',
        stepper(
          String(h.priority),
          h.priority > -9 ? `trade-priority ${h.id} ${h.priority - 1}` : null,
          h.priority < 9 ? `trade-priority ${h.id} ${h.priority + 1}` : null,
        ),
      ),
      row('Doorstep', goodsList(detail?.['doorstep'] as Record<string, number> | undefined)),
      el('h3', {}, 'Links'),
      links,
      el('h3', { title: 'This network imports up to these targets' }, 'Keep lines'),
      balance.length > 0
        ? lines
        : el('div', { class: 'dim' }, 'No Keep lines yet: set some in the Keep list to import'),
      actions,
    ];
  }

  /** A good with its Keep flag: reserved stays here, available may be taken by other networks. */
  const flagChip = (good: string, flag: string) =>
    el(
      'span',
      {
        class: `ff-chip flag ${flag}`,
        title: flag === 'available' ? 'Others may take it' : 'For this network only',
      },
      icon(good, goodName(good)),
      goodName(good),
    );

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
    /** The network's own Keep lines (the rest use the default) and which are available. */
    lines: { keep: Record<string, number>; available: string[] } | null;
    /** Goods coming in by caravan, per good. */
    coming: Record<string, number>;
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
    const [stock, settings, networks, balance] = await Promise.all([
      query<{ good: string; stock: number; keep: number }[]>(`stock ${n}`),
      query<{ rationCaps: Record<string, string> }>(`production-settings ${n}`),
      query<{ network: number; keep: Record<string, number>; available: string[] }[]>('networks'),
      query<TradeLine[]>(`trade-balance ${n}`),
    ]);
    if (n !== network) return;
    const coming: Record<string, number> = {};
    for (const l of balance ?? []) if (l.inbound > 0) coming[l.good] = l.inbound;
    netData = { stock: stock ?? [], settings, lines: networks?.find((x) => x.network === n) ?? null, coming };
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
    const houses = (snap.trade?.houses ?? []).filter((h) => h.network === network).length;
    const signature = JSON.stringify([netData, networks, pop, network, houses]);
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
    // A trade house imports up to the network's own Keep lines; a line's flag
    // says whether other networks' trade houses may take its stock.
    const trading = (snap.trade?.houses ?? []).some((h) => h.network === network);
    const own = netData?.lines?.keep ?? {};
    const available = new Set(netData?.lines?.available ?? []);
    const table = el(
      'table',
      {},
      el(
        'tr',
        {},
        el('th', {}, 'Good'),
        el('th', {}, 'Stock'),
        el('th', {}, 'Keep'),
        el('th', { title: 'Reserved: for this network. Available: other networks may take it' }, 'Trade'),
      ),
    );
    const flagSelect = (good: string, amount: () => number, value: string) => {
      const select = el(
        'select',
        { class: 'flag', title: 'Reserved: for this network only. Available: other networks may take it' },
        el('option', { value: 'reserved' }, 'Reserved'),
        el('option', { value: 'available' }, 'Available'),
      );
      select.value = value;
      select.onchange = () =>
        void send(`keep ${good} ${amount()} ${network} ${select.value}`).then(pollNetwork);
      return select;
    };
    const shown = new Set((netData?.stock ?? []).map((l) => l.good));
    const rows = [...(netData?.stock ?? [])];
    // Lines set for goods the network doesn't hold yet.
    for (const good of Object.keys(own)) {
      if (!shown.has(good)) rows.push({ good, stock: 0, keep: own[good]! });
    }
    for (const line of rows) {
      const input = el('input', { type: 'number', min: 0, value: line.keep });
      const amount = () => Math.max(0, Math.floor(Number(input.value)));
      input.onchange = () => void send(`keep ${line.good} ${amount()} ${network}`).then(pollNetwork);
      const coming = netData?.coming[line.good] ?? 0;
      table.append(
        el(
          'tr',
          {},
          el('td', {}, goodLabel(line.good)),
          el('td', {}, String(line.stock), coming > 0 ? el('span', { class: 'good' }, ` +${coming}`) : ''),
          el('td', {}, input),
          el(
            'td',
            {},
            line.good in own
              ? flagSelect(line.good, amount, available.has(line.good) ? 'available' : 'reserved')
              : el(
                  'span',
                  { class: 'dim', title: 'Default Keep: not imported, surplus above it exported' },
                  '—',
                ),
          ),
        ),
      );
      shown.add(line.good);
    }
    const goods = (snap.logistics?.goods ?? []).filter((g) => !shown.has(g));
    let addLine: HTMLElement | null = null;
    if (goods.length > 0) {
      const add = el(
        'select',
        {},
        el('option', { value: '' }, 'Add a Keep line…'),
        ...goods.map((g) => el('option', { value: g }, goodName(g))),
      );
      const amount = el('input', { type: 'number', min: 0, value: 10 });
      const flag = el(
        'select',
        { class: 'flag' },
        el('option', { value: 'reserved' }, 'Reserved'),
        el('option', { value: 'available' }, 'Available'),
      );
      const ok = el('button', {}, 'Set');
      ok.onclick = () => {
        if (!add.value) return;
        const n = Math.max(0, Math.floor(Number(amount.value)));
        void send(`keep ${add.value} ${n} ${network} ${flag.value}`).then(pollNetwork);
      };
      // A line of its own under the table: in a row of it, its wide controls would widen every column.
      addLine = el('div', { class: 'add-line' }, add, amount, flag, ok);
    }
    body.push(el('h3', {}, 'Stock and Keep'), table, ...(addLine ? [addLine] : []));
    if (trading) {
      body.push(
        el(
          'div',
          { class: 'dim' },
          'Trade houses import up to the Keep lines set here. Reserved stock stays; available stock may go to other networks.',
        ),
      );
    }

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
    if (infoTab === 'storage') void stock.poll();
  }, POLL_MS);

  // Last, once every helper above is defined.
  renderBuildBar();
  void query<typeof buildingTypes>('building-types').then((types) => {
    buildingTypes = types ?? [];
    renderBuildBar();
  });
  void query<typeof siteCosts>('site-costs').then((costs) => {
    siteCosts = costs ?? [];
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
        production: m['production'] as ProductionSnapshot | undefined,
        population: m['population'] as PopulationSnapshot | undefined,
        logistics: m['logistics'] as LogisticsSnapshot | undefined,
        trade: m['trade'] as TradeSnapshot | undefined,
      };
      const wasFounded = started ? index.founded : null;
      started = true;
      index = new MapIndex({
        production: snap.production,
        population: snap.population,
        logistics: snap.logistics,
        trade: snap.trade,
      });
      if (wasFounded !== index.founded) {
        renderBuildBar();
        // A new game: the HQ tool is in hand from the start.
        if (wasFounded === null && !index.founded) startPlacing({ kind: 'found' });
        // Founded some other way (the console, a save): put the HQ tool down.
        if (index.founded && placing?.kind === 'found') stopPlacing();
      }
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
      renderStock();
      renderNetwork();
      refreshHighlights();
    },
    cancel: () => {
      if (linking !== null) stopLinking();
      else if (placing) stopPlacing();
      else if (!palette.hidden) togglePalette();
      else if (infoTab !== 'general' && selected) setTab('general');
      else if (selected) select(null);
      else if (networkOpen) toggleNetwork();
      else return false;
      return true;
    },
    state: () => ({ placing, selected, hover }),
  };
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
