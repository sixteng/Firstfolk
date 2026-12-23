/**
 * Production data: goods, buildings, recipes and ration tiers.
 *
 * This is the contract between mods, the chain design tool and the production
 * module. Each mod may ship `mods/<id>/production.json` in the file format below;
 * see DATA_FORMAT.md next to this package for the full description.
 *
 * All numbers are integers. Arrays in a file are sorted by id. When mods are
 * merged in load order, a later mod's entry replaces an earlier entry with the
 * same id, whole.
 */

export interface Good {
  id: string;
  name: string;
  /** Free-form group for colouring and sorting, e.g. "food". */
  group: string;
  /**
   * Consumed outside production recipes (eaten as rations, worn out as tools,
   * used by construction or the military). Such goods are not flagged as unused.
   */
  endUse: boolean;
  /** Days a unit keeps before it spoils. 0 = never spoils. */
  spoilDays: number;
}

export interface Building {
  id: string;
  name: string;
  /** Max workers, before extensions (an extra workplace) add more. */
  maxWorkers: number;
  /** Limited by a resource area (woodcutter, quarry, mine) rather than inputs. */
  extraction: boolean;
  /** Workers here eat rations delivered to the building. */
  rations: boolean;
  /** Goods porters bring to the construction site before it can be finished. */
  cost: Amount[];
  /** Builder-ticks of work to put it up. 0 = the game's default cost and time apply. */
  buildTicks: number;
  /** Goods its doorstep holds before work stops, before extensions. 0 = the game's default. */
  doorstep: number;
  /** Workers here need no tools: the woodworker carves its own, so tools can always be made. */
  noTools: boolean;
  /**
   * A builders' hut: its workers make nothing, they are builders kept ready for
   * its network's construction sites. It needs no recipe.
   */
  builders: boolean;
  /** When the player may first build it. See DATA_FORMAT.md. */
  unlock: BuildingUnlock;
}

/**
 * When a building type opens up for a player. "inputs": the first time the
 * player holds every input of one of its recipes (open from the start when its
 * recipes take none). "start": open from the start. A deposit: once one is
 * seen or prospected. An event: a milestone, e.g. "military".
 */
export type BuildingUnlock = 'inputs' | 'start' | { deposit: string } | { event: string };

export interface Amount {
  good: string;
  amount: number;
  /**
   * Input alternatives only: used only while the network holds its Max of
   * this good (or the building's recipe for it is switched off), e.g. a
   * sawmill burns logs into firewood only once planks are at Max.
   */
  onlyAtMax?: string;
}

/** One input slot: alternatives in order of preference. The building uses the best one it can get. */
export type InputSlot = Amount[];

export interface Recipe {
  id: string;
  building: string;
  /** Ticks one worker needs for one cycle, without a ration bonus. */
  workTicks: number;
  /** Taken at the start of each cycle: one alternative from every slot. */
  inputs: InputSlot[];
  /** Placed on the doorstep at the end of each cycle. The first output's Max (see Network.target) decides when the building idles. */
  outputs: Amount[];
  /** Also placed on the doorstep, but never a reason to work. */
  byproducts: Amount[];
  /** Map resource the recipe works, e.g. "forest". Empty when none. */
  resource: string;
  /** The only season the recipe runs in. Empty when all year. */
  season: string;
}

export interface RationTier {
  id: string;
  name: string;
  /** Higher is better. Buildings fall back from their cap to lower ranks. */
  rank: number;
  /** Extra work speed in percent while workers eat this tier. */
  speedBonus: number;
  /** One meal: one alternative from every slot. */
  meal: InputSlot[];
}

export interface ProductionData {
  goods: Good[];
  buildings: Building[];
  recipes: Recipe[];
  rationTiers: RationTier[];
}

export type EntityKind = 'good' | 'building' | 'recipe' | 'rationTier';

