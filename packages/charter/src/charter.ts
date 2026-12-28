// Type-only: these interfaces are declared by their first consumers.
import type { NetworkService } from '@game/production';
import type { StoresService } from '@game/unlocks';
import {
  defineModule,
  intArg,
  isInt,
  isObj,
  maxArgs,
  placeArgs,
  rotationOf,
  wordArg,
  type Hasher,
  type ModuleContext,
} from '@game/sim';

/** One tier of the Charter: a big mixed order. Finishing it emits milestone "charter-<id>". */
export interface CharterTier {
  id: string;
  /** For the player: "Founding charter". */
  name: string;
  /** What the tier asks for, in this order on the panel. */
  goods: { good: string; amount: number }[];
  /** What finishing it opens, in words for the panel (the rules themselves wait for the milestone). */
  rewards: string[];
}

export const PRIORITIES = ['low', 'normal', 'high'] as const;
export type CharterPriority = (typeof PRIORITIES)[number];

/** Every number is data (mods/base/mod.json `charter`). */
export interface CharterConfig {
  /** In order. Empty: the Charter can be built but asks for nothing. */
  tiers: CharterTier[];
  /** The Charter looks at its network this often, in ticks. */
  planEvery: number;
  /**
   * Most units of one good it has on order at a time. It fills bit by bit,
   * like a construction site, so porters are never swamped by one huge order.
   */
  batch: number;
  /**
   * Priority of a new Charter. It only ever takes what the player approved.
   * low: only stock above the floor, and only what is left after every other
   * open request in the network for that good (workshops, construction,
   * trade). normal: above the floor, after half of them. high: before all of
   * them, down to the last unit.
   */
  priority: CharterPriority;
  /**
   * Units of each good an approved delivery leaves in the network, except at
   * high priority. It may go below the network's own Keep, never below this.
   */
  floor: number;
  /**
   * Percent of the unfinished tier's goods that come back when the player takes
   * them back or the Charter goes, rounded down per good. Below 100, so the
   * Charter is no second store.
   */
  refundPercent: number;
  /** Only placeable in the HQ's network (far networks feed it through trade). */
  hqNetworkOnly: boolean;
  /** A placed Charter is a construction site first ('construction/start', kind "charter"). */
  construct: boolean;
}

export const CHARTER_DEFAULTS: CharterConfig = {
  tiers: [],
  planEvery: 50,
  batch: 4,
  priority: 'low',
  floor: 5,
  refundPercent: 50,
  hqNetworkOnly: true,
  construct: false,
};

/** What the Charter reads about the HQ and its people. Provided by population (declared by eras, its first consumer). */
interface Homes {
  hqNetwork(): number;
  /** Units of a good that people who eat from the depots may take next dawn. */
  nextMeals(network: number, good: string): number;
}

/** What other modules read about the Charter. */
export interface CharterService {
  /** Tiers finished, for the player (one player today). */
  tiersDone(): number;
}

declare module '@game/sim' {
  interface Services {
    charter: CharterService;
  }
}

/** All Charter state. One Charter per player; one player today. */
export interface CharterState {
  /**
   * Every good any tier asks for, sorted. `pile` is indexed by it. In a save from
   * before a tier's goods changed, the old list, until `catchUp` adds the new ones.
   */
  goods: string[];
  /** The Charter's site in the network, -1 while there is none. */
  site: number;
  col: number;
  row: number;
  /** 0 while it is a construction site. */
  built: number;
  /** Index into PRIORITIES. */
  priority: number;
  /** The tier being filled; tiers.length once all are done. */
  tier: number;
  /** Per good of the current tier, in its order: units delivered, and units on order not yet here. */
  delivered: number[];
  asked: number[];
  /**
   * Per good of the current tier: units the player lets the Charter have for
   * it, counting those delivered. Every tier starts at 0. Missing in saves from
   * before deliveries needed approval: nothing is approved there.
   */
  approved?: number[];
  /** Per good (`goods`): units given back that wait on the doorstep for porters. */
  pile: number[];
  /** Units that came back over the game. */
  released: number;
  /** Tick each tier was finished, in order. */
  log: number[];
}

type Ctx = ModuleContext<CharterConfig>;

