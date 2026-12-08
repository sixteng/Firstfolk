/**
 * The tool's checks: the production module's own validator (the same rules the
 * game applies when it loads data), plus loop detection and per-recipe chain
 * steps for the graph.
 */
import { validateProduction } from '@game/production';
import type { EntityKind, ProductionData, Recipe } from './model';
import { recipeGoods } from './model';

export type Severity = 'error' | 'warning' | 'info';

export interface Issue {
  severity: Severity;
  message: string;
  /** What to select when the issue is clicked. */
  refs: { kind: EntityKind; id: string }[];
}

export interface ValidateOptions {
  /** Longest allowed chain, in buildings in a row. 0 = no limit. */
  maxChainSteps: number;
}

export interface Analysis {
  issues: Issue[];
  /** Fewest buildings in a row needed to make each good (extraction = 1). Missing = can never be made. */
  goodSteps: Map<string, number>;
  /** Steps of each recipe that can run at all. */
  recipeSteps: Map<string, number>;
  /** Groups of goods that feed each other in a loop, each sorted. */
  loops: string[][];
}

const LABEL: Record<string, string> = {
  good: 'Good',
  building: 'Building',
  recipe: 'Recipe',
  rationTier: 'Ration tier',
};

export function analyse(data: ProductionData, options: ValidateOptions): Analysis {
  const result = validateProduction(data, options);
  const issues: Issue[] = result.issues.map((i) => ({
    severity: i.level,
    message: `${LABEL[i.kind] ?? i.kind} "${i.id}": ${i.message}`,
    refs: i.kind === 'rationTier' ? [] : [{ kind: i.kind, id: i.id }],
  }));

  const loops = findLoops(data);
  for (const loop of loops) {
    const closed = loop.every((g) => !result.steps.has(g));
    issues.push({
      severity: 'info',
      message: `${closed ? 'Loop with no way in' : 'Loop'}: ${loop.join(' → ')}`,
      refs: loop.map((id) => ({ kind: 'good' as const, id })),
    });
  }

  const recipeSteps = new Map<string, number>();
  for (const r of data.recipes) {
    const steps = stepsOf(r, result.steps);
    if (steps !== undefined) recipeSteps.set(r.id, steps);
  }

  const order: Record<Severity, number> = { error: 0, warning: 1, info: 2 };
  issues.sort((a, b) => order[a.severity] - order[b.severity]);
  return { issues, goodSteps: result.steps, recipeSteps, loops };
}

/** 1 + the slowest slot, where each slot takes its quickest alternative. Same rule as the production module. */
function stepsOf(recipe: Recipe, goodSteps: Map<string, number>): number | undefined {
  let worst = 0;
  for (const slot of recipe.inputs) {
    let best = Infinity;
    for (const a of slot) best = Math.min(best, goodSteps.get(a.good) ?? Infinity);
    worst = Math.max(worst, best);
  }
  return Number.isFinite(worst) ? worst + 1 : undefined;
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
