/**
 * Prospecting in the player UI: which deposit kinds a building type may only
 * be placed near (a mine needs a known find), the prospector's hut's area, and
 * the panel of a marker stake with its "Survey deeper" order.
 */
import type { KnowledgeSnapshot, ProspectArea } from '@game/knowledge';
import type { Catalog } from '../catalog';
import { el } from './dom';

/** One row of the `resources` query. */
export interface ResourceInfo {
  name: string;
  /** deposit, trees, fish, terrain, plant, prospect. */
  kind: string;
  reach: number;
  /** deposit: the deposit kinds it works. */
  deposits?: string[];
  /** Tiles the player may move a building's work area from it; left out: it stays put. */
  areaRange?: number;
}

/** The `find-at` query: what the player knows of one tile. */
export interface FindAt {
  col: number;
  row: number;
  state: 'unsearched' | 'empty' | 'find';
  kind?: string;
  band?: string;
  surveyed?: boolean;
  /** Units left on this tile, once measured. */
  amount?: number | null;
  /** A survey ordered here and not done yet. */
  order?: { digs: number; need: number } | null;
  /** The deeper survey's result for the deposit. */
  survey?: {
    tiles: number;
    total: number;
    best: { col: number; row: number } | null;
    bestReach: number;
  } | null;
}

/** One row of the `finds` query. */
export interface FindTile {
  col: number;
  row: number;
  kind: string;
  band: string;
  surveyed: boolean;
  amount?: number;
}

/** "iron-ore" → "Iron ore". */
export const mineralName = (kind: string): string => {
  const words = kind.replace(/-/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** The map resource a building type works, if any (its first recipe's). */
export function resourceOfType(
  type: string,
  catalog: Catalog,
  resources: readonly ResourceInfo[],
): ResourceInfo | null {
  const name = catalog.buildings.find((b) => b.id === type)?.resources[0];
  return (name && resources.find((r) => r.name === name)) || null;
}

/**
 * What placing a building type shows: how far it works, and the hidden deposit
 * kinds it may only go near (a known find within `reach`). Null if it works no
 * map resource.
 */
export function workOf(
  type: string,
  catalog: Catalog,
  resources: readonly ResourceInfo[],
  knowledge: KnowledgeSnapshot | undefined,
): { reach: number; gated: string[]; prospects: boolean } | null {
  const res = resourceOfType(type, catalog, resources);
  if (!res) return null;
  const hidden = (k: string) => {
    const i = knowledge?.kinds.indexOf(k) ?? -1;
    return i >= 0 && knowledge!.hidden[i] === true;
  };
  const gated =
    res.kind === 'deposit' && knowledge?.hiddenDeposits ? (res.deposits ?? []).filter(hidden) : [];
  return { reach: res.reach, gated, prospects: res.kind === 'prospect' };
}

/** The building type that mines a deposit kind, if one does. */
export function mineFor(kind: string, catalog: Catalog, resources: readonly ResourceInfo[]): string | null {
  for (const b of catalog.buildings) {
    const res = resourceOfType(b.id, catalog, resources);
    if (res?.kind === 'deposit' && res.deposits?.includes(kind)) return b.id;
  }
  return null;
}

/** Rows for a prospector's hut's panel: how much of its area is searched, and what it found. */
export function prospectRows(
  area: ProspectArea,
  row: (label: string, ...value: (Node | string)[]) => HTMLElement,
): Node[] {
  const finds = Object.entries(area.finds).sort(([a], [b]) => (a < b ? -1 : 1));
  const out: Node[] = [
    row(
      'Searched',
      el('progress', { max: Math.max(1, area.tiles), value: area.searched }),
      ` ${area.searched} of ${area.tiles} rock tiles`,
    ),
    row(
      'Finds',
      finds.length === 0
        ? el('span', { class: 'dim' }, area.searched === 0 ? 'none yet' : 'nothing so far')
        : finds.map(([k, n]) => `${mineralName(k)} (${n} tile${n === 1 ? '' : 's'})`).join(', '),
    ),
  ];
  if (area.survey) {
    out.push(
      row(
        'Surveying',
        el('progress', { max: area.survey.need, value: area.survey.digs }),
        ` find at ${area.survey.col}, ${area.survey.row}`,
      ),
    );
  }
  if (area.tiles === 0) {
    out.push(el('div', { class: 'warn' }, 'No rock in reach: build prospector’s huts at a mountain foot.'));
  } else if (area.done) {
    out.push(
      el(
        'div',
        { class: 'dim' },
        'Area searched. Remove the hut and build the next one further along the mountain.',
      ),
    );
  }
  return out;
}

/** What a marker panel can do. */
export interface MarkerActions {
  row: (label: string, ...value: (Node | string)[]) => HTMLElement;
  send(line: string): void;
  /** Start placing a building type (the mine for this find). */
  place(type: string): void;
  /** The mine building for the find's kind, if any, with its name. */
  mine: { id: string; name: string } | null;
  close: HTMLElement;
}

/** The panel of a marker stake: what was found, and the survey order. */
export function markerPanel(at: FindAt, a: MarkerActions): Node[] {
  const { row } = a;
  const kind = at.kind ?? '?';
  const body: Node[] = [el('div', { class: 'ff-title' }, `${mineralName(kind)} find`, a.close)];
  body.push(row('Tile', `${at.col}, ${at.row}`));
  if (!at.surveyed) body.push(row('Deposit', `${at.band ?? 'small'} (rough size)`));
  if (at.surveyed) {
    body.push(row('Left here', String(at.amount ?? 0)));
    if (at.survey) {
      body.push(row('Whole deposit', `${at.survey.total} in ${at.survey.tiles} tiles`));
      body.push(
        row(
          'Best mine spot',
          at.survey.best
            ? `${at.survey.best.col}, ${at.survey.best.row} (reaches ${at.survey.bestReach})`
            : 'none: the deposit is gone',
        ),
      );
    }
  } else if (at.order) {
    body.push(
      row(
        'Survey',
        el('progress', { max: at.order.need, value: at.order.digs }),
        ` ${at.order.digs}/${at.order.need}`,
      ),
    );
    body.push(
      el(
        'div',
        { class: 'dim' },
        'A prospector’s hut within reach measures it. Without one, the order waits.',
      ),
    );
  } else {
    body.push(el('div', { class: 'dim' }, 'The size is a rough guess. A deeper survey measures every tile.'));
  }
  const actions = el('div', { class: 'actions' });
  if (!at.surveyed && !at.order) {
    const b = el(
      'button',
      { title: 'A prospector’s hut in reach spends a day measuring this deposit' },
      'Survey deeper',
    );
    b.onclick = () => a.send(`survey ${at.col} ${at.row}`);
    actions.append(b);
  }
  if (at.order) {
    const b = el('button', {}, 'Cancel survey');
    b.onclick = () => a.send(`cancel-survey ${at.col} ${at.row}`);
    actions.append(b);
  }
  if (a.mine) {
    const mine = a.mine;
    const b = el(
      'button',
      { class: 'primary', title: `Place a ${mine.name.toLowerCase()} near this find` },
      `Build ${mine.name.toLowerCase()}`,
    );
    b.onclick = () => a.place(mine.id);
    actions.append(b);
  }
  body.push(actions);
  return body;
}
