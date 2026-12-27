import { Status } from '@game/production';
import { statusText } from '../catalog';
import { el } from './dom';
import { icon } from './icons';
import { TIME_GROUPS } from './statsView';
import { isClosed } from './stoppedBuildings';

/**
 * The Buildings list (key L): every production building and construction site
 * in one table, with filters by state, type and network. A row click goes to
 * the building on the map. It reads snapshots only and never pauses the game.
 */
export interface BuildingRow {
  id: number;
  type: string;
  network: number;
  status: Status;
  workers: number;
  wanted: number;
  /** What it makes now, in words; null when idle or a site. */
  making: string | null;
  /** Units waiting on its doorstep. */
  doorstep: number;
  /** Construction progress in percent while it is a site. */
  construction?: number;
  /** The player marked it First. */
  first?: boolean;
}

export interface BuildingsWindowHost {
  buildingName(type: string): string;
  networkName(network: number): string;
  /** A network's name with its colour swatch. */
  networkTag(network: number): Node;
  show(id: number): void;
  keyHint: string;
  onClose(): void;
}

type StateFilter = 'all' | 'stopped' | 'idle' | 'working' | 'site';
type SortKey = 'state' | 'name' | 'network' | 'workers';

const NAME_OF = new Map<number, string>(Object.entries(Status).map(([name, v]) => [v, name]));
const FINE = new Set<string>(['AtMax', 'OutOfSeason']);
const WORKING = new Set<string>(['Working', 'Ready', 'CarryingOut']);

/** Which filter a status falls under. */
export function stateOf(status: Status): Exclude<StateFilter, 'all'> {
  const name = NAME_OF.get(status) ?? '';
  if (name === 'UnderConstruction') return 'site';
  if (WORKING.has(name)) return 'working';
  if (FINE.has(name)) return 'idle';
  return 'stopped';
}
/** The same for a row: one the player closed is idle, whatever it lacks. */
const rowState = (r: BuildingRow) => {
  const state = stateOf(r.status);
  return state === 'stopped' && isClosed({ workersWanted: r.wanted }) ? 'idle' : state;
};
const RANK: Record<Exclude<StateFilter, 'all'>, number> = { stopped: 0, site: 1, idle: 2, working: 3 };
const colourOf = (status: Status): string => {
  const name = NAME_OF.get(status) ?? '';
  if (name === 'UnderConstruction') return '#c9b48a';
  return TIME_GROUPS.find((g) => (g.statuses as readonly string[]).includes(name))?.color ?? '#9a8f80';
};

const FILTERS: { id: StateFilter; label: string; title: string }[] = [
  { id: 'all', label: 'All', title: 'Every building' },
  { id: 'stopped', label: 'Not working', title: 'Waiting or stuck: something is missing' },
  { id: 'site', label: 'Being built', title: 'Construction sites' },
  { id: 'idle', label: 'Idle', title: 'Stock at Make up to, out of season, or closed by you: nothing wrong' },
  { id: 'working', label: 'Working', title: 'At work' },
];

export interface BuildingsWindow {
  readonly element: HTMLElement;
  isOpen(): boolean;
  open(filter?: StateFilter): void;
  close(): void;
  /** Draw again with the latest rows, if open and anything changed. */
  update(rows: BuildingRow[]): void;
}

