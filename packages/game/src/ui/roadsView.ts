import type { LinkSnapshot, RoadDetail } from '@game/roads';
import { el } from './dom';
import { workHours } from './recipeView';

/**
 * The network window's Roads tab: the ways between depots that porters relay
 * goods over, what paving each would take and save, and the roads there are.
 * The player picks a way and never draws one. It only builds elements; the
 * player UI fetches the data and sends the commands.
 */
export interface RoadsTabData {
  /** Links of the network shown (the `links` query). */
  links: readonly LinkSnapshot[];
  /** Its roads, being paved and done (the `roads` query). */
  roads: readonly RoadDetail[];
  /** What paving still waits for ("Needs the Hamlet era…"), null once it may start. */
  locked: string | null;
  ticksPerDay: number;
  /** The way shown on the map (see `pairKey`), or null. */
  picked: string | null;
  /** The road whose Take up button was pressed once. */
  confirmLift: number | null;
}

export interface RoadsTabHost {
  /** A depot's name, by id. */
  depot(id: number): string;
  goodAmount(good: string, amount: number | string): Node;
  /** Units of a good this network has in stock. */
  stock(good: string): number;
  onPick(key: string): void;
  onPave(from: number, to: number): void;
  onCancel(road: number): void;
  onLift(road: number): void;
}

/** One name for a way, whichever end is named first. */
export const pairKey = (a: number, b: number): string => (a < b ? `${a}-${b}` : `${b}-${a}`);

/** Porter hours a day that paving a link saves on trips with goods. */
export const hoursSaved = (l: LinkSnapshot, ticksPerDay: number): number =>
  (l.tripsPerDay * Math.max(0, l.ticks - l.ticksPaved) * 24) / Math.max(1, ticksPerDay);

/** Links worth listing, best to pave first: those that can be paved by what they save, then the rest by traffic. */
export function listedLinks(
  links: readonly LinkSnapshot[],
  roads: readonly { from: number; to: number }[],
  ticksPerDay: number,
): LinkSnapshot[] {
  const has = new Set(roads.map((r) => pairKey(r.from, r.to)));
  const open = (l: LinkSnapshot) => l.why === null || l.why === 'locked';
  return links
    .filter((l) => l.why !== 'being-paved' && !(l.why === 'paved' && has.has(pairKey(l.from, l.to))))
    .sort(
      (a, b) =>
        Number(open(b)) - Number(open(a)) ||
        hoursSaved(b, ticksPerDay) - hoursSaved(a, ticksPerDay) ||
        b.tripsPerDay - a.tripsPerDay,
    );
}

/** Why a link has no Pave button, in short and in full. */
const REASONS: Record<string, [short: string, full: string]> = {
  paved: ['Paved', 'Other roads already cover this way'],
  'not-worn': ['Not worn in', 'Porters have to wear in a clear path along most of the way first'],
  'no-route': ['No way', 'Porters can’t walk between these two depots now'],
};

/** What a road being paved is doing now. */
export function roadStage(r: Pick<RoadDetail, 'goods' | 'builders'>): string {
  if (r.builders > 0) return 'Builder at work';
  if (r.goods.every((g) => g.have > 0)) return 'Waiting for a free builder';
  if (r.goods.some((g) => g.have === 0 && g.coming > 0)) return 'Porters are bringing goods';
  return 'Waiting for spare goods: buildings come first';
}

const button = (label: string, title: string, run: () => void, cls = 'small'): HTMLElement => {
  const b = el('button', { class: cls, title }, label);
  b.onclick = (e) => {
    // The row under it would pick the way.
    e.stopPropagation();
    run();
  };
  return b;
};