const net = (ctx: Ctx): NetworkService => ctx.service('network');
const stores = (ctx: Ctx): StoresService => ctx.service('stores');
const homes = (ctx: Ctx): Homes => ctx.service('homes');
const hqNetwork = (ctx: Ctx): number => homes(ctx).hqNetwork();

const tierOf = (s: CharterState, ctx: Ctx): CharterTier | undefined => ctx.config.tiers[s.tier];

/** Every good any tier asks for, sorted. */
const goodsOf = (cfg: CharterConfig): string[] =>
  [...new Set(cfg.tiers.flatMap((t) => t.goods.map((g) => g.good)))].sort();

function addPile(s: CharterState, good: string, n: number): void {
  const i = s.goods.indexOf(good);
  if (i >= 0) s.pile[i] = Math.max(0, s.pile[i]! + n);
}

function resetTier(s: CharterState, ctx: Ctx): void {
  const n = tierOf(s, ctx)?.goods.length ?? 0;
  s.delivered = new Array<number>(n).fill(0);
  s.asked = new Array<number>(n).fill(0);
  s.approved = new Array<number>(n).fill(0);
}

/**
 * A save from before a tier asked for another good (the Market charter's fish
 * became preserved food): what was delivered for that place in the tier still
 * counts, but the new good needs its own approval, and orders for the old one
 * are taken back. Old goods a porter already carries go back to the network.
 * Runs after a load, not during it, so the loaded state's hash still matches.
 */
function catchUp(s: CharterState, ctx: Ctx): void {
  const asks = goodsOf(ctx.config);
  const fresh = asks.filter((g) => !s.goods.includes(g));
  if (fresh.length === 0) return;
  const dropped = s.goods.filter((g) => !asks.includes(g));
  tierOf(s, ctx)?.goods.forEach(({ good }, i) => {
    if (!fresh.includes(good)) return;
    if (s.site >= 0) for (const old of dropped) net(ctx).withdraw?.(s.site, old, s.asked[i]!);
    s.asked[i] = 0;
    if (s.approved) s.approved[i] = s.delivered[i]!;
  });
  const goods = [...s.goods, ...fresh].sort();
  s.pile = goods.map((g) => s.pile[s.goods.indexOf(g)] ?? 0);
  s.goods = goods;
}

/** The network the Charter feeds from, -1 if none (not built, or outside the HQ's network when that is the rule). */
function feedNetwork(s: CharterState, ctx: Ctx): number {
  if (s.site < 0 || !s.built) return -1;
  const n = net(ctx).networkOf(s.site);
  if (n < 0) return -1;
  return ctx.config.hqNetworkOnly && n !== hqNetwork(ctx) ? -1 : n;
}

/**
 * Units of a good that others wait for: sites (`open` counts the Charter's own
 * unserved ones too, up to `asked`), and people who eat from the depots at dawn.
 */
const othersWait = (ctx: Ctx, network: number, good: string, asked: number): number =>
  Math.max(0, (net(ctx).open?.(network, good) ?? 0) - asked) + homes(ctx).nextMeals(network, good);

/**
 * Units the Charter may order: stock above the floor, less what other sites
 * wait for: all of it at low priority, half at normal. At high priority it
 * orders whatever the stock, and what comes in goes to it first.
 */
export function freeToTake(priority: CharterPriority, above: number, others: number): number {
  if (priority === 'high') return Infinity;
  return above - (priority === 'low' ? others : Math.floor(others / 2));
}

const isHigh = (s: CharterState): boolean => PRIORITIES[s.priority] === 'high';

/** The player picks a priority. Off high, orders nobody is bringing yet go back: they were made below the floor. */
function setPriority(s: CharterState, ctx: Ctx, priority: number): void {
  const wasHigh = isHigh(s);
  s.priority = priority;
  if (s.site < 0 || !s.built) return;
  net(ctx).ahead?.(s.site, isHigh(s));
  if (wasHigh && !isHigh(s))
    tierOf(s, ctx)?.goods.forEach(({ good }, i) => {
      s.asked[i]! -= net(ctx).withdraw?.(s.site, good, s.asked[i]!) ?? 0;
    });
}

