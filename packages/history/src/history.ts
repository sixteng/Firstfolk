import { defineModule, intArg, maxArgs, type ModuleContext } from '@game/sim';
import type { ProductionDayReport } from '@game/production';
import type {} from '@game/outcome';
import type {} from '@game/population';
import type {} from '@game/time';
import type {} from '@game/trade';

/**
 * What history reads about goods and transport. Declared here by its
 * consumer and provided by logistics.
 */
export interface LedgerService {
  /** Units of each good in every network (depots and on the way into them), goods with none left out. */
  stockTotals(): Record<string, number>;
  /** The same per standing network (key: network id). */
  stockByNetwork(): Record<string, Record<string, number>>;
  /** Porters working now, those carrying or walking to a pickup, units nobody is bringing yet, units on doorsteps. */
  transport(): { porters: number; busy: number; waiting: number; piles: number };
}

declare module '@game/sim' {
  interface Services {
    ledger: LedgerService;
  }
}

export interface HistoryConfig {
  /** Days kept; older days are dropped. */
  maxDays: number;
}

export const HISTORY_DEFAULTS: HistoryConfig = { maxDays: 640 };

/** One finished day, as the Statistics window reads it. Goods and statuses with 0 are left out. */
export interface DaySample {
  day: number;
  /** At the end of the day. */
  settlers: number;
  arrived: number;
  left: number;
  porters: number;
  busy: number;
  waiting: number;
  piles: number;
  /** Buildings by status name at the end of the day, sites included. */
  status: Record<string, number>;
  /** At the end of the day. */
  stock: Record<string, number>;
  made: Record<string, number>;
  used: Record<string, number>;
  /** Went bad in stores, on doorsteps and in workplaces as the day ended. */
  spoiled: Record<string, number>;
  /** Per network (key: network id, as it was that day). */
  networks: Record<string, NetworkDay>;
}

/** One network's day. Goods with 0 are left out. */
export interface NetworkDay {
  stock: Record<string, number>;
  made: Record<string, number>;
  used: Record<string, number>;
  spoiled: Record<string, number>;
  /** Units trade caravans brought in, and took out to other networks. */
  tradeIn: Record<string, number>;
  tradeOut: Record<string, number>;
}

/** Answer of the `history` query: days oldest first. */
export interface HistorySnapshot {
  days: DaySample[];
}

/**
 * Plain numbers, indexed by `goods` and `statuses` (both only grow, in the
 * order first seen), so a save stays small. One entry per finished day.
 */
export interface HistoryState {
  goods: string[];
  statuses: string[];
  days: {
    day: number;
    /** settlers, arrived, left, porters, busy, waiting, piles. */
    n: number[];
    status: number[];
    stock: number[];
    made: number[];
    used: number[];
    /** Missing on days nothing went bad. */
    spoiled?: number[];
    /** Per network: id, then stock, made, used, trade in, trade out (by `goods`). Missing in older saves. */
    nets?: {
      n: number;
      stock: number[];
      made: number[];
      used: number[];
      tin: number[];
      tout: number[];
      spoiled?: number[];
    }[];
  }[];
  /** Counted during the day being played. */
  arrived: number;
  left: number;
  /** Trade during the day being played: network, good index, units in (+) per network. */
  tradeIn?: Record<string, Record<string, number>>;
  tradeOut?: Record<string, Record<string, number>>;
  /** Food eaten in depots and guard towers since the last day report: per network, good, units. */
  ate?: Record<string, Record<string, number>>;
}

type Ctx = ModuleContext<HistoryConfig>;
type Day = HistoryState['days'][number];

function indexOf(list: string[], key: string): number {
  const i = list.indexOf(key);
  if (i >= 0) return i;
  list.push(key);
  return list.length - 1;
}

/** Record values by name into a list indexed by `names`, growing `names` as needed. */
function pack(names: string[], values: Record<string, number>): number[] {
  const out: number[] = [];
  for (const key of Object.keys(values).sort()) {
    const i = indexOf(names, key);
    while (out.length <= i) out.push(0);
    out[i] = values[key]!;
  }
  return out;
}

function unpack(names: readonly string[], values: readonly number[]): Record<string, number> {
  const out: Record<string, number> = {};
  values.forEach((v, i) => {
    if (v !== 0) out[names[i]!] = v;
  });
  return out;
}

function dayOf(s: HistoryState, day: number): Day | undefined {
  for (let i = s.days.length - 1; i >= 0; i--) if (s.days[i]!.day === day) return s.days[i];
  return undefined;
}

function sample(s: HistoryState, day: number, ctx: Ctx): void {
  const people = ctx.service('people');
  const ledger = ctx.service('ledger');
  const t = ledger.transport();
  const byNet = ledger.stockByNetwork();
  const ids = [
    ...new Set([...Object.keys(byNet), ...Object.keys(s.tradeIn ?? {}), ...Object.keys(s.tradeOut ?? {})]),
  ]
    .map(Number)
    .filter((n) => n >= 0)
    .sort((a, b) => a - b);
  s.days.push({
    day,
    n: [people.total(), s.arrived, s.left, t.porters, t.busy, t.waiting, t.piles],
    status: [],
    stock: pack(s.goods, ledger.stockTotals()),
    made: [],
    used: [],
    nets: ids.map((n) => ({
      n,
      stock: pack(s.goods, byNet[String(n)] ?? {}),
      made: [],
      used: [],
      tin: pack(s.goods, s.tradeIn?.[String(n)] ?? {}),
      tout: pack(s.goods, s.tradeOut?.[String(n)] ?? {}),
    })),
  });
  s.arrived = 0;
  s.left = 0;
  s.tradeIn = {};
  s.tradeOut = {};
  if (s.days.length > ctx.config.maxDays) s.days.splice(0, s.days.length - ctx.config.maxDays);
}

