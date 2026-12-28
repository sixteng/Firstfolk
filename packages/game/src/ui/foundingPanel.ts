import type { SiteWait } from '@game/logistics';
import type { FoundingInfo, PartySnapshot } from '@game/trade';
import { el } from './dom';
import { materialsList } from './upgradeView';
import { siteWaitText } from './waitText';

/**
 * Founding a trading post far away, in words and rows: the tip while its place
 * is picked, and the part of a trade house's panel that sends a party and
 * follows it. Plain functions of the snapshot, so the panel stays small.
 */

/** A walk or a job in days: "under half a day", "about 1 day", "about 2.5 days". */
export function daysText(ticks: number, ticksPerDay: number): string {
  const halves = Math.round((2 * ticks) / Math.max(1, ticksPerDay));
  if (halves < 1) return 'under half a day';
  if (halves === 1) return 'about half a day';
  return `about ${halves / 2} ${halves === 2 ? 'day' : 'days'}`;
}

/** What a house's `can-found` query says about a tile. */
export interface PostRoute {
  ok: boolean;
  reason: string | null;
  tiles: number;
  ticks: number;
}

/** The way to a post, for the tip while placing it; undefined while the answer is on its way. */
export const routeText = (route: PostRoute | undefined, ticksPerDay: number): string =>
  route ? `${route.tiles} tiles, ${daysText(route.ticks, ticksPerDay)} on the road` : 'looking for a way…';

/** What the party does now, in words. */
export function partyText(p: PartySnapshot, ticksPerDay: number): string {
  const left = daysText(p.ticksLeft, ticksPerDay);
  switch (p.state) {
    case 'gathering':
      return p.settlers.have < p.settlers.need && Object.values(p.goods).every((g) => g.have >= g.need)
        ? 'Waiting for free settlers'
        : 'Gathering goods';
    case 'travelling':
      return `On the road: there in ${left}`;
    case 'building':
      return `Building the post: done in ${left}`;
    case 'returning':
      return `On its way back: home in ${left}`;
  }
}

/**
 * What a gathering party waits for, and why it isn't there yet, as building
 * sites say it. `waits`: all its trading post asked for, what caravans take to
 * other networks too, so no more than the party itself still needs.
 */
export function partyWaits(p: PartySnapshot, waits: readonly SiteWait[]): SiteWait[] {
  if (p.state !== 'gathering') return [];
  const missing = new Map(Object.entries(p.goods).map(([good, g]) => [good, g.need - g.have]));
  return waits.flatMap((w) => {
    const units = Math.min(w.units, missing.get(w.good) ?? 0);
    if (units <= 0) return [];
    missing.set(w.good, missing.get(w.good)! - units);
    return [{ ...w, units }];
  });
}

/** Goods and settlers a party would wait for, given what its network has. Empty: it can leave at once. */
export function partyShort(
  founding: FoundingInfo,
  stock: Record<string, number> | undefined,
  freeSettlers: number,
): string[] {
  const short = founding.goods.filter((g) => (stock?.[g.good] ?? 0) < g.amount).map((g) => g.good);
  return freeSettlers < founding.settlers ? [...short, 'settlers'] : short;
}

/** Posts that a party just finished: parties that were building, whose tile now holds a post. */
export function newPosts<T extends { col: number; row: number }>(
  before: readonly PartySnapshot[],
  now: readonly PartySnapshot[],
  posts: readonly T[],
): T[] {
  return before
    .filter(
      (p) =>
        p.state === 'building' && !now.some((x) => x.house === p.house && x.col === p.col && x.row === p.row),
    )
    .flatMap((p) => posts.filter((d) => d.col === p.col && d.row === p.row));
}

export interface FoundingHelpers {
  row(label: string, ...value: (Node | string)[]): HTMLElement;
  button(label: string, line: string, title?: string): HTMLElement;
  goodAmount(good: string, amount: number | string): HTMLElement;
  goodName(good: string): string;
  ticksPerDay: number;
}

/** The founding part of a trade house's panel: the party it sent, or what one would take. */
export function foundingSection(
  o: {
    house: number;
    founding: FoundingInfo;
    party?: PartySnapshot;
    /** What the house's site waits for (the `site-waits` query). */
    waits: readonly SiteWait[];
    stock?: Record<string, number>;
    freeSettlers: number;
    /** What it still needs before the player may send parties; null when open. */
    locked: string | null;
    /** The player wants to pick a place. */
    pick(): void;
    /** Show a tile on the map. */
    show(col: number, row: number): void;
  },
  h: FoundingHelpers,
): Node[] {
  const { party: p, founding } = o;
  const title = el(
    'h3',
    {
      title:
        'A party of settlers walks far off with goods and builds a trading post: a small depot, homes and trade in one, with a network and land of its own',
    },
    'Found a new trading post',
  );
  if (p) {
    const show = el('button', { title: 'Show the place on the map' }, 'Show place');
    show.onclick = () => o.show(p.col, p.row);
    return [
      title,
      h.row('Party', partyText(p, h.ticksPerDay)),
      ...(p.state === 'gathering'
        ? [
            h.row('Settlers', `${p.settlers.have} / ${p.settlers.need}`),
            h.row('Goods', materialsList(p.goods, { goodAmount: h.goodAmount })),
            ...partyWaits(p, o.waits).map((w) =>
              el('div', { class: w.why === 'coming' ? 'dim' : 'warn' }, siteWaitText(w, h.goodName)),
            ),
          ]
        : []),
      el(
        'div',
        { class: 'actions' },
        show,
        ...(p.state === 'returning'
          ? []
          : [
              h.button(
                p.state === 'gathering' ? 'Call it off' : 'Call it back',
                `recall-party ${o.house}`,
                'All it carries comes back to this network',
              ),
            ]),
      ),
    ];
  }
  const short = partyShort(founding, o.stock, o.freeSettlers);
  const goods = Object.fromEntries(
    founding.goods.map((g) => [g.good, { have: Math.min(o.stock?.[g.good] ?? 0, g.amount), need: g.amount }]),
  );
  const pick = el(
    'button',
    o.locked === null
      ? { title: 'Then click the place on the map, away from every network' }
      : { disabled: true, title: o.locked },
    'Pick a place…',
  );
  pick.onclick = () => o.pick();
  return [
    title,
    h.row(
      'Settlers',
      el(
        'span',
        o.freeSettlers < founding.settlers ? { class: 'warn' } : {},
        `${Math.min(o.freeSettlers, founding.settlers)} / ${founding.settlers} free`,
      ),
    ),
    h.row('Goods', materialsList(goods, { goodAmount: h.goodAmount }, short)),
    ...(o.locked !== null
      ? [el('div', { class: 'dim' }, o.locked)]
      : short.length > 0
        ? [el('div', { class: 'dim' }, 'Goods are gathered here first.')]
        : []),
    el('div', { class: 'dim' }, 'The party takes what it needs, even below Keep.'),
    el('div', { class: 'actions' }, pick),
  ];
}