/** Take back orders for good `i` of the tier past what is approved. Units a porter already carries still come. */
function trim(s: CharterState, ctx: Ctx, i: number): void {
  const { good } = tierOf(s, ctx)!.goods[i]!;
  const over = Math.min(s.asked[i]!, s.delivered[i]! + s.asked[i]! - (s.approved?.[i] ?? 0));
  if (over > 0) s.asked[i]! -= net(ctx).withdraw?.(s.site, good, over) ?? 0;
}

/** Order what is approved and free. */
function plan(s: CharterState, ctx: Ctx): void {
  const tier = tierOf(s, ctx);
  const n = feedNetwork(s, ctx);
  // Also for one built, or loaded from an older save, with its priority already high.
  if (s.site >= 0 && s.built) net(ctx).ahead?.(s.site, isHigh(s));
  if (!tier || n < 0) return;
  tier.goods.forEach(({ good }, i) => {
    trim(s, ctx, i);
    const asked = s.asked[i]!;
    const above = net(ctx).stock(n, good) - ctx.config.floor;
    const k = Math.min(
      (s.approved?.[i] ?? 0) - s.delivered[i]! - asked,
      ctx.config.batch - asked,
      freeToTake(PRIORITIES[s.priority]!, above, othersWait(ctx, n, good, asked)),
    );
    if (k > 0) {
      net(ctx).request(s.site, good, k);
      s.asked[i]! += k;
    }
  });
}

/** Where a good stands in the current tier, -1 if it doesn't ask for it. */
const goodAt = (s: CharterState, ctx: Ctx, good: unknown): number =>
  tierOf(s, ctx)?.goods.findIndex((g) => g.good === good) ?? -1;

/** The player lets the Charter have `amount` units of a good for this tier, in all. */
function approve(s: CharterState, ctx: Ctx, i: number, amount: number): void {
  const tier = tierOf(s, ctx)!;
  s.approved ??= tier.goods.map(() => 0);
  s.approved[i] = Math.min(amount, tier.goods[i]!.amount);
  if (s.site >= 0) trim(s, ctx, i);
}

/** Units that come back of `n` taken out of the unfinished tier; the rest is lost. */
const refund = (ctx: Ctx, n: number): number => Math.floor((n * ctx.config.refundPercent) / 100);

/** The player takes goods back from the unfinished tier, at a loss. They are no longer approved, so they stay back. */
function giveBack(s: CharterState, ctx: Ctx, i: number, amount: number): void {
  const k = Math.min(amount, s.delivered[i]!);
  if (k <= 0) return;
  const { good } = tierOf(s, ctx)!.goods[i]!;
  const back = refund(ctx, k);
  s.delivered[i]! -= k;
  s.released += back;
  addPile(s, good, back);
  net(ctx).offer(s.site, good, back);
  approve(s, ctx, i, Math.min(s.approved?.[i] ?? 0, s.delivered[i]!));
}

function finishTier(s: CharterState, ctx: Ctx): void {
  const tier = tierOf(s, ctx);
  if (!tier || !tier.goods.every((g, i) => s.delivered[i]! >= g.amount)) return;
  s.log.push(ctx.tick);
  s.tier++;
  resetTier(s, ctx);
  ctx.emit('unlocks/milestone', { name: `charter-${tier.id}` });
}

function place(s: CharterState, ctx: Ctx, col: number, row: number, rotation?: number): void {
  if (s.site >= 0) return;
  const site = net(ctx).addSite(col, row, rotation);
  s.site = site;
  s.col = col;
  s.row = row;
  s.built = ctx.config.construct ? 0 : 1;
  if (ctx.config.construct) ctx.emit('construction/start', { site, kind: 'charter', col, row });
}

/**
 * The building goes. refundPercent of what the unfinished tier holds goes back
 * out as a pile; finished tiers stay done. A ruin leaves part of its cost as well.
 */
function remove(s: CharterState, ctx: Ctx, ruin = false): void {
  if (s.site < 0 || !s.built) return;
  const tier = tierOf(s, ctx);
  tier?.goods.forEach(({ good }, i) => {
    net(ctx).offer(s.site, good, refund(ctx, s.delivered[i]!));
  });
  const network = net(ctx);
  if (ruin) ctx.emit('construction/demolished', { site: s.site, kind: 'charter' });
  else if (network.abandon) network.abandon(s.site);
  else network.removeSite(s.site);
  s.site = -1;
  s.built = 0;
  s.pile = s.pile.map(() => 0);
  resetTier(s, ctx);
}

