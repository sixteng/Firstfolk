import type { Offset } from '@game/world';
import type { RivalsConfig } from './config';
import { apart, depositsNear, eachWithin } from './council';
import { HOME, type Ctx } from './town';

/** A look round for a place to live, spread over ticks: the grid square to look at next, and the best so far. */
export interface Search {
  next: number;
  found: { col: number; row: number; score: number }[];
}

/** Places kept to choose from, and how far apart two of them are at least. */
const KEEP = 12;
const SEPARATE = 20;

const isOpen = (ctx: Ctx, terrains: ReadonlySet<number>) => {
  const terrain = ctx.service('world').layers.denseLayer('terrain');
  return (t: Offset) => terrains.has(terrain.get(t.col, t.row));
};

/** What a place is worth to them, or null if nobody could live there. Shows why, for the console. */
export function worthOf(
  config: RivalsConfig,
  ctx: Ctx,
  at: Offset,
): { score: number; far: number; deposits: { kind: string; amount: number }[] } | null {
  const world = ctx.service('world');
  const land = ctx.service('land');
  if (!world.layers.inBounds(at.col, at.row)) return null;
  const claims = land.claims();
  // Ground between their first land and the nearest the player holds.
  const far = Math.min(...claims.map((c) => apart(c, at) - c.radius)) - config.homeRadius;
  if (claims.length === 0 || far < config.gap) return null;
  if (world.othersCanBuild(at.col, at.row, 'hq', HOME) !== null || world.facingFor(at.col, at.row) < 0)
    return null;

  const level = isOpen(ctx, new Set(['grass', 'forest', 'tundra', 'sand'].map((n) => world.terrainId(n))));
  let looked = 0;
  let open = 0;
  let fields = 0;
  let trees = 0;
  let water = 0;
  let taken = false;
  const wet = world.layers.denseLayer('water-body');
  const grown = world.layers.denseLayer('trees');
  const fertile = world.layers.denseLayer('fertility');
  eachWithin(ctx, at, config.homeRadius, 3, (t) => {
    looked++;
    if (land.ownerAt(t.col, t.row) !== 0) taken = true;
    if (wet.get(t.col, t.row) > 0) water++;
    if (!level(t)) return;
    if (world.othersCanBuild(t.col, t.row, 'house') === null) open++;
    if (grown.get(t.col, t.row) > 0) trees++;
    else if (fertile.get(t.col, t.row) >= 60) fields++;
  });
  const share = (n: number) => Math.floor((n * 100) / Math.max(1, looked));
  if (taken || share(open) < config.minRoom || share(trees) < config.minTrees) return null;
  if (share(fields) < config.minFields && share(water) < config.minWater) return null;

  const deposits = config.worth.map((w) => ({ kind: w.deposit, amount: 0 }));
  for (const d of depositsNear(ctx, at, config.depositReach)) {
    if (land.ownerAt(d.col, d.row) !== 0) continue;
    const sum = deposits.find((x) => x.kind === d.kind);
    if (sum) sum.amount += d.amount;
  }
  if (config.must.some((m) => (deposits.find((x) => x.kind === m.deposit)?.amount ?? 0) < m.amount))
    return null;
  let score = share(open) + share(fields) + share(trees) - (far - config.gap) * config.farCost;
  config.worth.forEach((w, i) => {
    score += Math.floor((Math.min(w.cap, deposits[i]!.amount) * w.percent) / 100);
  });
  return { score, far, deposits };
}

/** One tick of looking. True once they have seen everything. */
export function look(config: RivalsConfig, s: Search, ctx: Ctx): boolean {
  const hq = ctx.service('land').claims()[0];
  if (!hq) return true;
  const across = Math.floor((2 * config.searchRadius) / config.searchStep) + 1;
  for (let k = 0; k < config.searchPerTick && s.next < across * across; k++, s.next++) {
    const at = {
      col: hq.col - config.searchRadius + (s.next % across) * config.searchStep,
      row: hq.row - config.searchRadius + Math.floor(s.next / across) * config.searchStep,
    };
    if (apart(hq, at) > config.searchRadius) continue;
    const worth = worthOf(config, ctx, at);
    if (!worth) continue;
    const near = s.found.filter((f) => apart(f, at) < SEPARATE);
    if (near.some((f) => f.score >= worth.score)) continue;
    s.found = [...s.found.filter((f) => !near.includes(f)), { ...at, score: worth.score }]
      .sort((a, b) => b.score - a.score || a.row - b.row || a.col - b.col)
      .slice(0, KEEP);
  }
  return s.next >= across * across;
}

/**
 * They make up their minds: one of the best places with a way to the player's
 * headquarters. Only among places about as good does chance decide. Tries one
 * place a call, as a way that isn't there takes long to look for, and takes it
 * off the list. Null if it won't do: ask again while the list holds any.
 */
export function choose(config: RivalsConfig, s: Search, ctx: Ctx): Offset | null {
  const hq = ctx.service('land').claims()[0];
  if (!hq) s.found = [];
  if (!hq || s.found.length === 0) return null;
  const best = s.found[0]!.score;
  const as = s.found.filter((f) => f.score * 100 >= best * config.tiePercent || f === s.found[0]);
  const pick = as[ctx.rng.nextInt(as.length)]!;
  s.found = s.found.filter((f) => f !== pick);
  const door = ctx.service('world').doorOf(hq.col, hq.row) ?? hq;
  const pf = ctx.service('pathfinding');
  const way = pf.route(pf.profile(config.profile), pick.col, pick.row, door.col, door.row);
  return way && way.length <= config.maxWalk ? { col: pick.col, row: pick.row } : null;
}
