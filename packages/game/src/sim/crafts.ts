import type { ProductionData } from '@game/production';
import type { Craft } from '@game/rivals';

/** What each workplace makes, for the neighbours: they work by the player's own recipes and costs. */
export function craftsOf(data: ProductionData): Craft[] {
  return data.buildings.map((b) => ({
    building: b.id,
    workers: b.maxWorkers,
    cost: b.cost.map((c) => ({ good: c.good, amount: c.amount })),
    buildTicks: b.buildTicks,
    needsTools: !b.noTools,
    recipes: data.recipes
      .filter((r) => r.building === b.id)
      .map((r) => ({
        workTicks: r.workTicks,
        inputs: r.inputs.map((slot) => slot.map((a) => ({ good: a.good, amount: a.amount }))),
        outputs: [...r.outputs, ...r.byproducts].map((o) => ({ good: o.good, amount: o.amount })),
        resource: r.resource,
        season: r.season,
      })),
  }));
}
