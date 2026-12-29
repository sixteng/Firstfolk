import type { Offset } from '@game/world';
import type { Ctx } from './town';

/** People of theirs on their way somewhere, all on one tile (row * map width + col). */
export interface Walk {
  tile: number;
  path: Int32Array;
  /** Steps taken of the path, and progress to the next. */
  step: number;
  progress: number;
}

export const tileOf = (width: number, at: Offset): number => at.row * width + at.col;
export const placeOf = (width: number, tile: number): Offset => ({
  col: tile % width,
  row: Math.floor(tile / width),
});

/** Where to stand to get at a building: its door, or its tile if it has none. */
export const doorOf = (ctx: Ctx, at: Offset): Offset => ctx.service('world').doorOf(at.col, at.row) ?? at;

export function wayTo(ctx: Ctx, width: number, tile: number, to: Offset): Int32Array | null {
  const pf = ctx.service('pathfinding');
  const from = placeOf(width, tile);
  return pf.route(pf.profile(ctx.config.profile), from.col, from.row, to.col, to.row);
}

/** Send them along a way. */
export function follow(w: Walk, path: Int32Array): void {
  w.path = path;
  w.step = 0;
  w.progress = 0;
}

export const there = (w: Walk): boolean => w.step >= w.path.length;

/** One tick's walking. True at the end of the way. */
export function advance(ctx: Ctx, width: number, w: Walk): boolean {
  if (there(w)) return true;
  const pf = ctx.service('pathfinding');
  const profile = pf.profile(ctx.config.profile);
  const costTo = (next: number) => {
    const [a, b] = [placeOf(width, w.tile), placeOf(width, next)];
    return pf.stepCost(profile, a.col, a.row, b.col, b.row);
  };
  w.progress += ctx.config.walkSpeed;
  while (!there(w)) {
    let next = w.path[w.step]!;
    let cost = costTo(next);
    if (cost === 0) {
      // Something was built in their way: round it, or over it if there is no way round.
      const way = wayTo(ctx, width, w.tile, placeOf(width, w.path[w.path.length - 1]!));
      if (way && way.length > 0) {
        w.path = way;
        w.step = 0;
        next = way[0]!;
        cost = costTo(next);
      }
      if (cost === 0) cost = 1000;
    }
    if (w.progress < cost) return false;
    w.progress -= cost;
    w.tile = next;
    w.step++;
  }
  w.progress = 0;
  return true;
}

/** Ticks a way takes from a tile. */
export function ticksOf(ctx: Ctx, width: number, tile: number, path: Int32Array): number {
  const pf = ctx.service('pathfinding');
  const profile = pf.profile(ctx.config.profile);
  let cost = 0;
  let last = placeOf(width, tile);
  for (const k of path) {
    const next = placeOf(width, k);
    cost += pf.stepCost(profile, last.col, last.row, next.col, next.row) || 1000;
    last = next;
  }
  return Math.ceil(cost / ctx.config.walkSpeed);
}