export function emptyData(): ProductionData {
  return { goods: [], buildings: [], recipes: [], rationTiers: [] };
}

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

  unlock(o: Obj, where: string): BuildingUnlock {
    const v = o['unlock'];
    if (v === undefined || v === 'inputs') return 'inputs';
    if (v === 'start') return 'start';
    if (isObj(v) && Object.keys(v).length === 1) {
      if (typeof v['deposit'] === 'string') return { deposit: v['deposit'] };
      if (typeof v['event'] === 'string') return { event: v['event'] };
    }
    this.problems.push(
      `${where}: "unlock" must be "inputs", "start", { "deposit": name } or { "event": name }`,
    );
    return 'inputs';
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

  slots(o: Obj, key: string, where: string): InputSlot[] {
    return this.list(o, key, where).map((slot, i) => {
      if (!Array.isArray(slot)) {
        this.problems.push(`${where}: ${key}[${i}] must be a list of alternatives`);
        return [];
      }
      const list = this.amounts(slot, `${where} ${key}[${i}]`);
      slot.forEach((item, j) => {
        if (!isObj(item) || item['onlyAtMax'] === undefined) return;
        const gate = this.str(item, 'onlyAtMax', `${where} ${key}[${i}][${j}]`);
        if (gate && list[j]) list[j].onlyAtMax = gate;
      });
      return list;
    });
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

/** Read one mod's production.json. Never throws; problems are reported instead. */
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
      extraction: r.bool(o, 'extraction', at),
      rations: r.bool(o, 'rations', at),
      cost: r.amounts(r.list(o, 'cost', at), `${at} cost`),
      buildTicks: r.int(o, 'buildTicks', at, 0),
      doorstep: r.int(o, 'doorstep', at, 0),
      noTools: r.bool(o, 'noTools', at),
      builders: r.bool(o, 'builders', at),
      unlock: r.unlock(o, at),
    };
  });

  const recipes: Recipe[] = r.entries(json, 'recipes').map((o) => {
    const id = o['id'] as string;
    const at = `recipe "${id}"`;
    return {
      id,
      building: r.str(o, 'building', at),
      workTicks: r.int(o, 'workTicks', at, 100),
      inputs: r.slots(o, 'inputs', at),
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
      meal: r.slots(o, 'meal', at),
    };
  });

  return { data: { goods, buildings, recipes, rationTiers }, problems: r.problems };
}

export const byId = (a: { id: string }, b: { id: string }): number =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/** The file contents for a mod's own data. Optional fields are left out when they hold their default. */
export function serializeProduction(data: ProductionData): unknown {
  const amounts = (list: Amount[]) =>
    list.map((a) => ({ good: a.good, amount: a.amount, ...(a.onlyAtMax ? { onlyAtMax: a.onlyAtMax } : {}) }));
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
      ...(b.extraction ? { extraction: true } : {}),
      ...(b.rations ? { rations: true } : {}),
      ...(b.cost.length ? { cost: amounts(b.cost) } : {}),
      ...(b.buildTicks ? { buildTicks: b.buildTicks } : {}),
      ...(b.doorstep ? { doorstep: b.doorstep } : {}),
      ...(b.noTools ? { noTools: true } : {}),
      ...(b.builders ? { builders: true } : {}),
      ...(b.unlock !== 'inputs' ? { unlock: b.unlock } : {}),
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
    rationTiers: [...data.rationTiers].sort(byId).map((t) => ({
      id: t.id,
      name: t.name,
      rank: t.rank,
      speedBonus: t.speedBonus,
      meal: t.meal.map(amounts),
    })),
  };
}

/** Merge mods' data in load order: a later entry replaces an earlier one with the same id. */
export function mergeProduction(ordered: readonly ProductionData[]): ProductionData {
  const goods = new Map<string, Good>();
  const buildings = new Map<string, Building>();
  const recipes = new Map<string, Recipe>();
  const rationTiers = new Map<string, RationTier>();
  for (const data of ordered) {
    for (const g of data.goods) goods.set(g.id, g);
    for (const b of data.buildings) buildings.set(b.id, b);
    for (const r of data.recipes) recipes.set(r.id, r);
    for (const t of data.rationTiers) rationTiers.set(t.id, t);
  }
  return {
    goods: [...goods.values()].sort(byId),
    buildings: [...buildings.values()].sort(byId),
    recipes: [...recipes.values()].sort(byId),
    rationTiers: [...rationTiers.values()].sort(byId),
  };
}