export function roadsTab(d: RoadsTabData, host: RoadsTabHost): Node[] {
  const out: Node[] = [];
  const hours = (ticks: number) => (ticks > 0 ? workHours(ticks, d.ticksPerDay) : '—');
  const head = (label: string, title: string, cls = '') => el('th', { title, class: cls }, label);
  const tableRow = (key: string, ...cells: Node[]) => {
    const tr = el(
      'tr',
      {
        class: d.picked === key ? 'on' : '',
        tabindex: 0,
        title: 'Show this way on the map',
        'data-way': key,
      },
      ...cells,
    );
    tr.onclick = () => host.onPick(key);
    tr.onkeydown = (e) => {
      if (e.key === 'Enter' && e.target === tr) host.onPick(key);
    };
    return tr;
  };
  const wayName = (a: number, b: number) =>
    el('td', { class: 'l way' }, el('b', {}, host.depot(a)), ' ↔ ', el('b', {}, host.depot(b)));

  if (d.locked) out.push(el('div', { class: 'road-locked' }, `Paving: ${d.locked}`));

  const laying = d.roads.filter((r) => r.todo > 0);
  if (laying.length > 0) {
    out.push(el('h3', {}, 'Being paved'));
    for (const r of laying) {
      const done = r.tiles - r.todo;
      const card = el(
        'div',
        { class: `road-work ${d.picked === pairKey(r.from, r.to) ? 'on' : ''}`, tabindex: 0 },
        el(
          'div',
          { class: 'top' },
          el('span', {}, el('b', {}, host.depot(r.from)), ' ↔ ', el('b', {}, host.depot(r.to))),
          button('Stop', 'Stop paving. What is paved stays; goods on hand go back', () =>
            host.onCancel(r.id),
          ),
        ),
        el(
          'div',
          { class: 'meter', role: 'progressbar', 'aria-valuenow': done, 'aria-valuemax': r.tiles },
          el('b', { style: `width: ${Math.round((done * 100) / Math.max(1, r.tiles))}%` }),
        ),
        el('div', { class: 'dim' }, `${done} of ${r.tiles} tiles · ${roadStage(r)}`),
      );
      card.onclick = () => host.onPick(pairKey(r.from, r.to));
      out.push(card);
    }
  }

  const listed = listedLinks(d.links, d.roads, d.ticksPerDay);
  out.push(el('h3', {}, 'Busy ways between depots'));
  if (listed.length === 0) {
    out.push(
      el(
        'div',
        { class: 'dim' },
        d.links.length === 0
          ? 'No goods have gone from depot to depot here lately. Ways show up once porters relay goods over them.'
          : 'Every way porters relay goods over has its road.',
      ),
    );
  } else {
    const table = el(
      'table',
      { class: 'compare roads' },
      el(
        'tr',
        {},
        head('Way', '', 'l'),
        head('Trips', 'Trips with goods a day, both directions'),
        head('Now', 'How long one trip takes now, on empty paths. Mud makes it longer in spring'),
        head('Paved', 'How long it takes once paved, in any season'),
        head('Saves', 'Porter hours a day saved on trips with goods'),
        head('Cost', 'Goods for the tiles still to pave'),
        head('', ''),
      ),
    );
    for (const l of listed) {
      const saved = hoursSaved(l, d.ticksPerDay);
      const reason = l.why === null || l.why === 'locked' ? null : (REASONS[l.why] ?? [l.why, '']);
      const short = l.cost.some((c) => host.stock(c.good) < c.amount);
      table.append(
        tableRow(
          pairKey(l.from, l.to),
          wayName(l.from, l.to),
          el('td', {}, l.tripsPerDay >= 10 ? String(Math.round(l.tripsPerDay)) : l.tripsPerDay.toFixed(1)),
          el('td', {}, hours(l.ticks)),
          el('td', {}, reason ? '—' : hours(l.ticksPaved)),
          el('td', {}, reason ? '—' : `${saved >= 10 ? Math.round(saved) : saved.toFixed(1)} h`),
          el('td', {}, ...(l.cost.length > 0 ? l.cost.map((c) => host.goodAmount(c.good, c.amount)) : ['—'])),
          el(
            'td',
            {},
            l.why === null
              ? button(
                  'Pave',
                  short
                    ? 'Pave this way. There isn’t enough in stock for all of it yet: it goes on as goods come in, after buildings'
                    : 'Pave this way. Buildings get their goods first',
                  () => host.onPave(l.from, l.to),
                )
              : reason
                ? el('span', { class: 'dim', title: reason[1] }, reason[0])
                : '',
          ),
        ),
      );
    }
    out.push(table);
  }

  const done = d.roads.filter((r) => r.todo === 0);
  if (done.length > 0) {
    const table = el(
      'table',
      { class: 'compare roads' },
      el(
        'tr',
        {},
        head('Road', '', 'l'),
        head('Tiles', 'Paved tiles, and the tiles of the whole way when paving was stopped'),
        head('Trip', 'How long one trip takes'),
        head('', ''),
      ),
    );
    for (const r of done)
      table.append(
        tableRow(
          pairKey(r.from, r.to),
          wayName(r.from, r.to),
          el('td', {}, r.paved < r.tiles ? `${r.paved} of ${r.tiles}` : String(r.tiles)),
          el('td', {}, hours(r.ticks)),
          el(
            'td',
            {},
            button(
              d.confirmLift === r.id ? 'Really take up?' : 'Take up',
              'Take this road up again. Half its goods come back; tiles other roads use stay',
              () => host.onLift(r.id),
              d.confirmLift === r.id ? 'small danger' : 'small quiet',
            ),
          ),
        ),
      );
    out.push(el('h3', {}, 'Roads'), table);
  }
  out.push(
    el(
      'div',
      { class: 'dim' },
      'A road follows the path porters have worn in. It is quick to walk on any ground and never turns to mud.',
    ),
  );
  return out;
}

export const ROADS_CSS = `
#ui-network table.roads td.way { white-space: normal; }
#ui-network table.roads td .ff-good { justify-content: flex-end; }
#ui-network .road-locked { margin: 6px 0; padding: 6px 10px; border-radius: 6px; background: rgb(122 88 24 / .16); font-weight: 700; }
#ui-network .road-work { margin: 6px 0; padding: 6px 8px; border-radius: 6px; background: rgb(58 42 28 / .07); cursor: pointer; }
#ui-network .road-work:hover { background: rgb(227 195 90 / .18); }
#ui-network .road-work.on { background: rgb(227 195 90 / .32); }
#ui-network .road-work .top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
#ui-network .road-work .meter { height: 7px; margin: 5px 0; border-radius: 4px; background: rgb(0 0 0 / .18); overflow: hidden; }
#ui-network .road-work .meter > b { display: block; height: 100%; background: #8f8778; }
`;
