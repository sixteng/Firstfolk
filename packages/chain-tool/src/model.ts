/**
 * The production data types come from @game/production, which owns the file
 * format (packages/production/DATA_FORMAT.md). This file only adds what the
 * tool needs on top.
 */
import type { Recipe } from '@game/production';

export type { Amount, Building, Good, InputSlot, ProductionData, RationTier, Recipe } from '@game/production';
export { emptyData } from '@game/production';

/** The things the tool can select and edit on their own. */
export type EntityKind = 'good' | 'building' | 'recipe';

/** Every good a recipe takes or makes, inputs first. */
export function recipeGoods(recipe: Recipe): { inputs: string[]; outputs: string[] } {
  const inputs = recipe.inputs.flatMap((slot) => slot.map((a) => a.good));
  const outputs = [...recipe.outputs, ...recipe.byproducts].map((a) => a.good);
  return { inputs: [...new Set(inputs)], outputs: [...new Set(outputs)] };
}
