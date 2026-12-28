// Type-only: these interfaces are declared by their first consumers.
import type {} from '@game/eras';
import type { PathfindingService } from '@game/pathfinding';
import type { NetworkService } from '@game/production';
import type {} from '@game/raiders';
import type {} from '@game/roads';
import { defineModule, intArg, isInt, isObj, maxArgs, wordArg, type ModuleContext } from '@game/sim';
import type {} from '@game/time';
import type {} from '@game/trade';
import { FOOTPRINT_LAYER, hexDistance, neighbor, offsetToAxial, type Offset } from '@game/world';
import { checkConfig, MERCHANT_DEFAULTS, type MerchantConfig } from './config';
import { offerOf, type Offer } from './offer';

declare module '@game/sim' {
  interface SimEvents {
    /** The merchant's time is up. An event, so that goods that got there in the same tick still count. */
    'merchant/packUp': { site: number };
  }
}

/** What the merchant is doing. */
export const enum Merchant {
  Coming = 0,
  Here = 1,
  Leaving = 2,
}
const STATE_NAMES = ['coming', 'here', 'leaving'] as const;

interface Visit {
  /** A number of its own for each season of the game: decides the offer. */
  season: number;
  state: Merchant;
  /** Where they stand while they are here, and where they came into view (row * map width + col). */
  spot: number;
  from: number;
  /** Where they are, the way ahead, the steps taken and progress to the next. */
  tile: number;
  path: Int32Array;
  step: number;
  progress: number;
  /** The site goods are brought to and fetched from; -1 unless they are here. */
  site: number;
  /** The tick they pack up. */
  until: number;
  /** Per deal of the offer: how often the player wants it, and how often it was done. */
  want: number[];
  done: number[];
  /** Per good wanted: pieces that came and paid for nothing yet, and pieces on order. */
  paid: number[];
  asked: number[];
}

/** Something to tell the player. */
export interface MerchantNews {
  /** Counts up over the game. */
  seq: number;
  day: number;
  kind: 'arrived' | 'left';
  col: number;
  row: number;
  /** left: what was traded, if anything. */
  got?: { good: string; amount: number }[];
  gave?: { good: string; amount: number }[];
}

export interface MerchantState {
  width: number;
  /** Decides all the offers, drawn from the map's seed. 0 in a game without a merchant. */
  salt: number;
  visit: Visit | null;
  /** The latest news, oldest first. */
  news: MerchantNews[];
  seq: number;
}

export interface VisitSnapshot {
  state: (typeof STATE_NAMES)[number];
  /** Where they are now. */
  col: number;
  row: number;
  /** The good on their donkey: the first one for sale that isn't sold out. */
  load?: string;
  /** What they trade. Only while they are here: nobody knows it before. */
  trade?: {
    /** Ticks until they leave. */
    ticksLeft: number;
    sells: { good: string; most: number }[];
    /** Pieces brought that paid for nothing yet, and pieces on order. */
    wants: { good: string; here: number; coming: number }[];
    /** `give` pieces of `pay` for `get` of `sell`: how often the player wants it, and how often it was done. */
    deals: { sell: string; pay: string; get: number; give: number; want: number; done: number }[];
  };
}

export interface MerchantSnapshot {
  visit?: VisitSnapshot;
  news: MerchantNews[];
}

type Ctx = ModuleContext<MerchantConfig>;

const NEWS_KEPT = 4;
/** More than a year has seasons, so that each gets a number of its own. */
const SEASONS = 64;
/** How far from the headquarters' door they stand, best first. */
const SPOT_STEPS = [2, 3, 4, 1];
/** A step costs at least this much where there is no way (any more): they get through, slowly. */
const NO_WAY_COST = 1000;

const net = (ctx: Ctx): NetworkService => ctx.service('network');
const pf = (ctx: Ctx): PathfindingService => ctx.service('pathfinding');
const profileOf = (ctx: Ctx) => pf(ctx).profile(ctx.config.profile);
const tileAt = (s: MerchantState, tile: number): Offset => ({
  col: tile % s.width,
  row: Math.floor(tile / s.width),
});
const apart = (a: Offset, b: Offset): number =>
  hexDistance(offsetToAxial(a.col, a.row), offsetToAxial(b.col, b.row));
const offer = (s: MerchantState, ctx: Ctx, v: Visit): Offer => offerOf(s.salt, v.season, ctx.config);
const today = (ctx: Ctx) => Math.floor(ctx.tick / ctx.service('time').ticksPerDay);

function tell(s: MerchantState, ctx: Ctx, news: Omit<MerchantNews, 'seq' | 'day'>): void {
  s.news.push({ seq: ++s.seq, day: today(ctx), ...news });
  if (s.news.length > NEWS_KEPT) s.news.shift();
}

