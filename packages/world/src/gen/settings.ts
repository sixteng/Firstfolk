/** Generation settings: part of the map code. Same seed + same settings = same map. */
export interface GenerationSettings {
  /** Tiles per coarse plan cell along each axis. Power of two, at most 64. */
  planCellTiles: number;
  /** Share of the map under the sea, in percent. */
  waterPercent: number;
  /** Share of the land that is mountain range, in percent. */
  mountainPercent: number;
  /** How much more mountain there is at the north edge than at the south edge, in percent. */
  northMountainBias: number;
  /** Strength of the north–south temperature gradient, in percent (100 = normal). */
  climateStrength: number;
  /** Drained rain needed to form a river, in plan-cell units (each cell gives 1–4). */
  riverThreshold: number;
  /** A basin at least this deep (height units) becomes a lake. */
  lakeMinDepth: number;
  /** Mineral scarcity in percent: 100 is normal, 200 halves the number of deposits. */
  mineralScarcity: number;
  /**
   * How much every deposit holds, in percent of the amounts `deposits` lists
   * (default 100). Only the amounts change: the deposits lie on the same tiles.
   */
  depositPercent?: number;
  /**
   * How much the stone outcrop beside every start holds, in percent of a full
   * one (default 100), on top of `depositPercent`. Less makes a town look for
   * its next stone sooner, without thinning the deposits it finds.
   */
  startStonePercent?: number;
  /** Start positions to place. */
  starts: number;
  /**
   * Every start has iron within this many tiles that shows on the surface: a
   * hint on a deposit the land has there, or a small rocky knoll with one of
   * its own. At least 24; 0 = leave it to chance.
   */
  startIronDistance?: number;
  /**
   * How much the land limits building, in percent (100 = normal; the New Game
   * screen offers 50 gentle, 100 normal, 160 rugged): how much of the land
   * stands on plateaus behind cliffs, how few ramps lead up, how much of each
   * mountain range is impassable peak, and how often rivers run in gorges.
   */
  ruggedness: number;
}

/** One kind of hidden mineral deposit. */
export interface DepositConfig {
  name: string;
  /** Terrain names a deposit tile may sit on. */
  terrains: string[];
  /** Relative odds among the deposit kinds that fit a spot. */
  weight: number;
  /** Extra odds at the north edge, in percent (scaled down to 0 at the south edge). */
  northBias: number;
  /** Only within a few tiles of water (clay by rivers and lakes). */
  nearWater: boolean;
  /** Amount per tile at the centre of a deposit; it falls off towards the rim. */
  minAmount: number;
  maxAmount: number;
  /** Deposit radius in tiles. */
  minRadius: number;
  maxRadius: number;
  /** Shows above ground (stone outcrops), so the renderer may draw it. Ores stay hidden. */
  visible?: boolean;
  /**
   * Lies underground: players learn of it only by prospecting (coal, iron ore,
   * salt). Whether that is so in a game is the Knowledge module's setting.
   */
  hidden?: boolean;
}

export interface TreeConfig {
  /** Growth stages; the last one is a mature, fellable tree. */
  stages: number;
  /** Ticks from one stage to the next. */
  ticksPerStage: number;
  /** Chance in percent that a felled tree's tile reseeds by itself. */
  reseedPercent: number;
  /** Ticks a felled tree's stump stays before it rots away. Default 9000; 0 = no stumps. */
  stumpTicks?: number;
}

export interface FishConfig {
  /** Fish stock per water tile, before the per-body cap. */
  stockPerTile: number;
  /** Most fish one water body can hold, so the ocean isn't infinite. */
  maxStockPerBody: number;
  /** Part of the missing stock that comes back each day, in percent. */
  recoverPercentPerDay: number;
}

/** Terrain names the generator writes. The mod's `terrains` list must contain them all. */
export const GENERATED_TERRAINS = [
  'deep-water',
  'shallow-water',
  'sand',
  'grass',
  'forest',
  'swamp',
  'tundra',
  'mountain',
] as const;
export type GeneratedTerrain = (typeof GENERATED_TERRAINS)[number];
