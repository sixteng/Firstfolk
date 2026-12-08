import type { EntityKind, ProductionData, Recipe } from './model';
import { recipeGoods } from './model';

export type Severity = 'error' | 'warning' | 'info';

export interface Issue {
  severity: Severity;
  message: string;
  refs: { kind: EntityKind; id: string }[];
}

export interface ValidateOptions {
  /** Longest allowed chain, counted in processing steps after extraction. The game default is 4. */
  maxChainSteps: number;
}

export interface Analysis {
  issues: Issue[];
  /** Fewest processing steps after extraction needed to make each good. Missing = can never be made. */
  goodSteps: Map<string, number>;
  /** Steps of each recipe that can run at all. */
  recipeSteps: Map<string, number>;
  /** Groups of goods that feed each other in a loop, each sorted. */
  loops: string[][];
}

/**
 * Find broken links, loops and over-long chains.
 *
 * A good "can be made" if some recipe makes it whose every input slot has at
 * least one alternative that can be made. Recipes with no inputs (extraction)
 * start the chain at step 0; each processing recipe adds one step.
 */
export function analyse(data: ProductionData, options: ValidateOptions): Analysis {
  const issues: Issue[] = [];
  const goodIds = new Set(data.goods.map((g) => g.id));
  const buildingIds = new Set(data.buildings.map((b) => b.id));
  const producers = new Map<string, Recipe[]>();
  const consumers = new Map<string, Recipe[]>();
  const push = (map: Map<string, Recipe[]>, key: string, r: Recipe) => {
    const list = map.get(key);
    if (list) list.push(r);
    else map.set(key, [r]);
  };

  for (const r of data.recipes) {
    const ref = { kind: 'recipe' as const, id: r.id };
    if (!r.building)
      issues.push({ severity: 'error', message: `Recipe "${r.id}" has no building`, refs: [ref] });
    else if (!buildingIds.has(r.building)) {
      issues.push({
        severity: 'error',
        message: `Recipe "${r.id}" uses missing building "${r.building}"`,
        refs: [ref],
      });
    }
    if (r.outputs.length === 0)
      issues.push({ severity: 'error', message: `Recipe "${r.id}" makes nothing`, refs: [ref] });
    if (r.workTicks <= 0)
      issues.push({ severity: 'error', message: `Recipe "${r.id}" needs a work time above 0`, refs: [ref] });
    r.inputs.forEach((slot, i) => {
      if (slot.length === 0) {
        issues.push({
          severity: 'error',
          message: `Recipe "${r.id}" has an empty input slot ${i + 1}`,
          refs: [ref],
        });
      }
    });
    const all = [...r.inputs.flat(), ...r.outputs, ...r.byproducts];
    for (const a of all) {
      if (!goodIds.has(a.good)) {
        issues.push({
          severity: 'error',
          message: `Recipe "${r.id}" refers to missing good "${a.good || '(empty)'}"`,
          refs: [ref],
        });
      }
      if (a.amount <= 0) {
        issues.push({
          severity: 'error',
          message: `Recipe "${r.id}" has amount ${a.amount} of "${a.good}"`,
          refs: [ref],
        });
      }
    }
    const { inputs, outputs } = recipeGoods(r);
    for (const g of outputs) push(producers, g, r);
    for (const g of inputs) push(consumers, g, r);
  }

  const eaten = new Set(data.rationTiers.flatMap((t) => t.meal.flat().map((a) => a.good)));
  for (const t of data.rationTiers) {
    for (const a of t.meal.flat()) {
      if (!goodIds.has(a.good)) {
        issues.push({
          severity: 'error',
          message: `Ration tier "${t.id}" refers to missing good "${a.good}"`,
          refs: [],
        });
      }
    }
  }

  for (const b of data.buildings) {
    const ref = { kind: 'building' as const, id: b.id };
    if (b.maxWorkers <= 0)
      issues.push({ severity: 'error', message: `Building "${b.id}" needs at least 1 worker`, refs: [ref] });
    if (!data.recipes.some((r) => r.building === b.id)) {
      issues.push({ severity: 'warning', message: `Building "${b.id}" has no recipe`, refs: [ref] });
    }
    if (b.extraction && b.upgradeLevels > 0) {
      issues.push({
        severity: 'warning',
        message: `Extraction building "${b.id}" has upgrades`,
        refs: [ref],
      });
    }
  }

  // Fewest steps to each good, by relaxing until nothing changes.
  const goodSteps = new Map<string, number>();
  const recipeSteps = new Map<string, number>();
  for (let changed = true; changed;) {
    changed = false;
    for (const r of data.recipes) {
      let steps = 0;
      if (r.inputs.length > 0) {
        let worst = 0;
        for (const slot of r.inputs) {
          let best = Infinity;
          for (const a of slot) best = Math.min(best, goodSteps.get(a.good) ?? Infinity);
          worst = Math.max(worst, best);
        }
        steps = worst + 1;
      }
      if (!Number.isFinite(steps)) continue;
      if (steps < (recipeSteps.get(r.id) ?? Infinity)) {
        recipeSteps.set(r.id, steps);
        changed = true;
      }
      for (const g of recipeGoods(r).outputs) {
        if (steps < (goodSteps.get(g) ?? Infinity)) {
          goodSteps.set(g, steps);
          changed = true;
        }
      }
    }
  }

  const loops = findLoops(data);
  const inLoop = new Map<string, string[]>();
  for (const loop of loops) {
    for (const g of loop) inLoop.set(g, loop);
    const refs = loop.map((id) => ({ kind: 'good' as const, id }));
    if (loop.every((g) => !goodSteps.has(g))) {
      issues.push({ severity: 'error', message: `Loop with no way in: ${loop.join(' → ')}`, refs });
    } else {
      issues.push({ severity: 'info', message: `Loop: ${loop.join(' → ')}`, refs });
    }
  }

  for (const g of data.goods) {
    const ref = { kind: 'good' as const, id: g.id };
    if (!producers.has(g.id)) {
      issues.push({ severity: 'error', message: `Nothing produces "${g.id}"`, refs: [ref] });
    } else if (!goodSteps.has(g.id) && !inLoop.has(g.id)) {
      issues.push({
        severity: 'error',
        message: `"${g.id}" can never be made: an input upstream is missing`,
        refs: [ref],
      });
    }
    if (!consumers.has(g.id) && !eaten.has(g.id) && !g.endUse) {
      issues.push({
        severity: 'warning',
        message: `Nothing uses "${g.id}" (mark it as end use if it is consumed elsewhere)`,
        refs: [ref],
      });
    }
  }

  for (const r of data.recipes) {
    const steps = recipeSteps.get(r.id);
    if (steps !== undefined && steps > options.maxChainSteps) {
      issues.push({
        severity: 'warning',
        message: `Recipe "${r.id}" is ${steps} steps after extraction (cap ${options.maxChainSteps})`,
        refs: [{ kind: 'recipe', id: r.id }],
      });
    }
  }

  const order: Record<Severity, number> = { error: 0, warning: 1, info: 2 };
  issues.sort((a, b) => order[a.severity] - order[b.severity]);
  return { issues, goodSteps, recipeSteps, loops };
}

/** Strongly connected groups of goods (Tarjan), where a recipe turning A into B is an edge A → B. */
function findLoops(data: ProductionData): string[][] {
  const edges = new Map<string, Set<string>>();
  for (const r of data.recipes) {
    const { inputs, outputs } = recipeGoods(r);
    for (const a of inputs) {
      let set = edges.get(a);
      if (!set) edges.set(a, (set = new Set()));
      for (const b of outputs) set.add(b);
    }
  }
  const nodes = [...new Set([...data.goods.map((g) => g.id), ...edges.keys()])].sort();
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const loops: string[][] = [];
  let next = 0;

  const connect = (v: string) => {
    index.set(v, next);
    low.set(v, next);
    next++;
    stack.push(v);
    onStack.add(v);
    for (const w of [...(edges.get(v) ?? [])].sort()) {
      if (!index.has(w)) {
        connect(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v)!, index.get(w)!));
      }
    }
    if (low.get(v) === index.get(v)) {
      const group: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        group.push(w);
      } while (w !== v);
      if (group.length > 1 || edges.get(v)?.has(v)) loops.push(group.sort());
    }
  };
  for (const v of nodes) if (!index.has(v)) connect(v);
  return loops;
}