// --- The way there and back ----------------------------------------------------

/** Tiles at `steps` steps from a tile, by row, then column. */
function ring(at: Offset, steps: number): Offset[] {
  const out: Offset[] = [];
  for (let row = at.row - steps; row <= at.row + steps; row++)
    for (let col = at.col - steps; col <= at.col + steps; col++)
      if (apart(at, { col, row }) === steps) out.push({ col, row });
  return out;
}

/** Open ground near the HQ's door where the merchant stands in nobody's doorway. */
function findSpot(ctx: Ctx, door: Offset, network: number): Offset | null {
  const world = ctx.service('world');
  const footprint = world.layers.denseLayer(FOOTPRINT_LAYER);
  const near = pf(ctx).field(profileOf(ctx), door.col, door.row, Math.max(...SPOT_STEPS) + 2);
  const stores = ctx.service('stores');
  const fits = (t: Offset) => {
    if (!world.layers.inBounds(t.col, t.row) || footprint.get(t.col, t.row) !== 0) return false;
    if (near.costAt(t.col, t.row) < 0 || stores.networkAt(t.col, t.row) !== network) return false;
    for (let dir = 0; dir < 6; dir++) {
      const n = neighbor(t.col, t.row, dir);
      const d = world.doorOf(n.col, n.row);
      if (d && d.col === t.col && d.row === t.row) return false;
    }
    return true;
  };
  for (const steps of SPOT_STEPS) {
    const spot = ring(door, steps).find(fits);
    if (spot) return spot;
  }
  return null;
}

/**
 * The merchant sets out for the headquarters: from any tile `distance` away
 * that has a way there, or, on a small island, from as far off as there is one.
 */
function setOut(s: MerchantState, ctx: Ctx, season: number): void {
  const network = ctx.service('homes').hqNetwork();
  // The HQ comes first among the stores.
  const hq = network < 0 ? undefined : ctx.service('storerooms').storerooms()[0];
  if (!hq) return;
  const door = ctx.service('world').doorOf(hq.col, hq.row) ?? hq;
  const spot = findSpot(ctx, door, network);
  if (!spot) return;
  const { distance } = ctx.config;
  const field = pf(ctx).field(profileOf(ctx), spot.col, spot.row, distance);
  for (let far = distance; far > 1; far--) {
    const open = ring(spot, far).filter((t) => field.costAt(t.col, t.row) > 0);
    if (open.length === 0) continue;
    const from = open[ctx.rng.nextInt(open.length)]!;
    const { deals, wants } = offerOf(s.salt, season, ctx.config);
    const tile = from.row * s.width + from.col;
    s.visit = {
      season,
      state: Merchant.Coming,
      spot: spot.row * s.width + spot.col,
      from: tile,
      tile,
      path: field.pathToOrigin(from.col, from.row)!,
      step: 0,
      progress: 0,
      site: -1,
      until: 0,
      want: deals.map(() => 0),
      done: deals.map(() => 0),
      paid: wants.map(() => 0),
      asked: wants.map(() => 0),
    };
    return;
  }
}

function wayTo(s: MerchantState, ctx: Ctx, from: number, to: number): Int32Array | null {
  const a = tileAt(s, from);
  const b = tileAt(s, to);
  return pf(ctx).route(profileOf(ctx), a.col, a.row, b.col, b.row);
}

/** One tick's walking. True once they are there. */
function walk(s: MerchantState, ctx: Ctx, v: Visit): boolean {
  v.progress += ctx.config.speed;
  while (v.step < v.path.length) {
    const next = v.path[v.step]!;
    const a = tileAt(s, v.tile);
    const b = tileAt(s, next);
    const cost = pf(ctx).stepCost(profileOf(ctx), a.col, a.row, b.col, b.row) || NO_WAY_COST;
    if (v.progress < cost) return false;
    v.progress -= cost;
    v.tile = next;
    v.step++;
  }
  v.progress = 0;
  return true;
}

/** Something was built: if it stands in the way, they look for another. */
function reroute(s: MerchantState, ctx: Ctx, at: Offset): void {
  const v = s.visit;
  if (!v || v.state === Merchant.Here) return;
  if (!v.path.subarray(v.step).some((t) => apart(tileAt(s, t), at) <= 1)) return;
  const way = wayTo(s, ctx, v.tile, v.path[v.path.length - 1]!);
  if (!way) return;
  v.path = way;
  v.step = 0;
}

// --- Trading ---------------------------------------------------------------------

/** Pieces of the good for sale in deal `i` that the other deals for it already take. */
const takenBeside = (o: Offer, want: readonly number[], i: number): number =>
  o.deals.reduce((n, d, k) => (k !== i && d.sell === o.deals[i]!.sell ? n + want[k]! * d.get : n), 0);