function report(s: HistoryState, r: ProductionDayReport): void {
  const d = dayOf(s, r.day);
  if (!d) return;
  d.made = pack(s.goods, r.made);
  const used = { ...r.used };
  for (const mine of Object.values(s.ate ?? {}))
    for (const [good, n] of Object.entries(mine)) used[good] = (used[good] ?? 0) + n;
  d.used = pack(s.goods, used);
  d.status = pack(s.statuses, r.status);
  const byNetwork = { ...r.byNetwork };
  for (const [key, mine] of Object.entries(s.ate ?? {})) {
    const at = byNetwork[key] ?? { made: {}, used: {} };
    const sum = { ...at.used };
    for (const [good, n] of Object.entries(mine)) sum[good] = (sum[good] ?? 0) + n;
    byNetwork[key] = { made: at.made, used: sum };
  }
  delete s.ate;
  for (const key of Object.keys(byNetwork).sort()) {
    const n = Number(key);
    if (n < 0) continue;
    const nets = (d.nets ??= []);
    let net = nets.find((x) => x.n === n);
    if (!net) {
      net = { n, stock: [], made: [], used: [], tin: [], tout: [] };
      nets.push(net);
      nets.sort((a, b) => a.n - b.n);
    }
    net.made = pack(s.goods, byNetwork[key]!.made);
    net.used = pack(s.goods, byNetwork[key]!.used);
  }
}

/** Goods went bad at the dawn after the last day kept: that day's loss. */
function spoiled(s: HistoryState, network: number, good: string, amount: number): void {
  const d = s.days[s.days.length - 1];
  if (!d) return;
  const g = indexOf(s.goods, good);
  for (const to of [d, d.nets?.find((x) => x.n === network)]) {
    if (!to) continue;
    const list = (to.spoiled ??= []);
    while (list.length <= g) list.push(0);
    list[g]! += amount;
  }
}

function addTo(
  to: Record<string, Record<string, number>>,
  network: number,
  good: string,
  amount: number,
): void {
  if (network < 0) return;
  const mine = (to[String(network)] ??= {});
  mine[good] = (mine[good] ?? 0) + amount;
}

export function historySnapshot(s: HistoryState, fromDay = 0): HistorySnapshot {
  return {
    days: s.days
      .filter((d) => d.day >= fromDay)
      .map((d) => ({
        day: d.day,
        settlers: d.n[0]!,
        arrived: d.n[1]!,
        left: d.n[2]!,
        porters: d.n[3]!,
        busy: d.n[4]!,
        waiting: d.n[5]!,
        piles: d.n[6]!,
        status: unpack(s.statuses, d.status),
        stock: unpack(s.goods, d.stock),
        made: unpack(s.goods, d.made),
        used: unpack(s.goods, d.used),
        spoiled: unpack(s.goods, d.spoiled ?? []),
        networks: Object.fromEntries(
          (d.nets ?? []).map((x) => [
            String(x.n),
            {
              stock: unpack(s.goods, x.stock),
              made: unpack(s.goods, x.made),
              used: unpack(s.goods, x.used),
              spoiled: unpack(s.goods, x.spoiled ?? []),
              tradeIn: unpack(s.goods, x.tin),
              tradeOut: unpack(s.goods, x.tout),
            },
          ]),
        ),
      })),
  };
}

export const historyModule = defineModule<HistoryState, HistoryConfig>({
  id: 'history',
  needs: ['time', 'network', 'people', 'ledger'],
  defaults: HISTORY_DEFAULTS,

  init(ctx) {
    if (!Number.isInteger(ctx.config.maxDays) || ctx.config.maxDays < 1)
      throw new Error('history.maxDays must be a whole number of at least 1');
    return { goods: [], statuses: [], days: [], arrived: 0, left: 0 };
  },

  on: {
    'time/dayStarted'(s, { day }, ctx) {
      if (day > 0) sample(s, day - 1, ctx);
    },
    'production/dayReport'(s, r) {
      report(s, r);
    },
    'network/spoiled'(s, { network, good, amount }) {
      spoiled(s, network, good, amount);
    },
    'workforce/ate'(s, { network, good, amount }) {
      addTo((s.ate ??= {}), network, good, amount);
    },
    'population/arrived'(s, { count }) {
      if (count > 0) s.arrived += count;
    },
    'population/left'(s, { count }) {
      if (count > 0) s.left += count;
    },
    'trade/arrived'(s, { fromSite, toSite, good, amount }, ctx) {
      if (amount <= 0) return;
      const net = ctx.service('network');
      addTo((s.tradeOut ??= {}), net.networkOf(fromSite), good, amount);
      addTo((s.tradeIn ??= {}), net.networkOf(toSite), good, amount);
    },
  },

  queries: {
    'daily-stats': {
      help: 'The settlement day by day, oldest first: settlers, porters, buildings by status, goods in stock, made and used',
      usage: '[from-day]',
      run(s, args): HistorySnapshot {
        maxArgs(args, 1);
        return historySnapshot(s, args.length > 0 ? intArg(args, 0, 'from-day') : 0);
      },
    },
  },

  // Statistics only: nothing in the game reads them, so they stay out of the hash
  // (old saves and replays keep their hashes).
  unhashed: true,
  hash() {},
});
