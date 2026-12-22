// Type-only: these interfaces are declared by their first consumers.
import type { NetworkService } from '@game/production';
import type { StockLineService } from '@game/trade';
import type { StoresService } from '@game/unlocks';
import {
  defineModule,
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
   * Priority of a new Charter. It only ever takes stock above Min. low: and
   * only what is left after every other open request in the network for that
   * good (workshops, construction, trade). normal: after half of them. high:
   * any stock above Min.
   */
  priority: CharterPriority;
  /**
   * When a network's stock of a good falls below Min, the Charter gives back
   * goods of that kind from its unfinished tier (the progress bar drops).
   * Finished tiers are never given back.
   */
  release: boolean;
  /** Only placeable in the HQ's network (far networks feed it through trade). */
  hqNetworkOnly: boolean;
  /** A placed Charter is a construction site first ('construction/start', kind "charter"). */
  construct: boolean;
  /** For the panel: the "raise Max" button sets Max to Min plus this. */
  raiseMaxBy: number;
}

export const CHARTER_DEFAULTS: CharterConfig = {
  tiers: [],
  planEvery: 50,
  batch: 4,
  priority: 'low',
  release: true,
  hqNetworkOnly: true,
  construct: false,
  raiseMaxBy: 40,
};

/** What the Charter reads about the HQ. Provided by population (declared by eras, its first consumer). */
interface HqNetwork {
  hqNetwork(): number;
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
  /** Every good any tier asks for, sorted. `pile` is indexed by it. */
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
  /** Per good (`goods`): units given back that wait on the doorstep for porters. */
  pile: number[];
  /** Units given back over the game. */
  released: number;
  /** Tick each tier was finished, in order. */
  log: number[];
}

type Ctx = ModuleContext<CharterConfig>;

const net = (ctx: Ctx): NetworkService => ctx.service('network');
const lines = (ctx: Ctx): StockLineService => ctx.service('stockLines');
const stores = (ctx: Ctx): StoresService => ctx.service('stores');
const hqNetwork = (ctx: Ctx): number => (ctx.service('homes') as HqNetwork).hqNetwork();

const tierOf = (s: CharterState, ctx: Ctx): CharterTier | undefined => ctx.config.tiers[s.tier];
const pileOf = (s: CharterState, good: string): number => s.pile[s.goods.indexOf(good)] ?? 0;

function addPile(s: CharterState, good: string, n: number): void {
  const i = s.goods.indexOf(good);
  if (i >= 0) s.pile[i] = Math.max(0, s.pile[i]! + n);
}

function resetTier(s: CharterState, ctx: Ctx): void {
  const n = tierOf(s, ctx)?.goods.length ?? 0;
  s.delivered = new Array<number>(n).fill(0);
  s.asked = new Array<number>(n).fill(0);
}

/** The network the Charter feeds from, -1 if none (not built, or outside the HQ's network when that is the rule). */
function feedNetwork(s: CharterState, ctx: Ctx): number {
  if (s.site < 0 || !s.built) return -1;
  const n = net(ctx).networkOf(s.site);
  if (n < 0) return -1;
  return ctx.config.hqNetworkOnly && n !== hqNetwork(ctx) ? -1 : n;
}

/**
 * Units the Charter may order: stock above Min, less what other sites wait
 * for (`open` counts the Charter's own unserved units too, up to `asked`): all
 * of it at low priority, half at normal, none at high.
 */
export function freeToTake(priority: CharterPriority, above: number, open: number, asked: number): number {
  const others = Math.max(0, open - asked);
  const share = priority === 'low' ? others : priority === 'normal' ? Math.floor(others / 2) : 0;
  return above - share;
}

function free(s: CharterState, ctx: Ctx, network: number, good: string, asked: number): number {
  const above = net(ctx).stock(network, good) - lines(ctx).line(network, good).min;
  return freeToTake(PRIORITIES[s.priority]!, above, net(ctx).open?.(network, good) ?? 0, asked);
}