export function createBuildingsWindow(host: BuildingsWindowHost): BuildingsWindow {
  const element = el('div', { id: 'ui-buildings', class: 'ui-panel ff-panel', hidden: true, role: 'dialog' });
  let rows: BuildingRow[] = [];
  let filter: StateFilter = 'all';
  let type = '';
  let network = -2;
  let sort: SortKey = 'state';
  let drawn = '';

  const close = el('button', { class: 'close', title: `Close (${host.keyHint} or Esc)` }, '✕');
  close.addEventListener('click', () => api.close());
  const count = el('span', { class: 'sub' });
  const chips = el('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'State' });
  const typeSel = el('select', { 'aria-label': 'Building type' });
  const netSel = el('select', { 'aria-label': 'Network' });
  const body = el('div', { class: 'scroll' });
  element.append(
    el('div', { class: 'ff-title' }, 'Buildings', count, close),
    el('div', { class: 'filters' }, chips, typeSel, netSel),
    body,
  );
  typeSel.addEventListener('change', () => {
    type = typeSel.value;
    typeSel.blur();
    draw(true);
  });
  netSel.addEventListener('change', () => {
    network = Number(netSel.value);
    netSel.blur();
    draw(true);
  });

  function draw(force = false): void {
    if (element.hidden) return;
    const key = JSON.stringify([rows, filter, type, network, sort]);
    if (key === drawn && !force) return;
    drawn = key;

    // Filters, with counts of what the other filters leave.
    const byOthers = rows.filter(
      (r) => (!type || r.type === type) && (network === -2 || r.network === network),
    );
    chips.replaceChildren(
      ...FILTERS.map((f) => {
        const n = f.id === 'all' ? byOthers.length : byOthers.filter((r) => rowState(r) === f.id).length;
        const b = el(
          'button',
          {
            class: `chip ${f.id}`,
            role: 'radio',
            'aria-checked': f.id === filter ? 'true' : 'false',
            title: f.title,
            disabled: n === 0 && f.id !== filter,
          },
          f.label,
          el('b', {}, ` ${n}`),
        );
        b.addEventListener('click', () => {
          filter = f.id;
          draw(true);
        });
        return b;
      }),
    );
    const types = [...new Set(rows.map((r) => r.type))].sort((a, b) =>
      host.buildingName(a).localeCompare(host.buildingName(b)),
    );
    if (type && !types.includes(type)) type = '';
    typeSel.replaceChildren(
      el('option', { value: '' }, 'All types'),
      ...types.map((t) =>
        el('option', { value: t }, `${host.buildingName(t)} (${rows.filter((r) => r.type === t).length})`),
      ),
    );
    typeSel.value = type;
    const nets = [...new Set(rows.map((r) => r.network))].sort((a, b) => a - b);
    if (network !== -2 && !nets.includes(network)) network = -2;
    netSel.hidden = nets.length < 2;
    netSel.replaceChildren(
      el('option', { value: '-2' }, 'All networks'),
      ...nets.map((n) => el('option', { value: String(n) }, host.networkName(n))),
    );
    netSel.value = String(network);

    const shown = byOthers.filter((r) => filter === 'all' || rowState(r) === filter);
    const name = (r: BuildingRow) => host.buildingName(r.type);
    shown.sort((a, b) => {
      const byName = name(a).localeCompare(name(b)) || a.id - b.id;
      if (sort === 'name') return byName;
      if (sort === 'network')
        return host.networkName(a.network).localeCompare(host.networkName(b.network)) || byName;
      if (sort === 'workers') return a.workers - a.wanted - (b.workers - b.wanted) || byName;
      return RANK[rowState(a)] - RANK[rowState(b)] || a.status - b.status || byName;
    });
    count.textContent = `${shown.length} of ${rows.length}`;

    const head = (label: string, key: SortKey | null, cls = '') => {
      const th = el(
        'th',
        { class: `${cls} ${key ? 'sortable' : ''} ${key === sort ? 'sorted' : ''}`.trim() },
        label,
      );
      if (key)
        th.addEventListener('click', () => {
          sort = key;
          draw(true);
        });
      return th;
    };
    const table = el(
      'table',
      { class: 'grid-table' },
      el(
        'tr',
        {},
        head('Building', 'name', 'l'),
        head('Network', 'network', 'l'),
        head('State', 'state', 'l'),
        head('Workers', 'workers'),
        head('Making', null, 'l'),
        head('Doorstep', null),
      ),
    );
    for (const r of shown) {
      const site = r.construction !== undefined;
      const tr = el(
        'tr',
        { tabindex: 0, title: 'Show it on the map' },
        el(
          'td',
          { class: 'l' },
          icon(r.type, name(r)),
          ` ${name(r)}`,
          ...(r.first
            ? [' ', el('span', { class: 'first', title: 'Marked First: supplied before others' }, 'First')]
            : []),
        ),
        el(
          'td',
          { class: 'l' },
          r.network >= 0 ? host.networkTag(r.network) : el('span', { class: 'warn' }, 'none'),
        ),
        el(
          'td',
          { class: 'l' },
          el('i', { class: 'dot', style: `background:${colourOf(r.status)}` }),
          site
            ? `Being built, ${r.construction}%`
            : r.status === Status.NoWorkers && r.wanted === 0
              ? 'Closed'
              : statusText(r.status),
        ),
        el(
          'td',
          { class: !site && r.workers < r.wanted ? 'warn' : '' },
          site ? '—' : `${r.workers} / ${r.wanted}`,
        ),
        el('td', { class: 'l' }, r.making ?? '—'),
        el('td', {}, r.doorstep > 0 ? String(r.doorstep) : '—'),
      );
      const go = () => host.show(r.id);
      tr.addEventListener('click', go);
      tr.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') go();
      });
      table.append(tr);
    }
    const scroll = body.scrollTop;
    body.replaceChildren(
      shown.length > 0
        ? table
        : el(
            'div',
            { class: 'dim empty' },
            rows.length === 0 ? 'No buildings yet. Open Build (B) to place one.' : 'None match.',
          ),
    );
    body.scrollTop = scroll;
  }

  const api: BuildingsWindow = {
    element,
    isOpen: () => !element.hidden,
    open(f) {
      if (f) filter = f;
      element.hidden = false;
      draw(true);
    },
    close() {
      if (element.hidden) return;
      element.hidden = true;
      host.onClose();
    },
    update(next) {
      rows = next;
      draw();
    },
  };
  return api;
}