/** The most often the player can ask for a deal, next to what they asked for already. */
const mostTimes = (o: Offer, want: readonly number[], i: number): number => {
  const { sell, get } = o.deals[i]!;
  const most = o.sells.find((x) => x.good === sell)!.most;
  return Math.max(0, Math.floor((most - takenBeside(o, want, i)) / get));
};

/** Do the deals that are paid for, then ask for what is still to pay, and give back what is too much. */
function settle(s: MerchantState, ctx: Ctx, v: Visit): void {
  const o = offer(s, ctx, v);
  const network = net(ctx);
  o.deals.forEach((d, i) => {
    const w = o.wants.indexOf(d.pay);
    while (v.done[i]! < v.want[i]! && v.paid[w]! >= d.give) {
      v.paid[w]! -= d.give;
      v.done[i]!++;
      network.offer(v.site, d.sell, d.get);
      ctx.emit('trade/arrived', { fromSite: v.site, toSite: -1, good: d.pay, amount: d.give });
      ctx.emit('trade/arrived', { fromSite: -1, toSite: v.site, good: d.sell, amount: d.get });
    }
  });
  o.wants.forEach((good, w) => {
    const owed = o.deals.reduce(
      (n, d, i) => (d.pay === good ? n + (v.want[i]! - v.done[i]!) * d.give : n),
      0,
    );
    const over = v.paid[w]! - owed;
    if (over > 0) {
      v.paid[w]! -= over;
      network.offer(v.site, good, over);
    }
    const more = owed - v.paid[w]! - v.asked[w]!;
    if (more > 0) {
      network.request(v.site, good, more);
      v.asked[w]! += more;
    } else if (more < 0) v.asked[w]! -= network.withdraw?.(v.site, good, -more) ?? 0;
  });
}

function arrive(s: MerchantState, ctx: Ctx, v: Visit): void {
  const at = tileAt(s, v.spot);
  v.state = Merchant.Here;
  v.path = new Int32Array(0);
  v.step = 0;
  v.site = ctx.service('relays').openSite(at.col, at.row);
  v.until = ctx.tick + ctx.config.stayDays * ctx.service('time').ticksPerDay;
  tell(s, ctx, { kind: 'arrived', ...at });
}

/** The merchant goes. Payment that bought nothing stays, and so do bought goods nobody fetched yet. */
function packUp(s: MerchantState, ctx: Ctx, v: Visit): void {
  const { deals, wants } = offer(s, ctx, v);
  wants.forEach((good, w) => {
    if (v.paid[w]! > 0) net(ctx).offer(v.site, good, v.paid[w]!);
  });
  net(ctx).abandon?.(v.site);
  const sum = (key: 'sell' | 'pay', each: 'get' | 'give') => {
    const out: { good: string; amount: number }[] = [];
    deals.forEach((d, i) => {
      if (v.done[i] === 0) return;
      const same = out.find((x) => x.good === d[key]);
      if (same) same.amount += v.done[i]! * d[each];
      else out.push({ good: d[key], amount: v.done[i]! * d[each] });
    });
    return out;
  };
  const got = sum('sell', 'get');
  const gave = sum('pay', 'give');
  v.state = Merchant.Leaving;
  v.site = -1;
  v.want = deals.map(() => 0);
  v.paid = wants.map(() => 0);
  v.asked = wants.map(() => 0);
  // No way back: straight there, slowly, as caravans do.
  v.path = wayTo(s, ctx, v.tile, v.from) ?? Int32Array.of(v.from);
  tell(s, ctx, { kind: 'left', ...tileAt(s, v.spot), ...(got.length > 0 ? { got, gave } : {}) });
}

function visitSnapshot(s: MerchantState, ctx: Ctx, v: Visit): VisitSnapshot {
  const o = offer(s, ctx, v);
  const sold = (good: string) =>
    o.deals.reduce((n, d, i) => (d.sell === good ? n + v.done[i]! * d.get : n), 0);
  const load = o.sells.find((x) => sold(x.good) < x.most)?.good;
  const at = { state: STATE_NAMES[v.state]!, ...tileAt(s, v.tile), ...(load ? { load } : {}) };
  if (v.state !== Merchant.Here) return at;
  return {
    ...at,
    trade: {
      ticksLeft: Math.max(0, v.until - ctx.tick),
      sells: o.sells,
      wants: o.wants.map((good, w) => ({ good, here: v.paid[w]!, coming: v.asked[w]! })),
      deals: o.deals.map((d, i) => ({ ...d, want: v.want[i]!, done: v.done[i]! })),
    },
  };
}

const snapshotOf = (s: MerchantState, ctx: Ctx): MerchantSnapshot => ({
  ...(s.visit ? { visit: visitSnapshot(s, ctx, s.visit) } : {}),
  news: s.news.map((n) => ({ ...n })),
});