/** Every unit there is: more than any tier asks for. */
const ALL = 0x7fffffff;

/** An amount of 0 or more, or "all". */
function unitsArg(args: readonly string[], i: number): number {
  if (args[i] === 'all') return ALL;
  const n = intArg(args, i, 'amount');
  if (n < 0) throw new Error('<amount> must be 0 or more');
  return n;
}

function validate(cfg: CharterConfig): void {
  const posInt = (v: number) => Number.isInteger(v) && v >= 1;
  if (!posInt(cfg.planEvery) || !posInt(cfg.batch))
    throw new Error('charter: planEvery and batch must be 1 or more');
  if (!PRIORITIES.includes(cfg.priority))
    throw new Error(`charter: unknown priority "${String(cfg.priority)}"`);
  if (!Number.isInteger(cfg.floor) || cfg.floor < 0) throw new Error('charter: floor must be 0 or more');
  if (!Number.isInteger(cfg.refundPercent) || cfg.refundPercent < 0 || cfg.refundPercent > 100)
    throw new Error('charter: refundPercent must be 0..100');
  const ids = new Set<string>();
  for (const t of cfg.tiers) {
    if (!/^[a-z][a-z0-9-]*$/.test(t.id))
      throw new Error(`charter: tier id "${t.id}" must be lowercase words`);
    if (ids.has(t.id)) throw new Error(`charter: tier "${t.id}" is listed twice`);
    ids.add(t.id);
    if (t.goods.length === 0) throw new Error(`charter: tier "${t.id}" asks for nothing`);
    const goods = new Set<string>();
    for (const g of t.goods) {
      if (!posInt(g.amount)) throw new Error(`charter: tier "${t.id}" ${g.good}: amount must be 1 or more`);
      if (goods.has(g.good)) throw new Error(`charter: tier "${t.id}" lists ${g.good} twice`);
      goods.add(g.good);
    }
  }
}

export interface CharterGoodSnapshot {
  good: string;
  need: number;
  /** Delivered to the Charter (not counted as stock). */
  have: number;
  /** Of those, units that come back if the player takes them out or removes the Charter. */
  back: number;
  /** On order, not here yet. */
  coming: number;
  /** Of those, units nobody is bringing yet. */
  waiting: number;
  /** Units the player lets it have for this tier in all, those delivered included. */
  approved: number;
  /** The feeding network's stock (0 while there is none). */
  stock: number;
  /** Units other sites of the network wait for: at low priority they go first, at normal half of them. */
  others: number;
}

export interface CharterSnapshot {
  /** Placed or being built. */
  placed: boolean;
  built: boolean;
  col: number;
  row: number;
  /** The network it stands in, -1 if none. */
  network: number;
  /** False while it stands outside the HQ's network (and that is the rule): it orders nothing. */
  feeding: boolean;
  priority: CharterPriority;
  tiers: { id: string; name: string; rewards: string[] }[];
  /** Index of the tier being filled; tiers.length once all are done. */
  tier: number;
  /** The current tier's goods with progress; empty once all tiers are done. */
  goods: CharterGoodSnapshot[];
  /** Every finished tier: `seq` counts from 1, so the UI can tell new ones. */
  finished: { seq: number; tick: number; tier: number }[];
  /** Units given back over the game. */
  released: number;
  /** Units of each good it leaves in the network, except at high priority. */
  floor: number;
}

function snapshotOf(s: CharterState, ctx: Ctx): CharterSnapshot {
  const network = s.site >= 0 && s.built ? net(ctx).networkOf(s.site) : -1;
  const feed = feedNetwork(s, ctx);
  return {
    placed: s.site >= 0,
    built: s.site >= 0 && s.built === 1,
    col: s.col,
    row: s.row,
    network,
    feeding: feed >= 0,
    priority: PRIORITIES[s.priority]!,
    tiers: ctx.config.tiers.map((t) => ({ id: t.id, name: t.name, rewards: [...t.rewards] })),
    tier: s.tier,
    goods: (tierOf(s, ctx)?.goods ?? []).map(({ good, amount }, i) => {
      return {
        good,
        need: amount,
        have: s.delivered[i]!,
        back: refund(ctx, s.delivered[i]!),
        coming: s.asked[i]!,
        waiting: s.site >= 0 ? (net(ctx).waiting?.(s.site, good) ?? 0) : 0,
        approved: s.approved?.[i] ?? 0,
        stock: network >= 0 ? net(ctx).stock(network, good) : 0,
        others: network >= 0 ? othersWait(ctx, network, good, s.asked[i]!) : 0,
      };
    }),
    finished: s.log.map((tick, i) => ({ seq: i + 1, tick, tier: i })),
    released: s.released,
    floor: ctx.config.floor,
  };
}