export const BUILDINGS_CSS = `
#ui-buildings {
  left: 50%; transform: translateX(-50%); top: max(60px, var(--ui-top-space, 60px));
  width: min(860px, calc(100vw - 20px)); max-height: calc(100vh - max(60px, var(--ui-top-space, 60px)) - 16px);
  display: flex; flex-direction: column; overflow: hidden; padding-bottom: 12px;
}
#ui-buildings[hidden] { display: none; }
#ui-buildings .ff-title { display: flex; align-items: center; gap: 12px; }
#ui-buildings .ff-title .sub { flex: 1; color: var(--ff-cream); opacity: .8; font-size: 13px; font-weight: 600; }
#ui-buildings .filters { display: flex; gap: 8px; align-items: center; margin-bottom: 10px; flex-wrap: wrap; }
#ui-buildings .filters select { font-size: 13px; padding: 4px 24px 4px 6px; min-width: 130px; }
#ui-buildings .chips { display: flex; gap: 4px; flex: 1; flex-wrap: wrap; }
#ui-buildings .chip { font-size: 12.5px; padding: 4px 10px; }
#ui-buildings .chip[aria-checked='true'] { background: linear-gradient(var(--ff-gold), var(--ff-thatch)); color: var(--ff-ink); text-shadow: none; }
#ui-buildings .chip:disabled { opacity: .45; }
#ui-buildings .scroll { overflow: auto; min-height: 0; border: 2px solid var(--ff-plank-dark); border-radius: 8px; background: rgb(255 250 235 / .55); }
#ui-buildings .empty { padding: 24px; text-align: center; }
#ui-buildings table.grid-table { width: 100%; border-collapse: collapse; font-size: 13px; }
#ui-buildings table.grid-table th {
  position: sticky; top: 0; background: linear-gradient(#e6d6b2, #d9c9a6); font: 800 10.5px/1 var(--ff-font); text-transform: uppercase;
  letter-spacing: .05em; color: var(--ff-ink-soft); padding: 7px 6px; text-align: right; border-bottom: 2px solid var(--ff-plank-dark); white-space: nowrap;
}
#ui-buildings th.sortable { cursor: pointer; } #ui-buildings th.sorted { color: var(--ff-timber); }
#ui-buildings th.sorted::after { content: ' ▲'; font-size: 9px; }
#ui-buildings table.grid-table td { text-align: right; padding: 4px 6px; border-bottom: 1px dashed rgb(148 104 61 / .3); font-variant-numeric: tabular-nums; white-space: nowrap; }
#ui-buildings table.grid-table .l { text-align: left; }
#ui-buildings td.warn, #ui-buildings span.warn { color: #9c3d22; font-weight: 700; }
#ui-buildings span.first { padding: 1px 6px; border-radius: 999px; background: var(--ff-gold); color: var(--ff-ink); font-size: 11px; font-weight: 800; }
#ui-buildings tr[tabindex] { cursor: pointer; }
#ui-buildings tr[tabindex]:hover td, #ui-buildings tr[tabindex]:focus td { background: rgb(227 195 90 / .2); }
#ui-buildings i.dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 6px; vertical-align: 0; }
#ui-buildings img.ff-icon { width: 20px; height: 20px; vertical-align: -5px; }
`;
