/**
 * A road surface. What a tile of it costs to walk is not here but in the
 * travel profiles (pathfinding modifiers on the 'road' layer), because porters
 * and carts may differ.
 */
export interface Surface {
  id: string;
  name: string;
  /** Goods for one tile. */
  cost: { good: string; amount: number }[];
  /** Ticks one builder at full speed needs for one tile. */
  ticksPerTile: number;
}

/** Every number is data (mods/base/mod.json `roads`). */
export interface RoadsConfig {
  /** In order; the 'road' layer holds the index + 1. Empty: nothing can be paved. */
  surfaces: Surface[];
  /** Milestone paving waits for ("rank-hamlet"). "": open from the start. */
  milestone: string;
  /**
   * A route can be paved once this share of its tiles, in percent, is worn to
   * path band `wornBand` or more: traffic has to prove the way first.
   * Tiles that are paved already count as worn.
   */
  wornPercent: number;
  wornBand: number;
  /** Terrains that are never paved (fords wait for bridges). */
  neverOn: string[];
  /** Most units of one good a road has on order at a time, so it never swamps the porters. */
  batch: number;
  /** Roads look at their network's stock and builders this often, in ticks. */
  planEvery: number;
  /** Share of a lifted tile's goods that comes back, in percent. */
  refundPercent: number;
}

export const ROADS_DEFAULTS: RoadsConfig = {
  surfaces: [],
  milestone: '',
  wornPercent: 60,
  wornBand: 2,
  neverOn: [],
  batch: 4,
  planEvery: 20,
  refundPercent: 50,
};

export function checkConfig(c: RoadsConfig): void {
  const posInt = (v: number) => Number.isInteger(v) && v >= 1;
  const percent = (v: number) => Number.isInteger(v) && v >= 0 && v <= 100;
  if (!posInt(c.batch) || !posInt(c.planEvery))
    throw new Error('roads: batch and planEvery must be 1 or more');
  if (!percent(c.wornPercent) || !percent(c.refundPercent))
    throw new Error('roads: wornPercent and refundPercent must be 0..100');
  if (!Number.isInteger(c.wornBand) || c.wornBand < 0) throw new Error('roads: wornBand must be 0 or more');
  if (c.surfaces.length > 255) throw new Error('roads: at most 255 surfaces');
  const ids = new Set<string>();
  for (const f of c.surfaces) {
    if (!/^[a-z][a-z0-9-]*$/.test(f.id) || ids.has(f.id))
      throw new Error(`roads: surface id "${f.id}" must be new lowercase words`);
    ids.add(f.id);
    if (!posInt(f.ticksPerTile)) throw new Error(`roads: surface "${f.id}": ticksPerTile must be 1 or more`);
    const goods = new Set<string>();
    for (const g of f.cost) {
      if (typeof g.good !== 'string' || g.good === '' || goods.has(g.good) || !posInt(g.amount))
        throw new Error(`roads: surface "${f.id}": each cost needs its own good and an amount of 1 or more`);
      goods.add(g.good);
    }
  }
}
