/**
 * Reading and writing `mods/<id>/production.json`.
 *
 * This is the only file that knows the on-disk format, so when the production
 * module settles its own format, only this file has to change.
 *
 * Format (all numbers are integers, arrays are sorted by id):
 *
 * {
 *   "goods":     [{ "id", "name", "group", "endUse"?, "spoilDays"? }],
 *   "buildings": [{ "id", "name", "maxWorkers", "upgradeLevels"?, "workersPerLevel"?, "extraction"?, "rations"? }],
 *   "recipes":   [{ "id", "building", "workTicks",
 *                   "inputs"?:     [[{ "good", "amount" }, ...alternatives in preference order], ...slots],
 *                   "outputs":     [{ "good", "amount" }],
 *                   "byproducts"?: [{ "good", "amount" }],
 *                   "resource"?, "season"? }]
 *   "rationTiers"?: [{ "id", "name", "rank", "speedBonus", "meal": [[{ "good", "amount" }, ...]] }]
 * }
 *
 * A mod's entries replace entries with the same id from mods loaded before it.
 */
import type { ModManifest } from '@game/sim';
import type { Amount, Building, EntityKind, Good, ProductionData, RationTier, Recipe } from './model';
import { emptyData } from './model';

export const PRODUCTION_FILE = 'production.json';

export interface ParseResult {
  data: ProductionData;
  /** Problems found while reading. The data is still usable; bad fields get defaults. */
  problems: string[];
}

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

class Reader {
  problems: string[] = [];

  str(o: Obj, key: string, where: string, fallback = ''): string {
    const v = o[key];
    if (v === undefined) return fallback;
    if (typeof v !== 'string') {
      this.problems.push(`${where}: "${key}" must be a string`);
      return fallback;
    }
    return v;
  }

  int(o: Obj, key: string, where: string, fallback: number): number {
    const v = o[key];
    if (v === undefined) return fallback;
    if (typeof v !== 'number' || !Number.isInteger(v)) {
      this.problems.push(`${where}: "${key}" must be a whole number`);
      return fallback;
    }
    return v;
  }

  bool(o: Obj, key: string, where: string): boolean {
    const v = o[key];
    if (v === undefined) return false;
    if (typeof v !== 'boolean') {
      this.problems.push(`${where}: "${key}" must be true or false`);
      return false;
    }
    return v;
  }

  list(o: Obj, key: string, where: string): unknown[] {
    const v = o[key];
    if (v === undefined) return [];
    if (!Array.isArray(v)) {
      this.problems.push(`${where}: "${key}" must be a list`);
      return [];
    }
    return v;
  }

  amounts(list: unknown[], where: string): Amount[] {
    const out: Amount[] = [];
    list.forEach((item, i) => {
      if (!isObj(item)) {
        this.problems.push(`${where}[${i}] must be an object`);
        return;
      }
      out.push({
        good: this.str(item, 'good', `${where}[${i}]`),
        amount: this.int(item, 'amount', `${where}[${i}]`, 1),
      });
    });
    return out;
  }

  entries(root: Obj, key: string): Obj[] {
    const out: Obj[] = [];
    this.list(root, key, 'file').forEach((item, i) => {
      if (!isObj(item) || typeof item['id'] !== 'string' || item['id'] === '') {
        this.problems.push(`${key}[${i}] needs a text "id"`);
        return;
      }
      out.push(item);
    });
    return out;
  }
}

