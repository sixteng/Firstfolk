import type { PathfindingService } from '@game/pathfinding';
// Type-only: these interfaces are declared by production, their first consumer.
import type { NetworkService, WorkforceService } from '@game/production';
import type { ModuleContext } from '@game/sim';
import { hexDistance, offsetToAxial } from '@game/world';
import type { Abroad } from './abroad';
import type { TradeConfig } from './config';
import type { Party } from './founding';
import './interfaces';

/** Caravan states. */
export const enum Caravan {
  Gone = -1,
  /** At its trade house, waiting for a load. */
  Idle = 0,
  /** Carrying a load to another trade house, or a payment to other people. */
  Out = 1,
  /** Walking home, empty unless it traded with other people. */
  Back = 2,
}

/**
 * All trade state, as parallel arrays indexed by id. Nested arrays are per
 * good, by index into `goods`.
 *
 * How goods move: an importer's stock line falls short of its import target
 * (Keep, or Make up to for a hub), so it orders goods from a trade house in a network
 * with stock above its Keep. That supplier asks its own network
 * for the goods (porters bring them to its doorstep), then one of its caravans
 * walks them to the importer's trade house and leaves them on the doorstep,
 * where the importer's porters take them into its network.
 */
export interface TradeState {
  width: number;
  goods: string[];

  /** Trade houses being built: their site and tile; -1 once finished or removed. */
  bSite: number[];
  bCol: number[];
  bRow: number[];

  // Trade houses. hAlive 0 = removed.
  hCol: number[];
  hRow: number[];
  /** The house's site in the logistics network. */
  hSite: number[];
  hAlive: number[];
  /** Higher priority importers are served first. */
  hPriority: number[];
  /** Caravans the player wants. */
  hWanted: number[];
  /** Drivers the workforce gave: one per caravan. */
  hDrivers: number[];
  /** Units left on the doorstep for the network (imports, returns) that porters haven't picked up yet. */
  hPile: number[][];

  /** Trade links between houses, a < b. */
  lA: number[];
  lB: number[];

  // Orders the supplier is gathering, oldest first, at most a caravan's load each.
  // Removed once a caravan has loaded all of it.
  oFrom: number[];
  /** The importer's house; below -1 it is a load for other people (see abroad.ts). */
  oTo: number[];
  oGood: number[];
  oAmount: number[];
  /** Units porters have delivered to the supplier's doorstep for this order. */
  oGathered: number[];
  /** 1 = the importer is gone: what arrives goes back to the supplier's network. */
  oCancelled: number[];
  /**
   * Tick the first unit now on the doorstep for the order lay ready, -1 = none does.
   * Absent until a unit first is (and in older saves).
   */
  oReady?: number[];

  // Caravans.
  cHouse: number[];
  cState: number[];
  /** Tile index (row * width + col). */
  cTile: number[];
  cPath: Int32Array[];
  cStep: number[];
  cProgress: number[];
  /** Good carried, -1 = none. */
  cGood: number[];
  cAmount: number[];
  /** House an Out caravan is heading to, -1 = to other people (see abroad.ts). */
  cTarget: number[];

  /**
   * Trading posts founding parties set up: the trade house in each and the site
   * of its depot, which it stands and falls with. Absent until the first.
   */
  posts?: { house: number; site: number }[];
  /** Founding parties, in the order sent (see founding.ts). Absent until the first. */
  parties?: Party[];
  /** Trade with other people (see abroad.ts). Absent until the first deal. */
  abroad?: Abroad;

  // Derived, not hashed.
  goodIndex: Map<string, number>;
  /** Tiles caravans stepped on this tick, for wear. */
  steps: number[];
}

export type Ctx = ModuleContext<TradeConfig>;

export const val = (a: number[][], i: number, g: number): number => a[i]?.[g] ?? 0;
export function add(a: number[][], i: number, g: number, d: number): void {
  const row = a[i]!;
  while (row.length <= g) row.push(0);
  row[g]! += d;
}