/**
 * The Charter: the settlement's standing order to the crown. One per player,
 * placed in the HQ's network. Each tier is a big mixed order that porters fill
 * bit by bit, like a construction site; there is no big store. Nothing goes
 * there until the player approves it, good by good; approved goods may take the
 * network below its Keep, down to a fixed floor (at high priority, to the last). A finished tier emits 'unlocks/milestone' "charter-<tier id>", which
 * unlock rules, house, workshop and depot levels and the eras can wait for.
 */
export const charterModule = defineModule<CharterState, CharterConfig>({
  id: 'charter',
  needs: ['world', 'network', 'stores', 'homes'],
  provides: ['charter'],
  defaults: CHARTER_DEFAULTS,

  init(ctx) {
    validate(ctx.config);
    const goods = goodsOf(ctx.config);
    const s: CharterState = {
      goods,
      site: -1,
      col: -1,
      row: -1,
      built: 0,
      priority: PRIORITIES.indexOf(ctx.config.priority),
      tier: 0,
      delivered: [],
      asked: [],
      pile: goods.map(() => 0),
      released: 0,
      log: [],
    };
    resetTier(s, ctx);
    ctx.service('world').addBuildVeto({
      id: 'charter/place',
      priority: 150,
      check(col, row, _kind, type) {
        if (type !== 'charter') return null;
        if (s.site >= 0) return 'charter-exists';
        const n = stores(ctx).networkAt(col, row);
        if (n < 0) return 'no-depot';
        return ctx.config.hqNetworkOnly && n !== hqNetwork(ctx) ? 'charter-hq-only' : null;
      },
    });
    return s;
  },

  provide: (s) => ({
    charter: { tiersDone: () => s.log.length } satisfies CharterService,
  }),

  tick(s, ctx) {
    if (ctx.tick % ctx.config.planEvery !== 0) return;
    catchUp(s, ctx);
    plan(s, ctx);
  },

  commands: {
    /** { col, row, rotation? }: the Charter, in the HQ's network. One per player. */
    'charter/place'(s, d, ctx) {
      if (!isObj(d) || !isInt(d['col']) || !isInt(d['row'])) return;
      const rotation = rotationOf(d);
      if (rotation === null) return;
      if (ctx.service('world').permitBuild(d['col'], d['row'], 'building', 'charter', rotation))
        place(s, ctx, d['col'], d['row'], rotation);
    },
    /** {}: tear the Charter down. refundPercent of the unfinished tier's goods goes back out as a pile. */
    'charter/remove'(s, _d, ctx) {
      remove(s, ctx);
    },
    /** { priority: low | normal | high } */
    'charter/setPriority'(s, d, ctx) {
      const p = PRIORITIES.indexOf((isObj(d) ? d['priority'] : undefined) as CharterPriority);
      if (p >= 0) setPriority(s, ctx, p);
    },
    /** { good, amount }: the Charter may have this many units of a good for the current tier, in all. 0 = none. */
    'charter/approve'(s, d, ctx) {
      if (!isObj(d) || !isInt(d['amount']) || d['amount'] < 0) return;
      catchUp(s, ctx);
      const i = goodAt(s, ctx, d['good']);
      if (i >= 0) approve(s, ctx, i, d['amount']);
    },
    /** { good, amount }: units leave the unfinished tier and are no longer approved; refundPercent of them go back to the network. */
    'charter/giveBack'(s, d, ctx) {
      if (!isObj(d) || !isInt(d['amount']) || s.site < 0) return;
      catchUp(s, ctx);
      const i = goodAt(s, ctx, d['good']);
      if (i >= 0) giveBack(s, ctx, i, d['amount']);
    },
  },

  on: {
    'construction/cancel'(s, { site }) {
      if (site !== s.site || s.built) return;
      s.site = -1;
    },
    'construction/finished'(s, { site }) {
      if (site === s.site) s.built = 1;
    },
    'territory/ruined'(s, { col, row }, ctx) {
      if (s.col === col && s.row === row) remove(s, ctx, true);
    },
    'network/delivered'(s, { site, good, amount }, ctx) {
      if (site !== s.site || s.site < 0) return;
      catchUp(s, ctx);
      const i = goodAt(s, ctx, good);
      if (i < 0) {
        // Not wanted any more (nothing orders without a tier): back to the network.
        net(ctx).offer(site, good, amount);
        addPile(s, good, amount);
        return;
      }
      s.asked[i] = Math.max(0, s.asked[i]! - amount);
      s.delivered[i]! += amount;
      finishTier(s, ctx);
    },
    'network/pickedUp'(s, { site, good, amount }) {
      if (site === s.site) addPile(s, good, -amount);
    },
  },

  console: {
    'place-charter': {
      help: "Place the Charter in the HQ's network (one per player): it takes big orders of goods tier by tier",
      usage: '<col> <row> [rotation 0..5]',
      command: 'charter/place',
      parse: placeArgs,
    },
    'remove-charter': {
      help: "Tear the Charter down. Part of its unfinished tier's goods goes back out, the rest is lost; finished tiers stay done",
      usage: '',
      command: 'charter/remove',
      parse: (args) => (maxArgs(args, 0), {}),
    },
    'charter-priority': {
      help: 'Set the Charter priority: low (after everything else), normal, or high (before homes and workshops, down to the last unit)',
      usage: '<low|normal|high>',
      command: 'charter/setPriority',
      parse: (args) => (maxArgs(args, 1), { priority: wordArg(args, 0, 'priority') }),
    },
    'charter-approve': {
      help: 'Let the Charter have a good for the tier being filled: this many units in all, or all it asks for. It may take the network below Keep, down to the floor. 0 stops it',
      usage: '<good> <amount|all>',
      command: 'charter/approve',
      parse: (args) => (maxArgs(args, 2), { good: wordArg(args, 0, 'good'), amount: unitsArg(args, 1) }),
    },
    'charter-give-back': {
      help: 'Take goods out of the tier being filled. Part of them comes back, the rest is lost; they are no longer approved',
      usage: '<good> <amount|all>',
      command: 'charter/giveBack',
      parse: (args) => (maxArgs(args, 2), { good: wordArg(args, 0, 'good'), amount: unitsArg(args, 1) }),
    },
  },

  queries: {
    charter: {
      help: 'The Charter: where, priority, the tier being filled with each good (have/need, approved, coming, stock)',
      stat: true,
      run(s, args, ctx) {
        maxArgs(args, 0);
        const snap = snapshotOf(s, ctx);
        return {
          at: snap.placed ? `${snap.col},${snap.row}${snap.built ? '' : ' (building)'}` : 'not placed',
          feeding: snap.feeding,
          priority: snap.priority,
          tier: ctx.config.tiers[s.tier]?.name ?? 'all tiers done',
          goods: snap.goods.map(
            (g) =>
              `${g.good}: ${g.have}/${g.need} approved ${g.approved}, coming ${g.coming}, stock ${g.stock}`,
          ),
          done: snap.finished.map((f) => ({ tier: ctx.config.tiers[f.tier]?.name, tick: f.tick })),
          released: s.released,
          floor: snap.floor,
        };
      },
    },
  },

  hash(s: CharterState, h: Hasher) {
    h.i32(s.site).i32(s.col).i32(s.row).u32(s.built).u32(s.priority).u32(s.tier).u32(s.released);
    h.u32(s.delivered.length);
    s.delivered.forEach((d, i) => h.u32(d).u32(s.asked[i]!));
    // No approvals hash as in games from before there were any.
    if (s.approved?.some((n) => n > 0)) {
      h.string('approved');
      for (const n of s.approved) h.u32(n);
    }
    h.u32(s.goods.length);
    s.goods.forEach((g, i) => h.string(g).u32(s.pile[i]!));
    h.u32(s.log.length);
    for (const t of s.log) h.u32(t);
  },

  snapshot: (s, ctx) => snapshotOf(s, ctx),
});