/**
 * A travelling merchant. From `firstYear` on they walk to the headquarters once
 * each season, stay `stayDays` and leave. No money: they give goods for goods
 * worth `pricePercent` of theirs. The player says how much of each deal, and
 * porters carry the payment there and the bought goods away. What was not paid
 * in full when they leave is not traded.
 */
export const merchantModule = defineModule<MerchantState, MerchantConfig>({
  id: 'merchant',
  needs: ['time', 'world', 'pathfinding', 'network', 'relays', 'stores', 'storerooms', 'homes'],
  defaults: MERCHANT_DEFAULTS,

  init(ctx) {
    checkConfig(ctx.config);
    profileOf(ctx); // fail early on an unknown profile
    const world = ctx.service('world');
    const s: MerchantState = {
      width: world.layers.widthTiles,
      salt: ctx.config.firstYear > 0 ? ctx.rng.nextU32() || 1 : 0,
      visit: null,
      news: [],
      seq: 0,
    };
    world.addBuildVeto({
      id: 'merchant/spot',
      priority: 95,
      anyone: true,
      check: (col, row) =>
        s.visit && s.visit.state !== Merchant.Leaving && apart(tileAt(s, s.visit.spot), { col, row }) <= 1
          ? 'merchant'
          : null,
    });
    return s;
  },

  // A game without a merchant hashes as one from before there was any.
  untouched: (s) => s.salt === 0,

  tick(s, ctx) {
    const v = s.visit;
    if (!v) return;
    if (v.state === Merchant.Here) {
      if (ctx.tick >= v.until) ctx.emit('merchant/packUp', { site: v.site });
    } else if (walk(s, ctx, v)) {
      if (v.state === Merchant.Coming) arrive(s, ctx, v);
      else s.visit = null;
    }
  },

  commands: {
    /** { sell, pay, times }: how often to do a deal on this visit, in all. Those done stay done. */
    'merchant/trade'(s, d, ctx) {
      const v = s.visit;
      if (v?.state !== Merchant.Here || !isObj(d) || !isInt(d['times'])) return;
      const o = offer(s, ctx, v);
      const i = o.deals.findIndex((x) => x.sell === d['sell'] && x.pay === d['pay']);
      if (i < 0) return;
      v.want[i] = Math.max(v.done[i]!, Math.min(d['times'], mostTimes(o, v.want, i)));
      settle(s, ctx, v);
    },
  },

  on: {
    'time/dayStarted'(s, _day, ctx) {
      const { firstYear } = ctx.config;
      if (s.salt === 0 || s.visit) return;
      const { year, season, day: ofSeason } = ctx.service('time').date();
      if (year + 1 < firstYear || ofSeason !== ctx.config.day) return;
      setOut(s, ctx, year * SEASONS + season);
    },
    'merchant/packUp'(s, { site }, ctx) {
      if (s.visit?.state === Merchant.Here && s.visit.site === site) packUp(s, ctx, s.visit);
    },
    'network/delivered'(s, { site, good, amount }, ctx) {
      const v = s.visit;
      if (v?.state !== Merchant.Here || site !== v.site) return;
      const w = offer(s, ctx, v).wants.indexOf(good);
      if (w < 0) return;
      v.asked[w] = Math.max(0, v.asked[w]! - amount);
      v.paid[w]! += amount;
      settle(s, ctx, v);
    },
    'world/footprint'(s, { col, row, occupied }, ctx) {
      if (occupied) reroute(s, ctx, { col, row });
    },
  },

  hash(s, h) {
    h.u32(s.salt).u32(s.seq);
    const v = s.visit;
    h.u32(v ? 1 : 0);
    if (!v) return;
    for (const n of [v.season, v.state, v.spot, v.from, v.tile, v.step, v.progress, v.site, v.until])
      h.i32(n);
    h.bytes(v.path);
    for (const list of [v.want, v.done, v.paid, v.asked]) {
      h.u32(list.length);
      for (const n of list) h.i32(n);
    }
  },

  console: {
    'merchant-trade': {
      help: 'Trade with the merchant who is here: how often to do one of their deals, in all (see `merchant`)',
      usage: '<good for sale> <good wanted> <times>',
      command: 'merchant/trade',
      parse: (args) => (
        maxArgs(args, 3),
        {
          sell: wordArg(args, 0, 'good for sale'),
          pay: wordArg(args, 1, 'good wanted'),
          times: intArg(args, 2, 'times'),
        }
      ),
    },
  },

  queries: {
    merchant: {
      help: 'The travelling merchant: where, and while here the deals, what is on its way and what was done',
      stat: true,
      run: (s, args, ctx) => (maxArgs(args, 0), snapshotOf(s, ctx)),
    },
  },

  snapshot: snapshotOf,
});