export function goodId(s: TradeState, good: string): number {
  let g = s.goodIndex.get(good);
  if (g === undefined) {
    g = s.goods.length;
    s.goods.push(good);
    s.goodIndex.set(good, g);
  }
  return g;
}

export const net = (ctx: Ctx): NetworkService => ctx.service('network');
export const workforce = (ctx: Ctx): WorkforceService => ctx.service('workforce');
export const pf = (ctx: Ctx): PathfindingService => ctx.service('pathfinding');
export const profileOf = (ctx: Ctx) => pf(ctx).profile(ctx.config.caravan.profile);
export const tileCol = (s: TradeState, t: number) => t % s.width;
export const tileRow = (s: TradeState, t: number) => (t - (t % s.width)) / s.width;
export const houseTile = (s: TradeState, h: number) => s.hRow[h]! * s.width + s.hCol[h]!;
export const dist = (s: TradeState, a: number, b: number) =>
  hexDistance(offsetToAxial(s.hCol[a]!, s.hRow[a]!), offsetToAxial(s.hCol[b]!, s.hRow[b]!));

export function liveHouses(s: TradeState): number[] {
  const out: number[] = [];
  for (let h = 0; h < s.hAlive.length; h++) if (s.hAlive[h]) out.push(h);
  return out;
}

export const networkOf = (s: TradeState, ctx: Ctx, h: number) =>
  s.hAlive[h] ? net(ctx).networkOf(s.hSite[h]!) : -1;

export function linked(s: TradeState, a: number, b: number): boolean {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  for (let i = 0; i < s.lA.length; i++) if (s.lA[i] === lo && s.lB[i] === hi) return true;
  return false;
}
export const hasLinks = (s: TradeState, h: number) => s.lA.includes(h) || s.lB.includes(h);

/** Two trade houses may trade if they are linked, or if neither has any links yet. */
export const allowed = (s: TradeState, a: number, b: number) =>
  linked(s, a, b) || (!hasLinks(s, a) && !hasLinks(s, b));

/** Route for a caravan between two tiles, or null if there is no way. */
export function route(s: TradeState, ctx: Ctx, from: number, to: number): Int32Array | null {
  return pf(ctx).route(profileOf(ctx), tileCol(s, from), tileRow(s, from), tileCol(s, to), tileRow(s, to));
}

/** Leave units on a house's doorstep for its network's porters. */
export function unload(s: TradeState, ctx: Ctx, h: number, g: number, amount: number): void {
  if (amount <= 0 || !s.hAlive[h]) return;
  net(ctx).offer(s.hSite[h]!, s.goods[g]!, amount);
  add(s.hPile, h, g, amount);
}

/** A walk along a path: the tile it is on (row * width + col), the steps taken and the progress to the next. */
export interface Walk {
  tile: number;
  path: Int32Array;
  step: number;
  progress: number;
}

/** One tick's walking at caravan speed. True once the end of the path is reached. */
export function advance(s: TradeState, ctx: Ctx, w: Walk): boolean {
  const pathfinding = pf(ctx);
  const profile = profileOf(ctx);
  w.progress += ctx.config.caravan.speed;
  while (w.step < w.path.length) {
    const next = w.path[w.step]!;
    let cost = pathfinding.stepCost(
      profile,
      tileCol(s, w.tile),
      tileRow(s, w.tile),
      tileCol(s, next),
      tileRow(s, next),
    );
    if (cost === 0) cost = 1000;
    if (w.progress < cost) return false;
    w.progress -= cost;
    w.tile = next;
    w.step++;
    s.steps.push(next);
  }
  w.progress = 0;
  return true;
}

/** Does the rest of a walk cross any of these tiles? Its last tile, a door it may go to, doesn't count. */
export function crosses(w: Walk, blocked: ReadonlySet<number>): boolean {
  if (blocked.has(w.tile)) return w.path.length > 0;
  for (let k = w.step; k < w.path.length - 1; k++) if (blocked.has(w.path[k]!)) return true;
  return false;
}
