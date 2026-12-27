/**
 * Rising needs: what better homes ask for, and how far plain homes take a town.
 * Only sums here; population.ts does the ordering, falling and leaving.
 */

/** A good some homes use up all the time. */
export interface HomeGood {
  good: string;
  /** What `amount` counts for: each home, or each settler living in it. */
  per: 'home' | 'resident';
  /** Units used up every `days` days, per house level (index = level); 0 or missing = none. */
  amount: number[];
  days: number;
}

/** The `limits` from a milestone on. */
export interface LimitsAfter {
  milestone: string;
  limits: number[];
}

/** Every rule can be switched off by itself: an empty list, or `falls: false`. */
export interface HomeNeedsConfig {
  /**
   * How many settlers homes of this level and below can hold together, however
   * many beds there are, over all the player's networks (index = level); 0 or
   * missing = no limit. The HQ, trading posts and porters' bunks are level 0.
   */
  limits: number[];
  /**
   * Limits that change once the player reaches a milestone ('unlocks/milestone',
   * e.g. an era's "rank-<id>"), per house level; 0 or missing = as before. A
   * level without a limit gets none. Of several reached, the last listed wins.
   */
  limitsAfter: LimitsAfter[];
  /** Share of its network's settlers who must be clothed, per house level; 0 or missing = any. */
  clothedPercent: number[];
  goods: HomeGood[];
  /** Units of each good a home keeps besides the one in use, against slow deliveries. */
  ahead: number;
  /** A home that goes without falls a level, and people without a bed leave. */
  falls: boolean;
  /** Days a home puts up with going without. */
  graceDays: number;
  /** After that one home of the player's falls every this many days, the one that went without longest first. */
  fallEveryDays: number;
  /** What upgrading a fallen home to a level it had costs, in percent of the upgrade (rounded up per good). */
  restorePercent: number;
}

export const NO_HOME_NEEDS: HomeNeedsConfig = {
  limits: [],
  limitsAfter: [],
  clothedPercent: [],
  goods: [],
  ahead: 2,
  falls: true,
  graceDays: 4,
  fallEveryDays: 2,
  restorePercent: 100,
};

/** Goods and days without, per house. Every field is game state. */
export interface HomeNeedsState {
  /** Units in each house, and asked for but not yet delivered: [index in `goods`][house id]. */
  stock: number[][];
  out: number[][];
  /** What is left of the units in use: days times homes or residents. */
  credit: number[][];
  /** What the home went without today: bit 0 clothing, bit k + 1 `goods[k]`. */
  lacks: number[];
  /** Days in a row it went without something. */
  days: number[];
  /** The highest level it fell from, 0 if it never fell. */
  best: number[];
  /** Days until the next home may fall. */
  wait: number;
}

export const needsOn = (cfg: HomeNeedsConfig): boolean =>
  cfg.limits.length > 0 || cfg.clothedPercent.length > 0 || cfg.goods.length > 0;

export function checkHomeNeeds(cfg: HomeNeedsConfig): void {
  const whole = (v: unknown, least: number) => Number.isInteger(v) && (v as number) >= least;
  for (const list of [
    cfg.limits,
    ...cfg.limitsAfter.map((a) => a.limits),
    cfg.clothedPercent,
    ...cfg.goods.map((g) => g.amount),
  ])
    if (!list.every((v) => whole(v, 0))) throw new Error('homeNeeds lists take whole numbers, 0 or more');
  for (const a of cfg.limitsAfter)
    if (typeof a.milestone !== 'string' || a.milestone === '')
      throw new Error('homeNeeds.limitsAfter: each entry needs a milestone');
  for (const g of cfg.goods)
    if (!whole(g.days, 1)) throw new Error(`homeNeeds: ${g.good} needs days of at least 1`);
  if (!whole(cfg.ahead, 1)) throw new Error('homeNeeds.ahead must be at least 1');
  if (!whole(cfg.graceDays, 0)) throw new Error('homeNeeds.graceDays must be 0 or more');
  if (!whole(cfg.fallEveryDays, 1)) throw new Error('homeNeeds.fallEveryDays must be at least 1');
  if (!whole(cfg.restorePercent, 0)) throw new Error('homeNeeds.restorePercent must be 0 or more');
}

/** What a house of `level` with `residents` uses of a good per day; a unit covers `good.days` of these. */
export const useOf = (g: HomeGood, level: number, residents: number): number =>
  (g.amount[level] ?? 0) * (g.per === 'resident' ? residents : 1);

/** The limits that hold with these milestones reached. */
export function limitsNow(cfg: HomeNeedsConfig, reached: readonly string[]): number[] {
  const out = [...cfg.limits];
  for (const { milestone, limits } of cfg.limitsAfter)
    if (reached.includes(milestone))
      limits.forEach((limit, level) => {
        if (limit > 0 && (out[level] ?? 0) > 0) out[level] = limit;
      });
  return out;
}

export interface TownBeds {
  /** All beds, and those the limits let people live in. */
  beds: number;
  usable: number;
  /** The highest level whose limit leaves beds empty, or -1. */
  limitedBy: number;
}

/** How many of the player's beds count, given the beds at each level. */
export function townBeds(byLevel: number[], limits: number[]): TownBeds {
  const out: TownBeds = { beds: 0, usable: 0, limitedBy: -1 };
  byLevel.forEach((beds, level) => {
    out.beds += beds;
    out.usable += beds;
    const limit = limits[level] ?? 0;
    if (limit > 0 && out.usable > limit) {
      out.usable = limit;
      out.limitedBy = level;
    }
  });
  return out;
}

/** Homes that go without, the next to fall first: longest without, then the newest. */
export function fallOrder(r: HomeNeedsState): number[] {
  const out: number[] = [];
  r.days.forEach((d, h) => d > 0 && out.push(h));
  return out.sort((a, b) => r.days[b]! - r.days[a]! || b - a);
}

/** Days until each home that goes without falls, if nothing changes. */
export function fallForecast(r: HomeNeedsState, cfg: HomeNeedsConfig): Map<number, number> {
  const out = new Map<number, number>();
  if (!cfg.falls) return out;
  let next = Math.max(1, r.wait);
  for (const h of fallOrder(r)) {
    const day = Math.max(next, cfg.graceDays + 1 - r.days[h]!);
    out.set(h, day);
    next = day + cfg.fallEveryDays;
  }
  return out;
}
