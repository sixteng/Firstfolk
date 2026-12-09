/**
 * Changes to production data. Each one mutates the data it is given, keeping
 * every reference in that data consistent (renames follow through to recipes).
 */
import type { Amount, Building, Good, ProductionData, Recipe } from './model';

export function uniqueId(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base}-${i}`)) return `${base}-${i}`;
}

export function isValidId(id: string): boolean {
  return /^[a-z0-9][a-z0-9-]*$/.test(id);
}

export function newGood(data: ProductionData): Good {
  const good: Good = {
    id: uniqueId(
      'new-good',
      data.goods.map((g) => g.id),
    ),
    name: 'New good',
    group: '',
    endUse: false,
    spoilDays: 0,
  };
  data.goods.push(good);
  return good;
}

export function newBuilding(data: ProductionData): Building {
  const building: Building = {
    id: uniqueId(
      'new-building',
      data.buildings.map((b) => b.id),
    ),
    name: 'New building',
    maxWorkers: 1,
    upgradeLevels: 0,
    workersPerLevel: 1,
    extraction: false,
    cost: [],
    buildTicks: 0,
    rations: true,
    noTools: false,
    unlock: 'inputs',
  };
  data.buildings.push(building);
  return building;
}

export function newRecipe(data: ProductionData, building = ''): Recipe {
  const recipe: Recipe = {
    id: uniqueId(
      building || 'new-recipe',
      data.recipes.map((r) => r.id),
    ),
    building,
    workTicks: 300,
    inputs: [],
    outputs: [],
    byproducts: [],
    resource: '',
    season: '',
  };
  data.recipes.push(recipe);
  return recipe;
}

function eachAmount(data: ProductionData, fn: (a: Amount) => void): void {
  for (const r of data.recipes) {
    for (const slot of r.inputs) slot.forEach(fn);
    r.outputs.forEach(fn);
    r.byproducts.forEach(fn);
  }
  for (const b of data.buildings) b.cost.forEach(fn);
}

export function renameGood(data: ProductionData, from: string, to: string): void {
  for (const g of data.goods) if (g.id === from) g.id = to;
  eachAmount(data, (a) => {
    if (a.good === from) a.good = to;
  });
}

export function renameBuilding(data: ProductionData, from: string, to: string): void {
  for (const b of data.buildings) if (b.id === from) b.id = to;
  for (const r of data.recipes) if (r.building === from) r.building = to;
}

export function renameRecipe(data: ProductionData, from: string, to: string): void {
  for (const r of data.recipes) if (r.id === from) r.id = to;
}

/** Remove a good and every mention of it. Input slots left empty are removed too. */
export function deleteGood(data: ProductionData, id: string): void {
  data.goods = data.goods.filter((g) => g.id !== id);
  for (const r of data.recipes) {
    r.inputs = r.inputs.map((slot) => slot.filter((a) => a.good !== id)).filter((slot) => slot.length > 0);
    r.outputs = r.outputs.filter((a) => a.good !== id);
    r.byproducts = r.byproducts.filter((a) => a.good !== id);
  }
  for (const b of data.buildings) b.cost = b.cost.filter((a) => a.good !== id);
}

/** Remove a building and the recipes it runs. */
export function deleteBuilding(data: ProductionData, id: string): void {
  data.buildings = data.buildings.filter((b) => b.id !== id);
  data.recipes = data.recipes.filter((r) => r.building !== id);
}

export function deleteRecipe(data: ProductionData, id: string): void {
  data.recipes = data.recipes.filter((r) => r.id !== id);
}

/** Add a good as a new input slot of a recipe, unless the recipe already takes it. */
export function addInput(recipe: Recipe, good: string, amount = 1): boolean {
  if (recipe.inputs.some((slot) => slot.some((a) => a.good === good))) return false;
  recipe.inputs.push([{ good, amount }]);
  return true;
}

/** Add a good as an output of a recipe, unless the recipe already makes it. */
export function addOutput(recipe: Recipe, good: string, amount = 1): boolean {
  if ([...recipe.outputs, ...recipe.byproducts].some((a) => a.good === good)) return false;
  recipe.outputs.push({ good, amount });
  return true;
}

/** Move an item one place up (-1) or down (+1) in a list. */
export function move<T>(list: T[], index: number, by: -1 | 1): void {
  const to = index + by;
  if (to < 0 || to >= list.length) return;
  [list[index], list[to]] = [list[to]!, list[index]!];
}