export function parseProduction(json: unknown): ParseResult {
  const r = new Reader();
  if (!isObj(json)) return { data: emptyData(), problems: ['File must hold an object'] };

  const goods: Good[] = r.entries(json, 'goods').map((o) => {
    const id = o['id'] as string;
    const at = `good "${id}"`;
    return {
      id,
      name: r.str(o, 'name', at, id),
      group: r.str(o, 'group', at),
      endUse: r.bool(o, 'endUse', at),
      spoilDays: r.int(o, 'spoilDays', at, 0),
    };
  });

  const buildings: Building[] = r.entries(json, 'buildings').map((o) => {
    const id = o['id'] as string;
    const at = `building "${id}"`;
    return {
      id,
      name: r.str(o, 'name', at, id),
      maxWorkers: r.int(o, 'maxWorkers', at, 1),
      upgradeLevels: r.int(o, 'upgradeLevels', at, 0),
      workersPerLevel: r.int(o, 'workersPerLevel', at, 1),
      extraction: r.bool(o, 'extraction', at),
      rations: r.bool(o, 'rations', at),
    };
  });

  const slots = (o: Obj, key: string, at: string) =>
    r.list(o, key, at).map((slot, i) => {
      if (!Array.isArray(slot)) {
        r.problems.push(`${at}: ${key}[${i}] must be a list of alternatives`);
        return [];
      }
      return r.amounts(slot, `${at} ${key}[${i}]`);
    });

  const recipes: Recipe[] = r.entries(json, 'recipes').map((o) => {
    const id = o['id'] as string;
    const at = `recipe "${id}"`;
    const inputs = slots(o, 'inputs', at);
    return {
      id,
      building: r.str(o, 'building', at),
      workTicks: r.int(o, 'workTicks', at, 100),
      inputs,
      outputs: r.amounts(r.list(o, 'outputs', at), `${at} outputs`),
      byproducts: r.amounts(r.list(o, 'byproducts', at), `${at} byproducts`),
      resource: r.str(o, 'resource', at),
      season: r.str(o, 'season', at),
    };
  });

  const rationTiers: RationTier[] = r.entries(json, 'rationTiers').map((o) => {
    const id = o['id'] as string;
    const at = `ration tier "${id}"`;
    return {
      id,
      name: r.str(o, 'name', at, id),
      rank: r.int(o, 'rank', at, 0),
      speedBonus: r.int(o, 'speedBonus', at, 0),
      meal: slots(o, 'meal', at),
    };
  });

  return { data: { goods, buildings, recipes, rationTiers }, problems: r.problems };
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The file contents for a mod's own data. Optional fields are left out when they hold their default. */
export function serializeProduction(data: ProductionData): unknown {
  const amounts = (list: Amount[]) => list.map((a) => ({ good: a.good, amount: a.amount }));
  return {
    goods: [...data.goods].sort(byId).map((g) => ({
      id: g.id,
      name: g.name,
      group: g.group,
      ...(g.endUse ? { endUse: true } : {}),
      ...(g.spoilDays ? { spoilDays: g.spoilDays } : {}),
    })),
    buildings: [...data.buildings].sort(byId).map((b) => ({
      id: b.id,
      name: b.name,
      maxWorkers: b.maxWorkers,
      ...(b.upgradeLevels ? { upgradeLevels: b.upgradeLevels } : {}),
      ...(b.upgradeLevels && b.workersPerLevel !== 1 ? { workersPerLevel: b.workersPerLevel } : {}),
      ...(b.extraction ? { extraction: true } : {}),
      ...(b.rations ? { rations: true } : {}),
    })),
    recipes: [...data.recipes].sort(byId).map((r) => ({
      id: r.id,
      building: r.building,
      workTicks: r.workTicks,
      ...(r.inputs.length ? { inputs: r.inputs.map(amounts) } : {}),
      outputs: amounts(r.outputs),
      ...(r.byproducts.length ? { byproducts: amounts(r.byproducts) } : {}),
      ...(r.resource ? { resource: r.resource } : {}),
      ...(r.season ? { season: r.season } : {}),
    })),
    ...(data.rationTiers.length
      ? {
          rationTiers: [...data.rationTiers].sort(byId).map((t) => ({
            id: t.id,
            name: t.name,
            rank: t.rank,
            speedBonus: t.speedBonus,
            meal: t.meal.map(amounts),
          })),
        }
      : {}),
  };
}

/** A mod as the tool sees it: its manifest and its own production data, if it has a file. */
export interface ModSource {
  manifest: ModManifest;
  production: ProductionData | null;
  problems: string[];
}

export interface MergedData {
  data: ProductionData;
  /** Which mod each entity came from, keyed by `${kind}:${id}`. */
  origin: Map<string, string>;
}

export const entityKey = (kind: EntityKind, id: string) => `${kind}:${id}`;

/** Merge mods in load order: later entries replace earlier ones with the same id. */
export function mergeMods(ordered: readonly ModSource[]): MergedData {
  const goods = new Map<string, Good>();
  const buildings = new Map<string, Building>();
  const recipes = new Map<string, Recipe>();
  const tiers = new Map<string, RationTier>();
  const origin = new Map<string, string>();
  for (const mod of ordered) {
    if (!mod.production) continue;
    const id = mod.manifest.id;
    for (const g of mod.production.goods) {
      goods.set(g.id, g);
      origin.set(entityKey('good', g.id), id);
    }
    for (const b of mod.production.buildings) {
      buildings.set(b.id, b);
      origin.set(entityKey('building', b.id), id);
    }
    for (const r of mod.production.recipes) {
      recipes.set(r.id, r);
      origin.set(entityKey('recipe', r.id), id);
    }
    for (const t of mod.production.rationTiers) tiers.set(t.id, t);
  }
  return {
    data: {
      goods: [...goods.values()].sort(byId),
      buildings: [...buildings.values()].sort(byId),
      recipes: [...recipes.values()].sort(byId),
      rationTiers: [...tiers.values()].sort((a, b) => a.rank - b.rank || byId(a, b)),
    },
    origin,
  };
}

/** A mod plus everything it depends on, in load order. */
export function withDependencies(all: readonly ModSource[], modId: string): ModSource[] {
  const byModId = new Map(all.map((m) => [m.manifest.id, m]));
  const out: ModSource[] = [];
  const seen = new Set<string>();
  const visit = (id: string, path: string[]) => {
    if (seen.has(id) || path.includes(id)) return;
    const mod = byModId.get(id);
    if (!mod) return;
    for (const dep of [...(mod.manifest.dependencies ?? [])].sort()) visit(dep, [...path, id]);
    seen.add(id);
    out.push(mod);
  };
  visit(modId, []);
  return out;
}
