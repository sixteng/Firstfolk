/**
 * The tool's in-memory model of production data. It mirrors the file format
 * (see format.ts) closely; the file format is the contract with the game,
 * this is only what the tool works with.
 */

export interface Good {
  id: string;
  name: string;
  /** Free-form group for colouring and sorting, e.g. "food". */
  group: string;
  /**
   * Consumed outside production (eaten as rations, worn out as tools, used by
   * construction or the military). Such goods are not flagged as "nothing uses this".
   */
  endUse: boolean;
  /** Days until fresh stock spoils. 0 = never. */
  spoilDays: number;
}

export interface Building {
  id: string;
  name: string;
  maxWorkers: number;
  /** 0, 1 or 2 by default. Extraction buildings have none. */
  upgradeLevels: number;
  /** Extra max workers each upgrade level adds. */
  workersPerLevel: number;
  /** Limited by a resource area (woodcutter, quarry, mine) rather than inputs. */
  extraction: boolean;
  /** Workers eat rations here and work faster on better ones. */
  rations: boolean;
}

export interface Amount {
  good: string;
  amount: number;
}

/** One input slot: alternatives in order of preference. The building uses the best one it can get. */
export type InputSlot = Amount[];

export interface Recipe {
  id: string;
  building: string;
  /** Ticks one worker needs for one cycle. */
  workTicks: number;
  inputs: InputSlot[];
  outputs: Amount[];
  byproducts: Amount[];
  /** Map resource the recipe works, e.g. "forest" or "iron-seam". Empty when none. */
  resource: string;
  /** Season the recipe only runs in. Empty when all year. */
  season: string;
}

/** A food tier. A building eats the best tier it can get up to its cap. */
export interface RationTier {
  id: string;
  name: string;
  /** Higher is better. */
  rank: number;
  /** Extra work speed in percent, e.g. 20 for +20%. */
  speedBonus: number;
  /** What one meal holds: slots of alternatives, like recipe inputs. */
  meal: InputSlot[];
}

export interface ProductionData {
  goods: Good[];
  buildings: Building[];
  recipes: Recipe[];
  rationTiers: RationTier[];
}

export type EntityKind = 'good' | 'building' | 'recipe';

export function emptyData(): ProductionData {
  return { goods: [], buildings: [], recipes: [], rationTiers: [] };
}

/** Every good a recipe takes or makes, inputs first. */
export function recipeGoods(recipe: Recipe): { inputs: string[]; outputs: string[] } {
  const inputs = recipe.inputs.flatMap((slot) => slot.map((a) => a.good));
  const outputs = [...recipe.outputs, ...recipe.byproducts].map((a) => a.good);
  return { inputs: [...new Set(inputs)], outputs: [...new Set(outputs)] };
}
