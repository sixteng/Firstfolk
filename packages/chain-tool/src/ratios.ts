import { TICKS_PER_SECOND } from '@game/sim';
import type { Building, ProductionData, RationTier, Recipe } from './model';

/** Used when the data defines no ration tiers. Starting points from the production design. */
export const DEFAULT_TIERS: RationTier[] = [
  { id: 'simple', name: 'Simple', rank: 1, speedBonus: 0, meal: [] },
  { id: 'good', name: 'Good', rank: 2, speedBonus: 20, meal: [] },
  { id: 'fine', name: 'Fine', rank: 3, speedBonus: 35, meal: [] },
];

export interface RatioOptions {
  target: string;
  /** Wanted output of the target good, units per minute of game time. */
  perMinute: number;
  /** Extra work speed from rations, in percent, for buildings that eat them. */
  speedBonus: number;
  /** Upgrade level for every workshop, clamped to what each building allows. */
  upgradeLevel: number;
  /** Chosen recipe per good, when several make it. Unset = the default pick. */
  recipeFor: Record<string, string>;
  /** Chosen alternative per `${recipeId}:${slot}`. Unset = the most preferred (0). */
  alternative: Record<string, number>;
}

export interface RatioNode {
  good: string;
  perMinute: number;
  recipe?: Recipe;
  /** Buildings needed, fractional. */
  buildings: number;
  /** Output one building gives of this good, per minute. */
  perBuilding: number;
  workers: number;
  children: RatioNode[];
  problem?: 'no-producer' | 'loop';
}

export interface RecipeTotal {
  recipe: Recipe;
  buildings: number;
  workers: number;
}

export interface RatioResult {
  root: RatioNode;
  totals: RecipeTotal[];
  /** Byproducts made along the way, per minute. */
  byproducts: Map<string, number>;
}

const TICKS_PER_MINUTE = TICKS_PER_SECOND * 60;

export function workersFor(building: Building | undefined, upgradeLevel: number): number {
  if (!building) return 1;
  const level = Math.min(Math.max(upgradeLevel, 0), building.upgradeLevels);
  return building.maxWorkers + level * building.workersPerLevel;
}

/** Recipes that make a good, as a main output first, then as a byproduct. */
export function producersOf(data: ProductionData, good: string): Recipe[] {
  const main = data.recipes.filter((r) => r.outputs.some((a) => a.good === good));
  const side = data.recipes.filter((r) => !main.includes(r) && r.byproducts.some((a) => a.good === good));
  return [...main, ...side];
}

/**
 * How many buildings of each kind a target rate needs, walking the chain
 * upstream with the chosen recipes and input alternatives.
 */
export function calculateRatios(data: ProductionData, options: RatioOptions): RatioResult {
  const buildings = new Map(data.buildings.map((b) => [b.id, b]));
  const totals = new Map<string, RecipeTotal>();
  const byproducts = new Map<string, number>();

  const expand = (good: string, perMinute: number, path: string[]): RatioNode => {
    const node: RatioNode = { good, perMinute, buildings: 0, perBuilding: 0, workers: 0, children: [] };
    if (path.includes(good)) {
      node.problem = 'loop';
      return node;
    }
    const candidates = producersOf(data, good);
    const chosen = candidates.find((r) => r.id === options.recipeFor[good]) ?? candidates[0];
    if (!chosen) {
      node.problem = 'no-producer';
      return node;
    }
    node.recipe = chosen;
    const made = [...chosen.outputs, ...chosen.byproducts].find((a) => a.good === good)!.amount;
    const building = buildings.get(chosen.building);
    const workers = workersFor(building, options.upgradeLevel);
    const speed = building?.rations ? (100 + options.speedBonus) / 100 : 1;
    const cyclesPerBuilding =
      chosen.workTicks > 0 ? (workers * speed * TICKS_PER_MINUTE) / chosen.workTicks : 0;
    const cycles = perMinute / made;
    node.perBuilding = cyclesPerBuilding * made;
    node.buildings = cyclesPerBuilding > 0 ? cycles / cyclesPerBuilding : Infinity;
    node.workers = node.buildings * workers;

    const total = totals.get(chosen.id) ?? { recipe: chosen, buildings: 0, workers: 0 };
    total.buildings += node.buildings;
    total.workers += node.workers;
    totals.set(chosen.id, total);

    for (const a of [...chosen.outputs, ...chosen.byproducts]) {
      if (a.good !== good) byproducts.set(a.good, (byproducts.get(a.good) ?? 0) + cycles * a.amount);
    }
    chosen.inputs.forEach((slot, i) => {
      const pick = slot[options.alternative[`${chosen.id}:${i}`] ?? 0] ?? slot[0];
      if (pick) node.children.push(expand(pick.good, cycles * pick.amount, [...path, good]));
    });
    return node;
  };

  const root = expand(options.target, options.perMinute, []);
  return {
    root,
    totals: [...totals.values()].sort((a, b) => (a.recipe.id < b.recipe.id ? -1 : 1)),
    byproducts,
  };
}