/** Order what is free, and give back from the unfinished tier where the network fell below Min. */
function plan(s: CharterState, ctx: Ctx): void {
  const tier = tierOf(s, ctx);
  const n = feedNetwork(s, ctx);
  if (!tier || n < 0) return;
  tier.goods.forEach(({ good, amount }, i) => {
    if (ctx.config.release && s.delivered[i]! > 0) {
      const short = lines(ctx).line(n, good).min - net(ctx).stock(n, good) - pileOf(s, good);
      if (short > 0) {
        const k = Math.min(short, s.delivered[i]!);
        s.delivered[i]! -= k;
        s.released += k;
        addPile(s, good, k);
        net(ctx).offer(s.site, good, k);
        return;
      }
    }
    const k = Math.min(
      amount - s.delivered[i]! - s.asked[i]!,
      ctx.config.batch - s.asked[i]!,
      free(s, ctx, n, good, s.asked[i]!),
    );
    if (k > 0) {
      net(ctx).request(s.site, good, k);
      s.asked[i]! += k;
    }
  });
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
 * The building goes. What the unfinished tier holds goes back out as a pile;
 * finished tiers stay done. A ruin leaves part of its cost as well.
 */
function remove(s: CharterState, ctx: Ctx, ruin = false): void {
  if (s.site < 0 || !s.built) return;
  const tier = tierOf(s, ctx);
  tier?.goods.forEach(({ good }, i) => {
    if (s.delivered[i]! > 0) net(ctx).offer(s.site, good, s.delivered[i]!);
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

function validate(cfg: CharterConfig): void {
  const posInt = (v: number) => Number.isInteger(v) && v >= 1;
  if (!posInt(cfg.planEvery) || !posInt(cfg.batch))
    throw new Error('charter: planEvery and batch must be 1 or more');
  if (!PRIORITIES.includes(cfg.priority))
    throw new Error(`charter: unknown priority "${String(cfg.priority)}"`);
  if (!Number.isInteger(cfg.raiseMaxBy) || cfg.raiseMaxBy < 0)
    throw new Error('charter: raiseMaxBy must be 0 or more');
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
  /** On order, not here yet. */
  coming: number;
  /** The feeding network's stock and its line for the good (0s while there is none). */
  stock: number;
  min: number;
  max: number;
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
  released: number;
  raiseMaxBy: number;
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
      const line = network >= 0 ? lines(ctx).line(network, good) : undefined;
      return {
        good,
        need: amount,
        have: s.delivered[i]!,
        coming: s.asked[i]!,
        stock: network >= 0 ? net(ctx).stock(network, good) : 0,
        min: line?.min ?? 0,
        max: line?.max ?? 0,
      };
    }),
    finished: s.log.map((tick, i) => ({ seq: i + 1, tick, tier: i })),
    released: s.released,
    raiseMaxBy: ctx.config.raiseMaxBy,
  };
}

/**
 * The Charter: the settlement's standing order to the crown. One per player,
 * placed in the HQ's network. Each tier is a big mixed order that porters fill
 * bit by bit from stock above Min, like a construction site; there is no big
 * store. A finished tier emits 'unlocks/milestone' "charter-<tier id>", which
 * unlock rules, house, workshop and depot levels and the eras can wait for.
 */
export const charterModule = defineModule<CharterState, CharterConfig>({
  id: 'charter',
  needs: ['world', 'network', 'stockLines', 'stores', 'homes'],
  provides: ['charter'],
  defaults: CHARTER_DEFAULTS,

  init(ctx) {
    validate(ctx.config);
    const goods = [...new Set(ctx.config.tiers.flatMap((t) => t.goods.map((g) => g.good)))].sort();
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
    if (ctx.tick % ctx.config.planEvery === 0) plan(s, ctx);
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
    /** {}: tear the Charter down. The unfinished tier's goods go back out as a pile. */
    'charter/remove'(s, _d, ctx) {
      remove(s, ctx);
    },
    /** { priority: low | normal | high } */
    'charter/setPriority'(s, d) {
      const p = PRIORITIES.indexOf((isObj(d) ? d['priority'] : undefined) as CharterPriority);
      if (p >= 0) s.priority = p;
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
      const i = tierOf(s, ctx)?.goods.findIndex((g) => g.good === good) ?? -1;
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
      help: "Tear the Charter down. Its unfinished tier's goods go back out; finished tiers stay done",
      usage: '',
      command: 'charter/remove',
      parse: (args) => (maxArgs(args, 0), {}),
    },
    'charter-priority': {
      help: 'Set the Charter priority: low (after everything else), normal or high. It only ever takes stock above Min',
      usage: '<low|normal|high>',
      command: 'charter/setPriority',
      parse: (args) => (maxArgs(args, 1), { priority: wordArg(args, 0, 'priority') }),
    },
  },

  queries: {
    charter: {
      help: 'The Charter: where, priority, the tier being filled with each good (have/need, coming, stock, Min-Max)',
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
              `${g.good}: ${g.have}/${g.need} coming ${g.coming}, stock ${g.stock} (Min ${g.min} Max ${g.max})`,
          ),
          done: snap.finished.map((f) => ({ tier: ctx.config.tiers[f.tier]?.name, tick: f.tick })),
          released: s.released,
        };
      },
    },
  },

  hash(s: CharterState, h: Hasher) {
    h.i32(s.site).i32(s.col).i32(s.row).u32(s.built).u32(s.priority).u32(s.tier).u32(s.released);
    h.u32(s.delivered.length);
    s.delivered.forEach((d, i) => h.u32(d).u32(s.asked[i]!));
    h.u32(s.goods.length);
    s.goods.forEach((g, i) => h.string(g).u32(s.pile[i]!));
    h.u32(s.log.length);
    for (const t of s.log) h.u32(t);
  },

  snapshot: (s, ctx) => snapshotOf(s, ctx),
});
