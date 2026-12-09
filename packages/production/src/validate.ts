import type { Amount, EntityKind, InputSlot, ProductionData } from './data';

export interface Issue {
  level: 'error' | 'warning';
  kind: EntityKind;
  id: string;
  message: string;
}

export interface ValidationResult {
  issues: Issue[];
  /**
   * Chain steps per good: the fewest buildings in a row needed to make it
   * from nothing. Extraction outputs are 1. Goods that cannot be made at all
   * (nothing makes them, or only a loop with no way in) are left out.
   */
  steps: Map<string, number>;
}

export interface ValidateOptions {
  /** Longest chain allowed, in steps. 0 = no limit. */
  maxChainSteps: number;
}

/**
 * Checks production data for broken links and design rules. Errors make the
 * game refuse the data; warnings are for the design tool.
 */
export function validateProduction(data: ProductionData, options: ValidateOptions): ValidationResult {
  const issues: Issue[] = [];
  const error = (kind: EntityKind, id: string, message: string) =>
    issues.push({ level: 'error', kind, id, message });
  const warning = (kind: EntityKind, id: string, message: string) =>
    issues.push({ level: 'warning', kind, id, message });

  const goods = new Set(data.goods.map((g) => g.id));
  const buildings = new Set(data.buildings.map((b) => b.id));
  const produced = new Set<string>();
  const used = new Set<string>();

  const checkDuplicates = (kind: EntityKind, list: { id: string }[]) => {
    const seen = new Set<string>();
    for (const { id } of list) {
      if (seen.has(id)) error(kind, id, 'id is used twice');
      seen.add(id);
    }
  };
  checkDuplicates('good', data.goods);
  checkDuplicates('building', data.buildings);
  checkDuplicates('recipe', data.recipes);
  checkDuplicates('rationTier', data.rationTiers);

  const checkAmounts = (kind: EntityKind, id: string, what: string, list: Amount[]) => {
    for (const a of list) {
      if (!goods.has(a.good)) error(kind, id, `${what} uses unknown good "${a.good}"`);
      if (a.amount < 1) error(kind, id, `${what} needs an amount of at least 1 for "${a.good}"`);
    }
  };
  const checkSlots = (kind: EntityKind, id: string, what: string, slots: InputSlot[]) => {
    slots.forEach((slot, i) => {
      if (slot.length === 0) error(kind, id, `${what} slot ${i + 1} has no alternatives`);
      checkAmounts(kind, id, what, slot);
      for (const a of slot) used.add(a.good);
    });
  };

  for (const g of data.goods) {
    if (g.spoilDays < 0) error('good', g.id, 'spoilDays cannot be negative');
  }

  const recipesPerBuilding = new Map<string, number>();
  for (const r of data.recipes) {
    if (!buildings.has(r.building)) error('recipe', r.id, `unknown building "${r.building}"`);
    recipesPerBuilding.set(r.building, (recipesPerBuilding.get(r.building) ?? 0) + 1);
    if (r.workTicks < 1) error('recipe', r.id, 'workTicks must be at least 1');
    // Without outputs a recipe only works the map (a forester plants trees), so it needs a resource.
    if (r.outputs.length === 0 && !r.resource)
      error('recipe', r.id, 'makes nothing: it needs at least one output, or a resource to work');
    checkSlots('recipe', r.id, 'inputs', r.inputs);
    checkAmounts('recipe', r.id, 'outputs', r.outputs);
    checkAmounts('recipe', r.id, 'byproducts', r.byproducts);
    for (const a of [...r.outputs, ...r.byproducts]) produced.add(a.good);
  }

  for (const b of data.buildings) {
    if (b.maxWorkers < 1) error('building', b.id, 'maxWorkers must be at least 1');
    if (b.upgradeLevels < 0) error('building', b.id, 'upgradeLevels cannot be negative');
    if (b.workersPerLevel < 0) error('building', b.id, 'workersPerLevel cannot be negative');
    if (b.extraction && b.upgradeLevels > 0) {
      warning('building', b.id, 'extraction buildings are limited by their area and should not upgrade');
    }
    if (!recipesPerBuilding.has(b.id)) warning('building', b.id, 'no recipe uses this building');
    if (b.buildTicks < 0) error('building', b.id, 'buildTicks cannot be negative');
    checkAmounts('building', b.id, 'cost', b.cost);
    for (const a of b.cost) used.add(a.good);
  }

  const ranks = new Set<number>();
  for (const t of data.rationTiers) {
    if (ranks.has(t.rank)) error('rationTier', t.id, `another tier already has rank ${t.rank}`);
    ranks.add(t.rank);
    if (t.speedBonus < 0) error('rationTier', t.id, 'speedBonus cannot be negative');
    if (t.meal.length === 0) error('rationTier', t.id, 'a meal needs at least one slot');
    checkSlots('rationTier', t.id, 'meal', t.meal);
  }

  for (const g of data.goods) {
    if (!produced.has(g.id)) warning('good', g.id, 'nothing produces this good');
    if (!used.has(g.id) && !g.endUse) warning('good', g.id, 'nothing uses this good');
  }

  const steps = chainSteps(data);
  for (const g of data.goods) {
    const s = steps.get(g.id);
    if (s === undefined) {
      if (produced.has(g.id)) warning('good', g.id, 'only made in a loop with no way in');
    } else if (options.maxChainSteps > 0 && s > options.maxChainSteps) {
      error('good', g.id, `needs a chain of ${s} steps, more than the limit of ${options.maxChainSteps}`);
    }
  }

  return { issues, steps };
}

/**
 * Fewest steps to make each good, by fixed-point iteration so loops are safe.
 * A recipe's steps are 1 + the slowest of its slots, where each slot takes its
 * quickest alternative.
 */
export function chainSteps(data: ProductionData): Map<string, number> {
  const steps = new Map<string, number>();
  // Each round can only lower a value; it settles after at most one round per recipe.
  for (let round = 0; round <= data.recipes.length; round++) {
    let changed = false;
    for (const r of data.recipes) {
      let worst = 0;
      for (const slot of r.inputs) {
        let best = Infinity;
        for (const a of slot) best = Math.min(best, steps.get(a.good) ?? Infinity);
        worst = Math.max(worst, best);
      }
      if (worst === Infinity) continue;
      for (const a of [...r.outputs, ...r.byproducts]) {
        const old = steps.get(a.good);
        if (old === undefined || worst + 1 < old) {
          steps.set(a.good, worst + 1);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  return steps;
}
