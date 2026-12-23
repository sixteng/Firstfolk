/**
 * What the game is made of, as the views need it: goods, building types and
 * what they make, ration tiers, statuses and the build menu, all from the mods
 * the game loads (the same list the simulation merges). Nothing in the UI, the
 * graphics gallery or the UI stories keeps its own list, so a mod's new good or
 * building shows up everywhere by itself.
 */
import baseUi from '@game/mod-base/ui.json';
import { mergeProduction, parseProduction, Status, type ProductionData } from '@game/production';
import { baseGameMods, type GameMod } from './sim/gameMods';
import type { MenuCategory } from './ui/buildMenu';

export interface CatalogGood {
  id: string;
  name: string;
  /** Ledger group, such as "food". */
  group: string;
}

/** One recipe as the building panel shows it. */
export interface CatalogRecipe {
  id: string;
  /** Ticks one worker needs for one batch, without a ration bonus. */
  workTicks: number;
  /** One alternative from every slot, best first. */
  inputs: { good: string; amount: number; onlyAtMax?: string }[][];
  outputs: { good: string; amount: number }[];
  byproducts: { good: string; amount: number }[];
  /** Map resource it works ("forest"); empty when none. */
  resource: string;
  /** The only season it runs in; empty when all year. */
  season: string;
}

export interface CatalogBuilding {
  id: string;
  name: string;
  /** Goods its recipes make, in recipe order. */
  makes: string[];
  /** Map resources its recipes work (the resources module's source names), in recipe order. */
  resources: string[];
  /** Its recipes, in data order. */
  recipes: CatalogRecipe[];
  maxWorkers: number;
  /** A builders' hut: its workers are builders kept ready for the network's sites. */
  builders: boolean;
}

/** When the HUD warns about the stores (mods' ui.json, `alerts`). */
export interface AlertRules {
  /** A store filled to this share of its room is reported as full. Above the share at which porters start to clear it. */
  depotFullPercent: number;
  /** Goods to warn about when all stores together hold fewer than `below`. */
  lowGoods: { good: string; below: number; why: string }[];
  /** Warn about a stopped building (no tools, no workers, waiting…) once it has been stopped this many days. */
  stoppedDays: number;
  /** Warn about a mine, quarry or clay pit with no more days of digging left than this. */
  digDays: number;
}

export interface Catalog {
  goods: CatalogGood[];
  buildings: CatalogBuilding[];
  /** Ration tiers, lowest rank first. */
  rationTiers: { id: string; name: string }[];
  /** The build menu's tabs (mods' ui.json, later mods' tabs replacing earlier ones with the same id). */
  buildMenu: MenuCategory[];
  alerts: AlertRules;
  goodName(id: string): string;
  goodGroup(id: string): string;
  /** A production building type's name; things that are not production buildings go through `kindName`. */
  buildingName(id: string): string;
  makes(type: string): string[];
  /** A building type's recipes; none for things that are not production buildings. */
  recipes(type: string): CatalogRecipe[];
}

/** A mod's ui.json, as far as the catalog reads it. */
interface ModUi {
  buildMenu?: MenuCategory[];
  alerts?: Partial<AlertRules>;
}

/** Build the catalog from production data and mods' UI files, in load order. */
export function catalogOf(data: ProductionData, uis: readonly ModUi[] = [baseUi]): Catalog {
  const goods = data.goods.map((g) => ({ id: g.id, name: g.name, group: g.group || 'other' }));
  const buildings = data.buildings.map((b) => {
    const makes: string[] = [];
    const resources: string[] = [];
    const recipes: CatalogRecipe[] = [];
    for (const r of data.recipes) {
      if (r.building !== b.id) continue;
      recipes.push({
        id: r.id,
        workTicks: r.workTicks,
        inputs: r.inputs.map((slot) => slot.map((a) => ({ ...a }))),
        outputs: r.outputs.map((a) => ({ ...a })),
        byproducts: r.byproducts.map((a) => ({ ...a })),
        resource: r.resource,
        season: r.season,
      });
      for (const o of r.outputs) if (!makes.includes(o.good)) makes.push(o.good);
      if (r.resource && !resources.includes(r.resource)) resources.push(r.resource);
    }
    return {
      id: b.id,
      name: b.name,
      makes,
      resources,
      recipes,
      maxWorkers: b.maxWorkers,
      builders: b.builders,
    };
  });
  const menu = new Map<string, MenuCategory>();
  for (const ui of uis) for (const c of ui.buildMenu ?? []) menu.set(c.id, c);
  const goodById = new Map(goods.map((g) => [g.id, g]));
  const buildingById = new Map(buildings.map((b) => [b.id, b]));
  return {
    goods,
    buildings,
    rationTiers: [...data.rationTiers]
      .sort((a, b) => a.rank - b.rank)
      .map((t) => ({ id: t.id, name: t.name })),
    buildMenu: [...menu.values()],
    // A later mod's `alerts` replaces an earlier one's, key by key.
    alerts: Object.assign(
      { depotFullPercent: 100, lowGoods: [], stoppedDays: 1, digDays: 16 },
      ...uis.map((ui) => ui.alerts),
    ) as AlertRules,
    goodName: (id) => goodById.get(id)?.name ?? id,
    goodGroup: (id) => goodById.get(id)?.group ?? 'other',
    buildingName: (id) => buildingById.get(id)?.name ?? id,
    makes: (type) => buildingById.get(type)?.makes ?? [],
    recipes: (type) => buildingById.get(type)?.recipes ?? [],
  };
}

/** The catalog of a list of mods, merged the way the simulation merges them. */
export function catalogOfMods(mods: readonly GameMod[]): Catalog {
  const data = mods
    .filter((m) => m.production !== undefined)
    .map((m) => {
      const { data, problems } = parseProduction(m.production);
      if (problems.length > 0) throw new Error(`Mod "${m.id}" production.json:\n  ${problems.join('\n  ')}`);
      return data;
    });
  return catalogOf(
    mergeProduction(data),
    mods.map((m) => (m.ui ?? {}) as ModUi),
  );
}

let base: Catalog | null = null;
/** The catalog of the game as the browser loads it: the base game. */
export function gameCatalog(): Catalog {
  return (base ??= catalogOfMods(baseGameMods()));
}

/** Status names by value (from `@game/production`). */
export const STATUS_NAMES: ReadonlyMap<number, string> = new Map(
  Object.entries(Status).map(([name, value]) => [value, name]),
);

/** What a building's status means to the player, by status name. A status without words shows its name. */
const STATUS_WORDS: Record<keyof typeof Status, string> = {
  Working: 'Working',
  NoWorkers: 'No workers',
  NoTools: 'No tools',
  NoNetwork: 'No depot reaches it',
  AtMax: 'Idle: stock at Make up to',
  OutOfSeason: 'Out of season',
  NoResource: 'No resource nearby',
  WaitingForInputs: 'Waiting for inputs',
  WaitingForFood: 'Waiting for food',
  DoorstepFull: 'Doorstep full',
  UnderConstruction: 'Under construction',
  CarryingOut: 'Carrying goods to the warehouse',
  Ready: 'Builders ready',
  LandLost: 'Stopped: outside your borders',
};

export function statusText(status: number): string {
  const name = STATUS_NAMES.get(status);
  return name === undefined ? String(status) : (STATUS_WORDS[name as keyof typeof Status] ?? name);
}
