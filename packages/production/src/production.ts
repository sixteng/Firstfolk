import {
  defineModule,
  type Hasher,
  hashString,
  intArg,
  isInt,
  isObj,
  maxArgs,
  placeArgs,
  rotationArg,
  rotationOf,
  type ModuleContext,
  type SimModule,
  wordArg,
} from '@game/sim';
// Type-only: declared by raiders, who wreck workplaces.
import type { WorkplaceService } from '@game/raiders';
import type {} from '@game/seasons';
import type {} from '@game/time';
import { hexDistance, offsetSteps, offsetToAxial } from '@game/world';
import { compileProduction, type CompiledBuilding, type CompiledData, type LocalAmount } from './compile';
import { serializeProduction, type ProductionData } from './data';
import type { NetworkService, ResourceService, WorkforceService } from './interfaces';
import { validateProduction } from './validate';

/** Tuning numbers. Layered like every module config: defaults, base game, mods, settings. */
export interface ProductionConfig {
  /** Longest production chain the data may contain, in steps. 0 = no limit. */
  maxChainSteps: number;
  /** The good every active worker needs to hold. Empty = no tools needed. */
  toolGood: string;
  /** Feature switch: tools break after use. */
  toolWear: boolean;
  /** Worker-ticks one tool lasts. */
  toolLifeTicks: number;
  /**
   * Makeshift tools, best first, for workers the network has no `toolGood`
   * for. A building asks for one only while the better tools are out of
   * stock, and its workers use the best tools they hold.
   */
  fallbackTools: FallbackTool[];
  /**
   * A building asks for its next tool once the one in use has at most this
   * percent of its life left, but only while the network has more than
   * `nextToolReserve` tools of a kind that nobody asked for: those stay in
   * stock for buildings that stand without one. 0 = only once a tool broke.
   */
  nextToolPercent: number;
  nextToolReserve: number;
  /** Feature switch: goods with spoilDays rot in building buffers. */
  spoilage: boolean;
  /** With `spoilage`: they rot in the network's stores and on doorsteps too. */
  storesSpoil: boolean;
  /** Worker-ticks one meal lasts. */
  mealTicks: number;
  /**
   * Feature switch: the workers of every building eat, not only those whose
   * data says `rations`, and they eat every day, not only while they work.
   * Without food they go on working, as slowly as Workforce says hungry people
   * do. Off: only `rations` buildings eat, only at work, and stop at once.
   */
  everyoneEats: boolean;
  /** Ration tier a network uses for a building type until the player picks one. */
  defaultRationCap: string;
  /** Input buffer size, in cycles of input per active worker. */
  bufferCycles: number;
  /** A building stops when this many units wait on its doorstep. */
  doorstepLimit: number;
  /**
   * Feature switch: when its doorstep is full, a building's own worker carries
   * a unit into a store nearby, if the network offers one (`network.dropIn`,
   * e.g. a warehouse a few tiles away). Work waits while the worker is out.
   */
  dropIn: boolean;
  /** How often a building re-checks workers and input requests, in ticks. */
  refreshTicks: number;
  /**
   * Feature switch: a placed building is a construction site until porters have
   * brought its cost and a builder has put it up. Off: buildings appear finished.
   */
  construction: boolean;
  /** Cost and builder-ticks for buildings whose data gives none (buildTicks 0). */
  defaultBuildCost: { good: string; amount: number }[];
  defaultBuildTicks: number;
  /**
   * Share of a finished building's cost, in percent, left on its doorstep as a
   * pile for porters when the player tears it down. Rounded down per good.
   */
  refundPercent: number;
  /** Builders a construction site asks for. */
  buildersPerSite: number;
  /**
   * What other modules' sites cost to put up, by the kind they name in
   * 'construction/start' (house, depot, trade-house). A kind not listed uses
   * the defaults. A list, so mods replace it whole.
   */
  siteCosts: SiteCost[];
  /**
   * Extensions a finished building can have built onto it (a porter station,
   * a second anvil…). Each gives the sum of its numbers. See ExtensionType.
   */
  extensions: ExtensionType[];
  /** Extension slots: buildings whose data says `extraction`, and every other one. */
  extensionSlots: { workshop: number; extraction: number };
  /**
   * A building's own name for an extension type ("Second anvil" for the
   * toolsmith's extra workplace). Without one, the type's name is shown.
   */
  extensionNames: { building: string; extension: string; name: string }[];
  /**
   * Extension types that wait for a milestone ('unlocks/milestone', e.g.
   * "rank-hamlet"). Types not listed are open from the start.
   */
  extensionUnlocks: { extension: string; milestone: string }[];
}

/**
 * One kind of extension. Built like a small construction site: porters bring
 * `cost`, a builder works `ticks`. While it is built the building keeps working.
 */
export interface ExtensionType {
  id: string;
  name: string;
  cost: { good: string; amount: number }[];
  /** Builder-ticks of work. */
  ticks: number;
  /** Extra worker slots. */
  workers: number;
  /** Porters who serve only this building, hired from the settlers like workers. */
  porters: number;
  /** Percent fewer recipe inputs per cycle (an integer carry keeps it exact). Only offered where recipes take inputs. */
  inputSavePercent: number;
  /** Extra units the doorstep may hold before the building stops. */
  doorstepBonus: number;
  /** Extra input-buffer cycles per worker. */
  bufferBonus: number;
}

export interface SiteCost {
  kind: string;
  cost: { good: string; amount: number }[];
  ticks: number;
}

export interface FallbackTool {
  good: string;
  /** Worker-ticks one of these lasts. */
  lifeTicks: number;
}

export const PRODUCTION_DEFAULTS: ProductionConfig = {
  maxChainSteps: 4,
  toolGood: 'tools',
  toolWear: true,
  toolLifeTicks: 12_000,
  fallbackTools: [],
  nextToolPercent: 0,
  nextToolReserve: 0,
  spoilage: true,
  storesSpoil: false,
  mealTicks: 3_000,
  everyoneEats: false,
  defaultRationCap: 'simple',
  bufferCycles: 2,
  doorstepLimit: 6,
  dropIn: false,
  refreshTicks: 10,
  construction: false,
  defaultBuildCost: [{ good: 'planks', amount: 2 }],
  defaultBuildTicks: 300,
  buildersPerSite: 1,
  refundPercent: 50,
  siteCosts: [],
  extensions: [],
  extensionSlots: { workshop: 2, extraction: 1 },
  extensionNames: [],
  extensionUnlocks: [],
};

/** Why a building is or is not working. Shown as an icon in the UI. */
export const Status = {
  Working: 0,
  NoWorkers: 1,
  NoTools: 2,
  NoNetwork: 3,
  /** The network holds its Max of the first output. */
  AtMax: 4,
  OutOfSeason: 5,
  NoResource: 6,
  WaitingForInputs: 7,
  WaitingForFood: 8,
  DoorstepFull: 9,
  /** A construction site: waiting for its goods or its builder, or being built. */
  UnderConstruction: 10,
  /** Its doorstep was full: a worker is carrying goods into a store nearby. */
  CarryingOut: 11,
  /** A builders' hut with builders in it: they go where something is being built. */
  Ready: 12,
  /** The land under it is no longer the player's: nobody works here. */
  LandLost: 13,
} as const;
export type Status = (typeof Status)[keyof typeof Status];

/** Status names by value, for the dev console. */
const STATUS_NAMES = Object.fromEntries(Object.entries(Status).map(([name, v]) => [v, name])) as Record<
  Status,
  string
>;

const REMOVED = -1;

/** Days of history each building keeps for its statistics. */
export const HISTORY_DAYS = 12;
const STATUS_COUNT = Object.keys(Status).length;

/**
 * One array per field, indexed by building id. Ids are never reused: a removed
 * building keeps its slot with type -1.
 */
export interface ProductionState {
  dataHash: number;
  /** Lookup tables built from the data and config. Derived, not hashed. */
  tables: CompiledData;
  day: number;
  type: number[];
  col: number[];
  row: number[];
  site: number[];
  workersWanted: number[];
  workers: number[];
  /** Recipe index within the building type, or -1 between cycles. */
  recipe: number[];
  /** Work done on the current cycle, in worker-ticks × 100 (speed percent). */
  progress: number[];
  fedTicks: number[];
  /** Ration tier of the last meal, -1 if none. */
  fedTier: number[];
  /** Per building, per tool good (best first): worker-ticks of wear on the tool in use. */
  toolWear: number[][];
  status: number[];
  /** Ration cap for this building only, as a tier index; -1 = the network's setting. */
  rationOverride: number[];
  /** Per building, per buffer good: units held. */
  buffer: number[][];
  /** Per building, per buffer good: units requested and not yet delivered. */
  outstanding: number[][];
  /** Per building, per doorstep good: units waiting to be picked up. */
  doorstep: number[][];
  /**
   * Per building: ticks until its worker is back from carrying a unit into a
   * store (see the dropIn switch). Absent in older saves and games that never did.
   */
  away?: number[];
  /** Per building: spoilable stock as [bufferIndex, dayArrived, count] triples, oldest first. */
  batches: number[][];
  /** Construction work done, in builder-ticks × 100 (speed percent); -1 once finished. */
  built: number[];
  /** Builders on the construction site. */
  builders: number[];
  /** Per building, per entry of its cost: units still to arrive. Empty once finished. */
  buildNeed: number[][];
  /** Per building: its extensions, as indices into config.extensions, in the order built. */
  ext: number[][];
  /** Per building: the extension being built (index into config.extensions), -1 = none. */
  extType: number[];
  /** Work on that extension, in builder-ticks × 100; -1 when none is being built. */
  extBuilt: number[];
  extBuilders: number[];
  /** Per building, per entry of the extension's cost: units still to arrive. */
  extNeed: number[][];
  /** Per building, per buffer good: input owed below one unit, in hundredths (better gear). */
  saved: number[][];
  /** Per building: settlers hired as its own porters (porter station). */
  station: number[];
  /** Milestones reached that some extension waits for, sorted. */
  milestones: string[];
  /**
   * Buildings whose work area the player moved: building id → the tile it
   * works around (cuts, plants, digs, fishes) instead of its own. Absent until
   * the first.
   */
  areas?: Map<number, { col: number; row: number }>;
  /**
   * Recipes the player switched off: building id → bit mask over its type's
   * recipes. Absent until the first; a building never has all of them off.
   */
  recipesOff?: Map<number, number>;
  /** Buildings whose people were last said to be hungry. Absent until the first. */
  hungry?: Set<number>;
  /**
   * Other modules' construction sites (houses, depots, trade houses), one
   * array per field like buildings. `cSite` is -1 once finished or cancelled.
   */
  cSite: number[];
  cKind: string[];
  cCol: number[];
  cRow: number[];
  cBuilt: number[];
  cBuilders: number[];
  cNeed: number[][];
  /**
   * Sites on lost land, sorted: nobody works or builds there. Absent until
   * land is first lost.
   */
  lost?: number[];
  /** Ration cap per network and building type, as a tier index. Key: network * 1024 + type. */
  rationCaps: Map<number, number>;
  /** Blocked inputs. Key: (network * 1024 + type) * 4096 + good index. */
  blocked: Set<number>;
  /**
   * Statistics per building, one slot per day (day % HISTORY_DAYS): units
   * made per doorstep good, units used per buffer good, then ticks spent in
   * each status. Only shown to the player, never read by the game, so not
   * hashed. Saves from before statistics lack it.
   */
  history?: (number[] | undefined)[];
  /** site id → building id. Derived from `site`, not hashed. */
  bySite: Map<number, number>;
  /** site id → index in the c* arrays, for sites still being built. Derived, not hashed. */
  bySiteC: Map<number, number>;
}

export interface BuildingSnapshot {
  id: number;
  type: string;
  col: number;
  row: number;
  workers: number;
  workersWanted: number;
  maxWorkers: number;
  status: Status;
  recipe: string | null;
  /** Cycle progress, 0..100. */
  percent: number;
  rationTier: string | null;
  /** Its workers have nothing to eat: they work ever more slowly, then stop. Left out while fed. */
  hungry?: true;
  doorstep: number;
  /** Construction progress in percent, left out once the building is finished. */
  construction?: number;
  /** Builders at work on the construction site. */
  builders?: number;
  /** Construction goods: units delivered and units needed, per good. */
  materials?: Record<string, { have: number; need: number }>;
  /** Extensions built, by type id, in the order built. */
  extensions: string[];
  /** Free extension slots, the one being built counted as taken. */
  freeSlots: number;
  /** The extension being built: its type, progress, builders and goods. */
  extending?: {
    extension: string;
    construction: number;
    builders: number;
    materials: Record<string, { have: number; need: number }>;
  };
  /** Its own porters (porter station) at work. */
  stationPorters?: number;
  /** The middle of its work area, if the player moved it off the building. */
  area?: { col: number; row: number };
  /** Recipes the player switched off, by id. Left out when none. */
  recipesOff?: string[];
  /** A finished mine, quarry or pit: digs left in its reach before the deposit is used up. */
  digsLeft?: number;
}

/** Another module's site while it is being built. */
export interface SiteSnapshot {
  site: number;
  kind: string;
  col: number;
  row: number;
  construction: number;
  builders: number;
  materials: Record<string, { have: number; need: number }>;
}

export interface ProductionSnapshot {
  buildings: BuildingSnapshot[];
  /** Extension types the player may build now (their milestone reached), by id. */
  extensionsOpen: string[];
  /** Houses, depots and trade houses under construction. */
  sites: SiteSnapshot[];
}

/** See 'production/dayReport'. Goods and statuses with 0 are left out. */
export interface ProductionDayReport {
  day: number;
  made: Record<string, number>;
  used: Record<string, number>;
  /** Buildings by status name (Working, NoTools, …), construction sites included. */
  status: Record<string, number>;
  /** Made and used split by the network each building is in now (key: network id). */
  byNetwork: Record<string, { made: Record<string, number>; used: Record<string, number> }>;
}

declare module '@game/sim' {
  interface SimEvents {
    /**
     * Sent at the start of each day for the day before: units made and used by
     * every standing building, by good, and how many buildings are in each
     * status now. For statistics; nothing in the game depends on it.
     */
    'production/dayReport': ProductionDayReport;
    /** A building finished a cycle. */
    'production/produced': { building: number; recipe: string };
    /** A construction site was finished: the building starts hiring. `tools`: its workers need tools first. */
    'production/built': { building: number; site: number; tools?: boolean };
    /** Tools came, or workers left, and every worker of the building now has a tool. */
    'production/equipped': { site: number };
    /** An extension was finished and takes effect. `extension`: its type id. */
    'production/extended': { building: number; extension: string };
    /** A workplace's workers ran out of food (`hungry`), or ate again, or the workplace went. */
    'workforce/hungry': { site: number; hungry: boolean };
    /**
     * Population: `count` workers at `site` left (moved away or left the
     * settlement). They are already gone from the pool: the workplace hires again.
     */
    'workforce/leave': { site: number; count: number };
  }
}

type Ctx = ModuleContext<ProductionConfig>;

/**
 * Why the map's resources refuse a building type on a tile (a mine with no
 * known find in reach), or null. The first recipe's resource that refuses wins.
 */
/** Tell the resources a building that works them was placed (held) or removed. */
function claimResources(
  def: CompiledBuilding,
  col: number,
  row: number,
  held: boolean,
  resources: ResourceService,
): void {
  if (!resources.claim) return;
  for (const r of def.recipes) if (r.resource) resources.claim(r.resource, col, row, held);
}

function resourceVeto(
  def: CompiledBuilding,
  col: number,
  row: number,
  resources: ResourceService,
): string | null {
  for (const r of def.recipes) {
    if (!r.resource) continue;
    const veto = resources.placeCheck(r.resource, col, row);
    if (veto !== null) return veto;
  }
  return null;
}

/** How far from the building its work area may be moved: the least any of its resources allows. */
function areaRangeOf(def: CompiledBuilding, resources: ResourceService): number {
  let range = -1;
  for (const r of def.recipes) {
    if (!r.resource) continue;
    const n = resources.areaRange?.(r.resource) ?? 0;
    range = range < 0 ? n : Math.min(range, n);
  }
  return Math.max(0, range);
}

/** The tile building b works around. */
function workTile(s: ProductionState, b: number): { col: number; row: number } {
  return s.areas?.get(b) ?? { col: s.col[b]!, row: s.row[b]! };
}

/** What a building's extensions add up to, for one of their numbers. */
function extBonus(
  s: ProductionState,
  b: number,
  config: ProductionConfig,
  key: 'workers' | 'porters' | 'inputSavePercent' | 'doorstepBonus' | 'bufferBonus',
): number {
  let n = 0;
  for (const e of s.ext[b]!) n += config.extensions[e]?.[key] ?? 0;
  return n;
}

function maxWorkersOf(s: ProductionState, b: number, config: ProductionConfig): number {
  return s.tables.buildings[s.type[b]!]!.maxWorkers + extBonus(s, b, config, 'workers');
}

/** Extension slots a building type has. */
function slotsOf(def: CompiledBuilding, config: ProductionConfig): number {
  if (def.builders) return 0;
  return def.extraction ? config.extensionSlots.extraction : config.extensionSlots.workshop;
}

/** Why building b can't get extension e now, or null if it can. */
function extensionVeto(s: ProductionState, b: number, e: number, config: ProductionConfig): string | null {
  const type = config.extensions[e];
  if (!type) return 'unknown';
  const def = s.tables.buildings[s.type[b]!]!;
  if (s.built[b]! >= 0) return 'under-construction';
  if (s.extType[b]! >= 0) return 'busy';
  if (s.ext[b]!.includes(e)) return 'has-it';
  if (type.inputSavePercent > 0 && !def.hasInputs && type.workers + type.porters + type.doorstepBonus === 0)
    return 'no-inputs';
  const wait = config.extensionUnlocks.find((u) => u.extension === type.id);
  if (wait && wait.milestone && !s.milestones.includes(wait.milestone)) return 'locked';
  if (s.ext[b]!.length >= slotsOf(def, config)) return 'no-slot';
  return null;
}

/** The goods workers can work with, best first. Empty when no tools are needed. */
function toolGoodsOf(config: ProductionConfig): string[] {
  return config.toolGood ? [config.toolGood, ...config.fallbackTools.map((t) => t.good)] : [];
}

/** Worker-ticks a tool lasts, by its place in toolGoodsOf. */
function toolLife(config: ProductionConfig, k: number): number {
  return k === 0 ? config.toolLifeTicks : config.fallbackTools[k - 1]!.lifeTicks;
}

/** Tools of every kind a building holds. */
function toolsHeld(buffer: readonly number[], b: CompiledBuilding): number {
  let n = 0;
  for (const local of b.toolLocals) n += buffer[local]!;
  return n;
}

/**
 * Builds the production module for a set of production data (the merged
 * production.json of every loaded mod). Tuning comes from config.
 */
export function createProductionModule(data: ProductionData): SimModule<ProductionState, ProductionConfig> {
  const goodIds = data.goods.map((g) => g.id).sort();
  const goodIndex = new Map(goodIds.map((id, i) => [id, i]));
  const dataHash = hashString(JSON.stringify(serializeProduction(data)));

  const alive = (s: ProductionState, id: unknown): id is number =>
    isInt(id) && id >= 0 && id < s.type.length && s.type[id] !== REMOVED;

  const blockKey = (network: number, type: number, good: string) =>
    (network * 1024 + type) * 4096 + goodIndex.get(good)!;

  function capOf(s: ProductionState, b: number, network: number, ctx: Ctx): number {
    if (s.rationOverride[b]! >= 0) return s.rationOverride[b]!;
    const cap = s.rationCaps.get(network * 1024 + s.type[b]!);
    return cap ?? s.tables.tierIds.indexOf(ctx.config.defaultRationCap);
  }

  /** Count something in building b's statistics for today. `offset` is into the day's slot. */
  function record(s: ProductionState, b: number, offset: number, amount: number): void {
    const def = s.tables.buildings[s.type[b]!]!;
    const stride = def.doorstepGoods.length + def.bufferGoods.length + STATUS_COUNT;
    const history = (s.history ??= []);
    // A save from before a status was added has shorter slots: its statistics start over.
    if (history[b]?.length !== HISTORY_DAYS * stride)
      history[b] = new Array<number>(HISTORY_DAYS * stride).fill(0);
    const days = history[b]!;
    days[(s.day % HISTORY_DAYS) * stride + offset]! += amount;
  }

  /** Settlement-wide totals of one day still in the buildings' history (see 'production/dayReport'). */
  function dayReport(s: ProductionState, day: number, ctx: Ctx): ProductionDayReport {
    const made: Record<string, number> = {};
    const used: Record<string, number> = {};
    const status: Record<string, number> = {};
    const byNetwork: ProductionDayReport['byNetwork'] = {};
    const net = ctx.service('network');
    const add = (to: Record<string, number>, key: string, n: number) => {
      if (n > 0) to[key] = (to[key] ?? 0) + n;
    };
    for (let b = 0; b < s.type.length; b++) {
      if (s.type[b] === REMOVED) continue;
      add(status, STATUS_NAMES[s.status[b] as Status], 1);
      const def = s.tables.buildings[s.type[b]!]!;
      const days = s.history?.[b];
      const stride = def.doorstepGoods.length + def.bufferGoods.length + STATUS_COUNT;
      if (days?.length !== HISTORY_DAYS * stride) continue;
      const at = (day % HISTORY_DAYS) * stride;
      const n = String(net.networkOf(s.site[b]!));
      const mine = (byNetwork[n] ??= { made: {}, used: {} });
      def.doorstepGoods.forEach((good, i) => {
        add(made, good, days[at + i]!);
        add(mine.made, good, days[at + i]!);
      });
      def.bufferGoods.forEach((good, i) => {
        add(used, good, days[at + def.doorstepGoods.length + i]!);
        add(mine.used, good, days[at + def.doorstepGoods.length + i]!);
      });
    }
    return { day, made, used, status, byNetwork };
  }

  /** Take `amount` from a buffer, oldest batches first. */
  function consume(s: ProductionState, b: number, local: number, amount: number): void {
    s.buffer[b]![local]! -= amount;
    record(s, b, s.tables.buildings[s.type[b]!]!.doorstepGoods.length + local, amount);
    const batches = s.batches[b]!;
    let left = amount;
    for (let i = 0; i < batches.length && left > 0; i += 3) {
      if (batches[i] !== local) continue;
      const n = Math.min(left, batches[i + 2]!);
      batches[i + 2]! -= n;
      left -= n;
    }
    for (let i = batches.length - 3; i >= 0; i -= 3) if (batches[i + 2] === 0) batches.splice(i, 3);
  }

  /** The best alternative of a slot this building holds enough of, or null. */
  function pick(s: ProductionState, b: number, slot: LocalAmount[], network: number): LocalAmount | null {
    for (const alt of slot) {
      if (s.blocked.has(blockKey(network, s.type[b]!, alt.good))) continue;
      if (s.buffer[b]![alt.local]! >= alt.amount) return alt;
    }
    return null;
  }

  function pickAll(
    s: ProductionState,
    b: number,
    slots: LocalAmount[][],
    network: number,
  ): LocalAmount[] | null {
    const picked: LocalAmount[] = [];
    for (const slot of slots) {
      const alt = pick(s, b, slot, network);
      if (!alt) return null;
      picked.push(alt);
    }
    return picked;
  }

  /** The people a building feeds: its workers and its own porters. */
  const crewOf = (s: ProductionState, b: number) => s.workers[b]! + s.station[b]!;

  /** Are building b's workers without food? */
  function isHungry(s: ProductionState, b: number, ctx: Ctx): boolean {
    if (!ctx.config.everyoneEats) return s.status[b] === Status.WaitingForFood;
    // A save from before everyone ate keeps its own building data: those without rations never go hungry.
    if (!s.tables.buildings[s.type[b]!]!.rations || s.built[b]! >= 0) return false;
    return crewOf(s, b) > 0 && s.fedTicks[b]! <= 0;
  }

  /**
   * Say when a building's people go hungry or eat again. Compared with what was
   * last said: workers may also leave between two ticks, and take their hunger along.
   */
  function tellHunger(s: ProductionState, b: number, hungry: boolean, ctx: Ctx): void {
    if (hungry === (s.hungry?.has(b) ?? false)) return;
    if (hungry) (s.hungry ??= new Set()).add(b);
    else s.hungry!.delete(b);
    ctx.emit('workforce/hungry', { site: s.site[b]!, hungry });
  }

  /** Everyone eats: a tick's worth of food for the building's people, whether or not there is work. */
  function feedCrew(s: ProductionState, b: number, network: number, ctx: Ctx): void {
    const crew = crewOf(s, b);
    if (crew === 0) return;
    s.fedTicks[b]! -= crew;
    while (s.fedTicks[b]! <= 0 && eat(s, b, network, ctx));
    if (s.fedTicks[b]! < 0) s.fedTicks[b] = 0;
  }

  /** Eat the best meal at or below the cap. False if there is nothing to eat. */
  function eat(s: ProductionState, b: number, network: number, ctx: Ctx): boolean {
    const meals = s.tables.buildings[s.type[b]!]!.meals;
    for (let tier = Math.min(capOf(s, b, network, ctx), meals.length - 1); tier >= 0; tier--) {
      const picked = pickAll(s, b, meals[tier]!, network);
      if (!picked) continue;
      for (const alt of picked) consume(s, b, alt.local, alt.amount);
      s.fedTicks[b]! += ctx.config.mealTicks;
      s.fedTier[b] = tier;
      return true;
    }
    return false;
  }

  /** The map resources a building works, and where: nothing without workers wanted or with the recipe switched off. */
  function worksOf(
    s: ProductionState,
    b: number,
  ): { works?: { resource: string; col: number; row: number }[] } {
    if (s.workersWanted[b] === 0) return {};
    const { col, row } = s.areas?.get(b) ?? { col: s.col[b]!, row: s.row[b]! };
    const works = s.tables.buildings[s.type[b]!]!.recipes.flatMap((r, i) =>
      r.resource && !recipeOff(s, b, i) ? [{ resource: r.resource, col, row }] : [],
    );
    return works.length > 0 ? { works } : {};
  }

  function recipeOff(s: ProductionState, b: number, r: number): boolean {
    return ((s.recipesOff?.get(b) ?? 0) & (1 << r)) !== 0;
  }

  /**
   * A recipe's slots without the alternatives that must wait: those used only
   * while a good is at its Max, unless the building's recipe for that good is
   * switched off. Returns the slots themselves when nothing waits.
   */
  function usableSlots(
    s: ProductionState,
    b: number,
    slots: LocalAmount[][],
    net: NetworkService,
    network: number,
  ): LocalAmount[][] {
    if (!slots.some((slot) => slot.some((a) => a.onlyAtMax))) return slots;
    const type = s.tables.buildings[s.type[b]!]!;
    const free = (good: string): boolean => {
      const r = type.recipes.findIndex((x) => x.outputs[0]?.good === good);
      if (r >= 0 && recipeOff(s, b, r)) return true;
      const local = type.doorstepGoods.indexOf(good);
      const waiting = local >= 0 ? s.doorstep[b]![local]! : 0;
      return net.stock(network, good) + waiting >= net.target(network, good);
    };
    return slots.map((slot) => slot.filter((a) => !a.onlyAtMax || free(a.onlyAtMax)));
  }

  function atMax(
    s: ProductionState,
    b: number,
    net: NetworkService,
    network: number,
    good: LocalAmount,
  ): boolean {
    const waiting = s.doorstep[b]![good.local]!;
    return net.stock(network, good.good) + waiting >= net.target(network, good.good);
  }

  /**
   * The doorstep is full: a worker carries a unit of the good piled highest
   * (ties: the first) into a store nearby, if the network offers one. True if
   * someone went; work waits until they are back.
   */
  function carryOut(s: ProductionState, b: number, ctx: Ctx): boolean {
    const net = ctx.service('network');
    if (!ctx.config.dropIn || !net.dropIn) return false;
    const goods = s.tables.buildings[s.type[b]!]!.doorstepGoods;
    const order = goods
      .map((good, local) => ({ good, n: s.doorstep[b]![local]! }))
      .filter((x) => x.n > 0)
      .sort((x, y) => y.n - x.n);
    for (const { good } of order) {
      const ticks = net.dropIn(s.site[b]!, good);
      if (ticks <= 0) continue;
      const away = (s.away ??= []);
      while (away.length < s.type.length) away.push(0);
      away[b] = ticks;
      return true;
    }
    return false;
  }

  /** Food at work: false while building b's workers do nothing for want of it. */
  function mayWork(s: ProductionState, b: number, network: number, ctx: Ctx): boolean {
    if (!s.tables.buildings[s.type[b]!]!.rations || s.fedTicks[b]! > 0) return true;
    if (!ctx.config.everyoneEats) return eat(s, b, network, ctx);
    return ctx.service('workforce').efficiency(s.site[b]!, s.col[b]!, s.row[b]!) > 0;
  }

  /** Try to start a cycle. Returns the status to show. */
  function tryStart(s: ProductionState, b: number, network: number, ctx: Ctx): Status {
    const type = s.tables.buildings[s.type[b]!]!;
    const net = ctx.service('network');
    const season = ctx.service('time').date().seasonName;
    let total = 0;
    for (const n of s.doorstep[b]!) total += n;
    if (total >= (type.doorstep ?? ctx.config.doorstepLimit) + extBonus(s, b, ctx.config, 'doorstepBonus'))
      return carryOut(s, b, ctx) ? Status.CarryingOut : Status.DoorstepFull;

    const at = workTile(s, b);
    let reason: Status = Status.AtMax;
    for (let r = 0; r < type.recipes.length; r++) {
      const recipe = type.recipes[r]!;
      if (recipeOff(s, b, r)) continue;
      let why: Status | null = null;
      if (recipe.season && recipe.season !== season) why = Status.OutOfSeason;
      else if (recipe.outputs.length > 0 && atMax(s, b, net, network, recipe.outputs[0]!)) why = Status.AtMax;
      else if (recipe.resource && !ctx.service('resources').canWork(recipe.resource, at.col, at.row))
        why = Status.NoResource;
      if (why !== null) {
        if (reason === Status.AtMax) reason = why;
        continue;
      }
      const picked = pickAll(s, b, usableSlots(s, b, recipe.slots, net, network), network);
      if (!picked) {
        if (reason === Status.AtMax) reason = Status.WaitingForInputs;
        continue;
      }
      if (!mayWork(s, b, network, ctx)) return Status.WaitingForFood;
      // Better gear: pay a share of each input, carrying the part below a unit to the next cycle.
      const pay = 100 - Math.min(100, extBonus(s, b, ctx.config, 'inputSavePercent'));
      for (const alt of picked) {
        if (pay === 100) {
          consume(s, b, alt.local, alt.amount);
          continue;
        }
        const owed = s.saved[b]![alt.local]! + alt.amount * pay;
        const units = Math.floor(owed / 100);
        s.saved[b]![alt.local] = owed - units * 100;
        if (units > 0) consume(s, b, alt.local, units);
      }
      if (recipe.resource) ctx.service('resources').take(recipe.resource, at.col, at.row);
      s.recipe[b] = r;
      s.progress[b] = 0;
      return Status.Working;
    }
    return reason;
  }

  /** Wear the tools in use: the best ones held go to the workers first. */
  function wearTools(
    s: ProductionState,
    b: number,
    type: CompiledBuilding,
    effective: number,
    ctx: Ctx,
  ): void {
    let users = effective;
    const wear = s.toolWear[b]!;
    for (let k = 0; k < type.toolLocals.length && users > 0; k++) {
      const local = type.toolLocals[k]!;
      const n = Math.min(users, s.buffer[b]![local]!);
      if (n === 0) continue;
      users -= n;
      const life = toolLife(ctx.config, k);
      wear[k]! += n;
      while (wear[k]! >= life && s.buffer[b]![local]! > 0) {
        wear[k]! -= life;
        consume(s, b, local, 1);
      }
    }
  }

  /** Advance the current cycle. Returns the status to show. */
  function work(s: ProductionState, b: number, network: number, effective: number, ctx: Ctx): Status {
    const type = s.tables.buildings[s.type[b]!]!;
    if (!mayWork(s, b, network, ctx)) return Status.WaitingForFood;
    const bonus = type.rations && s.fedTicks[b]! > 0 ? (s.tables.tierBonus[s.fedTier[b]!] ?? 0) : 0;
    const speed = ctx.service('workforce').efficiency(s.site[b]!, s.col[b]!, s.row[b]!);
    s.progress[b]! += Math.floor((effective * (100 + bonus) * speed) / 100);
    if (type.rations && !ctx.config.everyoneEats) s.fedTicks[b]! -= effective;
    if (ctx.config.toolWear) wearTools(s, b, type, effective, ctx);

    const recipe = type.recipes[s.recipe[b]!]!;
    if (s.progress[b]! >= recipe.workTicks * 100) {
      const net = ctx.service('network');
      // What grows in one season only bears less in a bad one.
      const share = recipe.season ? ctx.service('seasons').harvestPercent(recipe.season) : 100;
      for (const out of [...recipe.outputs, ...recipe.byproducts]) {
        const amount = Math.floor((out.amount * share) / 100);
        if (amount === 0) continue;
        s.doorstep[b]![out.local]! += amount;
        net.offer(s.site[b]!, out.good, amount);
        record(s, b, out.local, amount);
      }
      s.recipe[b] = -1;
      s.progress[b] = 0;
      ctx.emit('production/produced', { building: b, recipe: recipe.id });
    }
    return Status.Working;
  }

  /** Does a finished, staffed building of the network make a good? */
  function isMade(s: ProductionState, network: number, good: string, ctx: Ctx): boolean {
    for (let b = 0; b < s.type.length; b++) {
      if (s.type[b] === REMOVED || s.built[b]! >= 0 || s.workersWanted[b] === 0) continue;
      const makes = s.tables.buildings[s.type[b]!]!.recipes.some(
        (r, i) => !recipeOff(s, b, i) && [...r.outputs, ...r.byproducts].some((o) => o.good === good),
      );
      if (makes && ctx.service('network').networkOf(s.site[b]!) === network) return true;
    }
    return false;
  }

  /** Units of a tool a porter is bringing to building b right now. */
  function toolsComing(
    s: ProductionState,
    b: number,
    local: number,
    good: string,
    net: NetworkService,
  ): number {
    const asked = s.outstanding[b]![local]!;
    return asked === 0 ? 0 : Math.max(0, asked - (net.waiting?.(s.site[b]!, good) ?? asked));
  }

  /** Units of a good in stock that no site served before building b (`spare`: no other site at all) asked for. */
  function unclaimed(
    s: ProductionState,
    b: number,
    network: number,
    good: string,
    net: NetworkService,
    spare = false,
  ): number {
    const stock = net.stock(network, good);
    return stock <= 0 ? 0 : Math.max(0, stock - (net.before?.(s.site[b]!, good, spare) ?? 0));
  }

  /**
   * The tool (as buffer index) building b should ask for before the one in use
   * breaks: the best kind the network has to spare. -1 = none, because nothing
   * is worn enough, a worker is still short, or a tool is already spare or coming.
   */
  function nextTool(s: ProductionState, b: number, network: number, ctx: Ctx): number {
    const percent = ctx.config.nextToolPercent;
    if (percent <= 0 || !ctx.config.toolWear) return -1;
    const type = s.tables.buildings[s.type[b]!]!;
    const buffer = s.buffer[b]!;
    if (toolsHeld(buffer, type) !== s.workers[b]!) return -1;
    const worn = type.toolLocals.some(
      (local, k) =>
        buffer[local]! > 0 && s.toolWear[b]![k]! * 100 >= toolLife(ctx.config, k) * (100 - percent),
    );
    if (!worn) return -1;
    const net = ctx.service('network');
    const goodOf = (local: number) => type.bufferGoods[local]!;
    if (type.toolLocals.some((local) => toolsComing(s, b, local, goodOf(local), net) > 0)) return -1;
    for (let k = 0; k < type.toolLocals.length; k++) {
      const local = type.toolLocals[k]!;
      if (k > 0 && s.blocked.has(blockKey(network, s.type[b]!, goodOf(local)))) continue;
      if (unclaimed(s, b, network, goodOf(local), net, true) <= ctx.config.nextToolReserve) continue;
      // One already asked for is on its turn.
      return s.outstanding[b]![local]! > 0 ? -1 : local;
    }
    return -1;
  }

  /** Ask the network to top up the input buffer. */
  function refreshRequests(s: ProductionState, b: number, network: number, ctx: Ctx): void {
    const type = s.tables.buildings[s.type[b]!]!;
    const net = ctx.service('network');
    const workers = s.workers[b]!;
    if (workers === 0) return;
    const eaters = ctx.config.everyoneEats ? crewOf(s, b) : workers;
    const target = new Array<number>(type.bufferGoods.length).fill(0);
    const season = ctx.service('time').date().seasonName;

    /** With no full cycle's worth of any alternative: the only one the network makes, else the only one it has. */
    const onlyOne = (alts: LocalAmount[]): LocalAmount | undefined => {
      const made = alts.filter((a) => isMade(s, network, a.good, ctx));
      if (made.length > 0) return made.length === 1 ? made[0] : undefined;
      const had = alts.filter((a) => s.buffer[b]![a.local]! + net.stock(network, a.good) > 0);
      return had.length === 1 ? had[0] : undefined;
    };
    const want = (slot: LocalAmount[], units: number, input = false) => {
      const alts = slot.filter((a) => !s.blocked.has(blockKey(network, s.type[b]!, a.good)));
      let chosen: LocalAmount | null = null;
      for (const alt of alts) {
        // An alternative counts only if a full cycle's worth is in reach: a
        // leftover unit in the buffer must not hold out for more that isn't coming.
        const have = s.buffer[b]![alt.local]!;
        if (have >= alt.amount || net.stock(network, alt.good) >= alt.amount - have) {
          chosen = alt;
          break;
        }
      }
      chosen ??= (input && alts.length > 1 ? onlyOne(alts) : undefined) ?? alts[0] ?? null;
      if (chosen) target[chosen.local] = Math.max(target[chosen.local]!, chosen.amount * units);
    };

    type.recipes.forEach((recipe, r) => {
      if (recipeOff(s, b, r)) return;
      if (recipe.season && recipe.season !== season) return;
      if (recipe.outputs.length > 0 && atMax(s, b, net, network, recipe.outputs[0]!)) return;
      const cycles = ctx.config.bufferCycles + extBonus(s, b, ctx.config, 'bufferBonus');
      for (const slot of usableSlots(s, b, recipe.slots, net, network)) {
        if (slot.length > 0) want(slot, cycles * workers, true);
      }
    });
    if (type.rations && type.meals.length > 0) {
      const cap = Math.min(capOf(s, b, network, ctx), type.meals.length - 1);
      if (cap >= 0) for (const slot of type.meals[cap]!) want(slot, eaters);
    }
    // One tool per worker, the best the network has: a fallback is asked for
    // only for workers that no better tool covers: one in the building, on its
    // way here, or in stock and not wanted by a site that comes before this one.
    let short = workers;
    for (let k = 0; k < type.toolLocals.length && short > 0; k++) {
      const local = type.toolLocals[k]!;
      const good = type.bufferGoods[local]!;
      if (k > 0 && s.blocked.has(blockKey(network, s.type[b]!, good))) continue;
      target[local] = short;
      short -= Math.min(short, s.buffer[b]![local]! + toolsComing(s, b, local, good, net));
      if (short > 0) short -= Math.min(short, unclaimed(s, b, network, good, net));
    }
    const next = nextTool(s, b, network, ctx);
    if (next >= 0) target[next] = Math.max(target[next]!, s.buffer[b]![next]! + 1);

    for (let local = 0; local < target.length; local++) {
      const ask = target[local]! - s.buffer[b]![local]! - s.outstanding[b]![local]!;
      if (ask > 0) {
        net.request(s.site[b]!, type.bufferGoods[local]!, ask);
        s.outstanding[b]![local]! += ask;
      }
    }
  }

  /** One construction site's tick: claim a builder, build as far as the goods delivered allow. */
  function tickSite(s: ProductionState, b: number, network: number, ctx: Ctx): void {
    s.status[b] = Status.UnderConstruction;
    const cost = buildCostOf(s.tables.buildings[s.type[b]!]!, ctx.config);
    const work = { built: s.built, builders: s.builders, need: s.buildNeed };
    if (!advanceSite(work, b, s.site[b]!, s.col[b]!, s.row[b]!, cost, network, ctx)) return;
    s.status[b] = Status.NoWorkers;
    const tools = s.tables.buildings[s.type[b]!]!.toolLocals.length > 0;
    ctx.emit('production/built', { building: b, site: s.site[b]!, ...(tools ? { tools } : {}) });
  }

  /** Another module's site: built like a building, then handed back with 'construction/finished'. */
  function tickForeignSite(s: ProductionState, c: number, ctx: Ctx): void {
    const site = s.cSite[c]!;
    const network = ctx.service('network').networkOf(site);
    const cost = siteCostOf(s.cKind[c]!, ctx.config);
    const work = { built: s.cBuilt, builders: s.cBuilders, need: s.cNeed };
    if (!advanceSite(work, c, site, s.cCol[c]!, s.cRow[c]!, cost, network, ctx)) return;
    s.cSite[c] = -1;
    s.bySiteC.delete(site);
    ctx.emit('construction/finished', { site });
  }

  function tickBuilding(s: ProductionState, b: number, ctx: Ctx): void {
    if (s.lost?.includes(s.site[b]!)) {
      s.status[b] = Status.LandLost;
      return;
    }
    const type = s.tables.buildings[s.type[b]!]!;
    const network = ctx.service('network').networkOf(s.site[b]!);
    if (s.built[b]! >= 0) {
      tickSite(s, b, network, ctx);
      return;
    }
    const refresh = (ctx.tick + b) % ctx.config.refreshTicks === 0;
    if (s.extType[b]! >= 0) tickExtension(s, b, network, ctx);

    if (refresh && s.workers[b]! < s.workersWanted[b]!) {
      s.workers[b]! += ctx.service('workforce').claim(s.site[b]!, s.workersWanted[b]! - s.workers[b]!);
    }
    if (refresh) staffStation(s, b, network, ctx);
    if (ctx.config.everyoneEats && type.rations) {
      if (refresh && crewOf(s, b) > 0) ctx.service('workforce').feedsWorkers?.(s.site[b]!);
      feedCrew(s, b, network, ctx);
    }
    if (refresh && type.builders) ctx.service('workforce').keepBuilders?.(s.site[b]!, s.workers[b]!);
    if (network < 0) {
      s.status[b] = Status.NoNetwork;
      return;
    }
    if (refresh) refreshRequests(s, b, network, ctx);

    let effective = s.workers[b]!;
    if (type.toolLocals.length > 0) effective = Math.min(effective, toolsHeld(s.buffer[b]!, type));
    if (s.workers[b] === 0) {
      s.status[b] = Status.NoWorkers;
      return;
    }
    if (effective === 0) {
      s.status[b] = Status.NoTools;
      return;
    }
    if (type.builders) {
      s.status[b] = Status.Ready;
      return;
    }
    // A worker is out carrying goods into a store: the rest wait for them.
    if ((s.away?.[b] ?? 0) > 0) {
      s.away![b]!--;
      s.status[b] = Status.CarryingOut;
      return;
    }
    if (s.recipe[b]! < 0) {
      const status = tryStart(s, b, network, ctx);
      s.status[b] = status;
      if (status !== Status.Working) return;
    }
    s.status[b] = work(s, b, network, effective, ctx);
  }

  /** Everyone at building b goes home: its workers, its own porters and the builders. */
  function sendHome(s: ProductionState, b: number, ctx: Ctx): void {
    const network = ctx.service('network');
    const workforce = ctx.service('workforce');
    const site = s.site[b]!;
    if (s.tables.buildings[s.type[b]!]!.builders) workforce.keepBuilders?.(site, 0);
    releaseBuilders(workforce, site, s.builders[b]! + s.extBuilders[b]!);
    workforce.release(site, s.workers[b]! + s.station[b]!);
    if (s.station[b]! > 0) network.stationPorters?.(site, 0);
    s.workers[b] = 0;
    s.station[b] = 0;
    s.builders[b] = 0;
    s.extBuilders[b] = 0;
  }

  /**
   * The building goes. refundPercent of its cost and the goods waiting on its
   * doorstep stay as a pile (when the network can keep one); a ruin also
   * leaves what was inside it, and one that was wrecked leaves nothing.
   */
  function removeBuilding(
    s: ProductionState,
    b: number,
    ctx: Ctx,
    how: 'torn down' | 'ruin' | 'wrecked',
  ): void {
    tellHunger(s, b, false, ctx);
    const network = ctx.service('network');
    const def = s.tables.buildings[s.type[b]!]!;
    const site = s.site[b]!;
    sendHome(s, b, ctx);
    if (network.abandon && how !== 'wrecked') {
      const cost = buildCostOf(def, ctx.config).goods;
      if (s.built[b]! < 0) refund(cost, ctx.config, site, network);
      if (how === 'ruin') {
        if (s.built[b]! >= 0) offerDelivered(cost, s.buildNeed[b]!, site, network);
        def.bufferGoods.forEach((good, i) => network.offer(site, good, s.buffer[b]![i]!));
        if (s.extType[b]! >= 0)
          offerDelivered(ctx.config.extensions[s.extType[b]!]!.cost, s.extNeed[b]!, site, network);
      }
      network.abandon(site);
    } else network.removeSite(site);
    claimResources(def, s.col[b]!, s.row[b]!, false, ctx.service('resources'));
    s.lost = s.lost?.filter((x) => x !== site);
    s.bySite.delete(site);
    s.areas?.delete(b);
    s.recipesOff?.delete(b);
    s.type[b] = REMOVED;
    s.workersWanted[b] = 0;
    s.buffer[b] = [];
    s.outstanding[b] = [];
    s.doorstep[b] = [];
    s.batches[b] = [];
    s.buildNeed[b] = [];
    s.ext[b] = [];
    s.extType[b] = -1;
    s.extBuilt[b] = -1;
    s.extNeed[b] = [];
    s.saved[b] = [];
  }

  /** Another module's construction site stops being one: its builders go home. */
  function closeSite(s: ProductionState, c: number, ctx: Ctx): void {
    const site = s.cSite[c]!;
    releaseBuilders(ctx.service('workforce'), site, s.cBuilders[c]!);
    s.cBuilders[c] = 0;
    s.cSite[c] = -1;
    s.bySiteC.delete(site);
    s.lost = s.lost?.filter((x) => x !== site);
    ctx.emit('construction/cancel', { site });
  }

  /** The building or construction site on a tile, or null: whose land was lost or won back. */
  function standingAt(s: ProductionState, col: number, row: number): { b: number; c: number } | null {
    for (let b = 0; b < s.type.length; b++)
      if (s.type[b] !== REMOVED && s.col[b] === col && s.row[b] === row) return { b, c: -1 };
    for (let c = 0; c < s.cSite.length; c++)
      if (s.cSite[c]! >= 0 && s.cCol[c] === col && s.cRow[c] === row) return { b: -1, c };
    return null;
  }

  /** Say so if everyone at work has a tool. */
  function tellEquipped(s: ProductionState, b: number, ctx: Ctx): void {
    const type = s.tables.buildings[s.type[b]!]!;
    if (type.toolLocals.length === 0 || s.built[b]! >= 0 || s.workers[b] === 0) return;
    if (toolsHeld(s.buffer[b]!, type) >= s.workers[b]!) ctx.emit('production/equipped', { site: s.site[b]! });
  }

  function setWorkers(s: ProductionState, b: number, count: number, ctx: Ctx): void {
    const max = maxWorkersOf(s, b, ctx.config);
    s.workersWanted[b] = Math.max(0, Math.min(count, max));
    if (s.workers[b]! > s.workersWanted[b]!) {
      ctx.service('workforce').release(s.site[b]!, s.workers[b]! - s.workersWanted[b]!);
      s.workers[b] = s.workersWanted[b]!;
      tellEquipped(s, b, ctx);
    }
  }

  /**
   * Add or take away an extension's effects. A building at its max workers
   * keeps hiring up to the new max; one above a lower max lets the rest go.
   */
  function changeExtensions(s: ProductionState, b: number, ctx: Ctx, change: () => void): void {
    const wasMax = s.workersWanted[b] === maxWorkersOf(s, b, ctx.config);
    change();
    const max = maxWorkersOf(s, b, ctx.config);
    setWorkers(s, b, wasMax ? max : Math.min(s.workersWanted[b]!, max), ctx);
    // Fewer porters wanted: those over go back to the pool now.
    const want = extBonus(s, b, ctx.config, 'porters');
    if (s.station[b]! > want) {
      ctx.service('workforce').release(s.site[b]!, s.station[b]! - want);
      s.station[b] = want;
      ctx.service('network').stationPorters?.(s.site[b]!, want);
    }
  }

  /** Hire the building's own porters (porter station) from the pool, and tell the network. */
  function staffStation(s: ProductionState, b: number, network: number, ctx: Ctx): void {
    const net = ctx.service('network');
    if (!net.stationPorters || network < 0) return;
    const want = extBonus(s, b, ctx.config, 'porters');
    if (s.station[b]! >= want) return;
    const got = ctx.service('workforce').claim(s.site[b]!, want - s.station[b]!);
    if (got === 0) return;
    s.station[b]! += got;
    net.stationPorters(s.site[b]!, s.station[b]!);
  }

  /** One tick of work on the extension being built; once done it takes effect. */
  function tickExtension(s: ProductionState, b: number, network: number, ctx: Ctx): void {
    const e = s.extType[b]!;
    const type = ctx.config.extensions[e]!;
    const work = { built: s.extBuilt, builders: s.extBuilders, need: s.extNeed };
    const cost = { goods: type.cost, ticks: Math.max(1, type.ticks) };
    if (!advanceSite(work, b, s.site[b]!, s.col[b]!, s.row[b]!, cost, network, ctx)) return;
    s.extType[b] = -1;
    changeExtensions(s, b, ctx, () => s.ext[b]!.push(e));
    ctx.emit('production/extended', { building: b, extension: type.id });
  }

  /**
   * Stop the extension being built. What has come goes back out as a pile;
   * what nobody is bringing yet is no longer asked for.
   */
  function cancelExtension(s: ProductionState, b: number, ctx: Ctx): void {
    const e = s.extType[b]!;
    if (e < 0) return;
    const def = s.tables.buildings[s.type[b]!]!;
    const net = ctx.service('network');
    const need = s.extNeed[b]!;
    ctx.config.extensions[e]!.cost.forEach((c, i) => {
      giveBack(s, b, c.good, c.amount - need[i]!, net);
      if (def.bufferGoods.includes(c.good)) return;
      net.withdraw?.(s.site[b]!, c.good, need[i]!);
    });
    releaseBuilders(ctx.service('workforce'), s.site[b]!, s.extBuilders[b]!);
    s.extType[b] = -1;
    s.extBuilt[b] = -1;
    s.extBuilders[b] = 0;
    s.extNeed[b] = [];
  }

  function goodsAt(s: ProductionState, site: number): number | undefined {
    const b = s.bySite.get(site);
    return b !== undefined && s.type[b] !== REMOVED ? b : undefined;
  }

  return defineModule<ProductionState, ProductionConfig>({
    id: 'production',
    needs: ['time', 'seasons', 'world', 'resources', 'workforce', 'network'],
    provides: ['meals', 'workplaces'],
    defaults: PRODUCTION_DEFAULTS,

    provide: (s, ctx) => ({
      meals: {
        fedAtLeast(tier) {
          const t = s.tables.tierIds.indexOf(tier);
          const net = ctx.service('network');
          const by = new Map<number, { network: number; workplaces: number; fed: number }>();
          for (let b = 0; b < s.type.length; b++) {
            if (s.type[b] === REMOVED || s.built[b] !== -1 || s.workers[b] === 0) continue;
            if (!s.tables.buildings[s.type[b]!]!.rations) continue;
            const network = net.networkOf(s.site[b]!);
            if (network < 0) continue;
            const row = by.get(network) ?? { network, workplaces: 0, fed: 0 };
            row.workplaces++;
            if (t >= 0 && s.fedTicks[b]! > 0 && s.fedTier[b]! >= t) row.fed++;
            by.set(network, row);
          }
          return [...by.values()].sort((a, b) => a.network - b.network);
        },
      },
      workplaces: {
        standing: () =>
          s.type.flatMap((t, b) =>
            t === REMOVED || s.built[b] !== -1
              ? []
              : [{ type: s.tables.buildings[t]!.id, col: s.col[b]!, row: s.row[b]!, ...worksOf(s, b) }],
          ),
      } satisfies WorkplaceService,
    }),

    init(ctx) {
      const { issues } = validateProduction(data, { maxChainSteps: ctx.config.maxChainSteps });
      const errors = issues.filter((i) => i.level === 'error');
      if (errors.length > 0) {
        throw new Error(
          `Production data has errors:\n${errors.map((e) => `  ${e.kind} "${e.id}": ${e.message}`).join('\n')}`,
        );
      }
      const { toolGood, defaultRationCap } = ctx.config;
      if (toolGood && !goodIndex.has(toolGood)) throw new Error(`toolGood "${toolGood}" is not a good`);
      const toolGoods = toolGoodsOf(ctx.config);
      for (const t of ctx.config.fallbackTools) {
        if (!goodIndex.has(t.good)) throw new Error(`fallbackTools: "${t.good}" is not a good`);
        if (!isInt(t.lifeTicks) || t.lifeTicks < 1)
          throw new Error(`fallbackTools: "${t.good}" needs lifeTicks of 1 or more`);
      }
      if (new Set(toolGoods).size !== toolGoods.length)
        throw new Error('fallbackTools: each tool good once, not the toolGood');
      if (data.rationTiers.length > 0 && !data.rationTiers.some((t) => t.id === defaultRationCap)) {
        throw new Error(`defaultRationCap "${defaultRationCap}" is not a ration tier`);
      }
      if (ctx.config.refreshTicks < 1) throw new Error('refreshTicks must be at least 1');
      checkExtensions(ctx.config, goodIndex, data);
      const tables = compileProduction(data, toolGoods, ctx.config.everyoneEats);
      return {
        dataHash,
        tables,
        day: 0,
        type: [],
        col: [],
        row: [],
        site: [],
        workersWanted: [],
        workers: [],
        recipe: [],
        progress: [],
        fedTicks: [],
        fedTier: [],
        toolWear: [],
        status: [],
        rationOverride: [],
        buffer: [],
        outstanding: [],
        doorstep: [],
        batches: [],
        rationCaps: new Map(),
        blocked: new Set(),
        bySite: new Map(),
        built: [],
        builders: [],
        buildNeed: [],
        ext: [],
        extType: [],
        extBuilt: [],
        extBuilders: [],
        extNeed: [],
        saved: [],
        station: [],
        milestones: [],
        cSite: [],
        cKind: [],
        cCol: [],
        cRow: [],
        cBuilt: [],
        cBuilders: [],
        cNeed: [],
        bySiteC: new Map(),
      };
    },

    tick(s, ctx) {
      for (let b = 0; b < s.type.length; b++) {
        if (s.type[b] === REMOVED) continue;
        tickBuilding(s, b, ctx);
        tellHunger(s, b, isHungry(s, b, ctx), ctx);
        const def = s.tables.buildings[s.type[b]!]!;
        record(s, b, def.doorstepGoods.length + def.bufferGoods.length + s.status[b]!, 1);
      }
      for (let c = 0; c < s.cSite.length; c++)
        if (s.cSite[c]! >= 0 && !s.lost?.includes(s.cSite[c]!)) tickForeignSite(s, c, ctx);
    },

    commands: {
      /**
       * { building: type id, col, row } — a construction site (or, with
       * construction off, a finished building) appears. Its goods are asked for
       * at once; once built it starts hiring.
       */
      'production/place'(s, d, ctx) {
        if (!isObj(d) || typeof d['building'] !== 'string' || !isInt(d['col']) || !isInt(d['row'])) return;
        const type = s.tables.buildingIndex.get(d['building']);
        if (type === undefined) return;
        const turn = rotationOf(d);
        if (turn === null) return;
        const def = s.tables.buildings[type]!;
        // No turn given: a mine, quarry or fisher faces what it works.
        const rotation = turn ?? facingResource(def, d['building'], d['col'], d['row'], ctx);
        const world = ctx.service('world');
        if (!world.permitBuild(d['col'], d['row'], 'building', d['building'], rotation)) return;
        const veto = resourceVeto(def, d['col'], d['row'], ctx.service('resources'));
        if (veto !== null) {
          world.rejectBuild(d['col'], d['row'], 'building', veto);
          return;
        }
        const b = s.type.length;
        const site = ctx.service('network').addSite(d['col'], d['row'], rotation);
        claimResources(def, d['col'], d['row'], true, ctx.service('resources'));
        s.type.push(type);
        s.col.push(d['col']);
        s.row.push(d['row']);
        s.site.push(site);
        s.workersWanted.push(def.maxWorkers);
        s.workers.push(0);
        s.recipe.push(-1);
        s.progress.push(0);
        s.fedTicks.push(0);
        s.fedTier.push(-1);
        s.toolWear.push(new Array<number>(def.toolLocals.length).fill(0));
        s.status.push(Status.NoWorkers);
        s.rationOverride.push(-1);
        s.buffer.push(new Array<number>(def.bufferGoods.length).fill(0));
        s.outstanding.push(new Array<number>(def.bufferGoods.length).fill(0));
        s.doorstep.push(new Array<number>(def.doorstepGoods.length).fill(0));
        s.batches.push([]);
        s.bySite.set(site, b);
        if (ctx.config.construction) {
          const cost = buildCostOf(def, ctx.config);
          s.built.push(0);
          s.buildNeed.push(cost.goods.map((c) => c.amount));
          s.status[b] = Status.UnderConstruction;
          const net = ctx.service('network');
          for (const c of cost.goods) net.request(site, c.good, c.amount);
        } else {
          s.built.push(-1);
          s.buildNeed.push([]);
        }
        s.builders.push(0);
        s.ext.push([]);
        s.extType.push(-1);
        s.extBuilt.push(-1);
        s.extBuilders.push(0);
        s.extNeed.push([]);
        s.saved.push(new Array<number>(def.bufferGoods.length).fill(0));
        s.station.push(0);
      },

      /**
       * { site } — remove a house, depot or trade house still being built: its
       * builder goes home, goods delivered to it are lost, and its owner hears
       * 'construction/cancel'.
       */
      'construction/remove'(s, d, ctx) {
        if (!isObj(d) || !isInt(d['site'])) return;
        const site = d['site'];
        const c = s.bySiteC.get(site);
        if (c === undefined) return;
        ctx.service('network').removeSite(site);
        closeSite(s, c, ctx);
      },

      /**
       * { id } — tear a building down. A finished one leaves refundPercent of its
       * cost, and the goods waiting on its doorstep, as a pile for porters (when
       * the network can keep one); goods inside it are lost.
       */
      'production/remove'(s, d, ctx) {
        if (!isObj(d) || !alive(s, d['id'])) return;
        removeBuilding(s, d['id'], ctx, 'torn down');
      },

      /** { id, count } — how many workers should be active, up to the building's max. */
      'production/setWorkers'(s, d, ctx) {
        if (!isObj(d) || !alive(s, d['id']) || !isInt(d['count'])) return;
        setWorkers(s, d['id'], d['count'], ctx);
      },

      /**
       * { id, col, row } — move the middle of a building's work area (where it
       * cuts, plants, digs or fishes) to a tile near it; its own tile puts it
       * back. Ignored when its resource does not allow it or the tile is too far.
       */
      'production/setWorkArea'(s, d, ctx) {
        if (!isObj(d) || !alive(s, d['id']) || !isInt(d['col']) || !isInt(d['row'])) return;
        const b = d['id'];
        const { col, row } = { col: d['col'], row: d['row'] };
        if (col === s.col[b] && row === s.row[b]) {
          s.areas?.delete(b);
          return;
        }
        if (!ctx.service('world').layers.inBounds(col, row)) return;
        const range = areaRangeOf(s.tables.buildings[s.type[b]!]!, ctx.service('resources'));
        const far = hexDistance(offsetToAxial(col, row), offsetToAxial(s.col[b]!, s.row[b]!));
        if (far > range) return;
        (s.areas ??= new Map()).set(b, { col, row });
      },

      /**
       * { id, extension, replace? } — build an extension onto a finished
       * building: porters bring its cost, a builder puts it up, then it takes
       * effect. `replace` names an extension the building has: it goes at once
       * (nothing comes back) and frees its slot for the new one.
       */
      'production/extend'(s, d, ctx) {
        if (!isObj(d) || !alive(s, d['id']) || typeof d['extension'] !== 'string') return;
        const b = d['id'];
        const e = ctx.config.extensions.findIndex((x) => x.id === d['extension']);
        if (e < 0) return;
        const old =
          typeof d['replace'] === 'string'
            ? ctx.config.extensions.findIndex((x) => x.id === d['replace'])
            : -1;
        if (typeof d['replace'] === 'string' && (old < 0 || !s.ext[b]!.includes(old) || old === e)) return;
        // Check as if the old one were gone, and only then take it away.
        const had = s.ext[b]!;
        if (old >= 0) s.ext[b] = had.filter((x) => x !== old);
        const veto = extensionVeto(s, b, e, ctx.config);
        s.ext[b] = had;
        if (veto !== null) return;
        if (old >= 0) changeExtensions(s, b, ctx, () => (s.ext[b] = had.filter((x) => x !== old)));
        const type = ctx.config.extensions[e]!;
        s.extType[b] = e;
        s.extBuilt[b] = 0;
        s.extBuilders[b] = 0;
        s.extNeed[b] = type.cost.map((c) => c.amount);
        const net = ctx.service('network');
        for (const c of type.cost) net.request(s.site[b]!, c.good, c.amount);
      },

      /** { id } — stop the extension being built; what has come goes back out as a pile. */
      'production/cancelExtension'(s, d, ctx) {
        if (!isObj(d) || !alive(s, d['id'])) return;
        cancelExtension(s, d['id'], ctx);
      },

      /** { id, extension } — tear an extension down. Nothing comes back; its slot is free again. */
      'production/removeExtension'(s, d, ctx) {
        if (!isObj(d) || !alive(s, d['id']) || typeof d['extension'] !== 'string') return;
        const b = d['id'];
        const e = ctx.config.extensions.findIndex((x) => x.id === d['extension']);
        if (e < 0 || !s.ext[b]!.includes(e)) return;
        changeExtensions(s, b, ctx, () => (s.ext[b] = s.ext[b]!.filter((x) => x !== e)));
      },

      /**
       * { id, recipe, on } — switch one of a building's recipes on or off,
       * e.g. a sawmill making only planks. The last recipe on stays on (set
       * the workers to 0 to stop a building). A cycle under way finishes.
       */
      'production/setRecipe'(s, d) {
        if (
          !isObj(d) ||
          !alive(s, d['id']) ||
          typeof d['recipe'] !== 'string' ||
          typeof d['on'] !== 'boolean'
        )
          return;
        const b = d['id'];
        const type = s.tables.buildings[s.type[b]!]!;
        const r = type.recipes.findIndex((x) => x.id === d['recipe']);
        if (r < 0 || type.recipes.length > 30) return;
        const old = s.recipesOff?.get(b) ?? 0;
        const mask = d['on'] ? old & ~(1 << r) : old | (1 << r);
        if (mask === (1 << type.recipes.length) - 1) return;
        if (mask === 0) s.recipesOff?.delete(b);
        else (s.recipesOff ??= new Map()).set(b, mask);
      },

      /** { network, building: type id, tier: tier id } — ration cap for a building type in a network. */
      'production/setRationCap'(s, d) {
        if (!isObj(d) || !isInt(d['network']) || d['network'] < 0 || typeof d['building'] !== 'string')
          return;
        const type = s.tables.buildingIndex.get(d['building']);
        const tier = s.tables.tierIds.indexOf(d['tier'] as string);
        if (type === undefined || tier < 0) return;
        s.rationCaps.set(d['network'] * 1024 + type, tier);
      },

      /** { id, tier: tier id or null } — override the cap for one building, or go back to the network's. */
      'production/setBuildingRationCap'(s, d) {
        if (!isObj(d) || !alive(s, d['id'])) return;
        if (d['tier'] === null) {
          s.rationOverride[d['id']] = -1;
          return;
        }
        const tier = s.tables.tierIds.indexOf(d['tier'] as string);
        if (tier >= 0) s.rationOverride[d['id']] = tier;
      },

      /** { network, building: type id, good, blocked } — e.g. "no coal at bakeries here". */
      'production/blockInput'(s, d) {
        if (!isObj(d) || !isInt(d['network']) || d['network'] < 0 || typeof d['building'] !== 'string')
          return;
        const type = s.tables.buildingIndex.get(d['building']);
        const good = d['good'];
        if (type === undefined || typeof good !== 'string' || !goodIndex.has(good)) return;
        const key = blockKey(d['network'], type, good);
        if (d['blocked'] === true) s.blocked.add(key);
        else if (d['blocked'] === false) s.blocked.delete(key);
      },
    },

    console: {
      place: {
        help: 'Place a building (a construction site when construction is on)',
        usage: '<building> <col> <row> [rotation 0..5]',
        command: 'production/place',
        parse: (args) => ({ building: wordArg(args, 0, 'building'), ...placeArgs(args.slice(1)) }),
      },
      'remove-site': {
        help: 'Remove a house, depot or trade house still being built (goods delivered to it are lost)',
        usage: '<site>',
        command: 'construction/remove',
        parse: (args) => (maxArgs(args, 1), { site: intArg(args, 0, 'site') }),
      },
      remove: {
        help: 'Remove a building (its goods are lost)',
        usage: '<id>',
        command: 'production/remove',
        parse: (args) => (maxArgs(args, 1), { id: intArg(args, 0, 'id') }),
      },
      workers: {
        help: 'Set how many workers a building wants',
        usage: '<id> <count>',
        command: 'production/setWorkers',
        parse: (args) => (maxArgs(args, 2), { id: intArg(args, 0, 'id'), count: intArg(args, 1, 'count') }),
      },
      'work-area': {
        help: "Move a gatherer's work area to a tile near it (its own tile puts it back)",
        usage: '<id> <col> <row>',
        command: 'production/setWorkArea',
        parse: (args) => (
          maxArgs(args, 3),
          { id: intArg(args, 0, 'id'), col: intArg(args, 1, 'col'), row: intArg(args, 2, 'row') }
        ),
      },
      extend: {
        help: 'Build an extension onto a building (see `extension-types`); with a third word, replace that one',
        usage: '<id> <extension> [replace]',
        command: 'production/extend',
        parse(args) {
          maxArgs(args, 3);
          return {
            id: intArg(args, 0, 'id'),
            extension: wordArg(args, 1, 'extension'),
            ...(args[2] !== undefined ? { replace: wordArg(args, 2, 'replace') } : {}),
          };
        },
      },
      'cancel-extension': {
        help: 'Stop the extension being built; what has come goes back out as a pile',
        usage: '<id>',
        command: 'production/cancelExtension',
        parse: (args) => (maxArgs(args, 1), { id: intArg(args, 0, 'id') }),
      },
      'remove-extension': {
        help: 'Tear an extension down (nothing comes back)',
        usage: '<id> <extension>',
        command: 'production/removeExtension',
        parse: (args) => (
          maxArgs(args, 2),
          { id: intArg(args, 0, 'id'), extension: wordArg(args, 1, 'extension') }
        ),
      },
      recipe: {
        help: "Switch one of a building's recipes on or off (e.g. a sawmill's planks or firewood)",
        usage: '<id> <recipe> <on|off>',
        command: 'production/setRecipe',
        parse(args) {
          maxArgs(args, 3);
          const flag = wordArg(args, 2, 'on|off');
          if (flag !== 'on' && flag !== 'off') throw new Error('Third argument must be on or off');
          return { id: intArg(args, 0, 'id'), recipe: wordArg(args, 1, 'recipe'), on: flag === 'on' };
        },
      },
      ration: {
        help: 'Ration cap for a building type in a network',
        usage: '<building> <tier> [network=0]',
        command: 'production/setRationCap',
        parse(args) {
          maxArgs(args, 3);
          return {
            building: wordArg(args, 0, 'building'),
            tier: wordArg(args, 1, 'tier'),
            network: intArg(args, 2, 'network', 0),
          };
        },
      },
      'block-input': {
        help: 'Block or unblock an input good for a building type in a network',
        usage: '<building> <good> <on|off> [network=0]',
        command: 'production/blockInput',
        parse(args) {
          maxArgs(args, 4);
          const flag = wordArg(args, 2, 'on|off');
          if (flag !== 'on' && flag !== 'off') throw new Error('Third argument must be on or off');
          return {
            building: wordArg(args, 0, 'building'),
            good: wordArg(args, 1, 'good'),
            blocked: flag === 'on',
            network: intArg(args, 3, 'network', 0),
          };
        },
      },
      'building-ration': {
        help: "Ration cap for one building, or 'network' to use its network's setting again",
        usage: '<id> <tier|network>',
        command: 'production/setBuildingRationCap',
        parse(args) {
          maxArgs(args, 2);
          const tier = wordArg(args, 1, 'tier|network');
          return { id: intArg(args, 0, 'id'), tier: tier === 'network' ? null : tier };
        },
      },
    },

    queries: {
      'can-place': {
        help: 'Whether a building type can be placed on a tile: the build rules, then its resources (a mine needs a known find)',
        usage: '<building> <col> <row> [rotation 0..5]',
        run(s, args, ctx) {
          maxArgs(args, 4);
          const id = wordArg(args, 0, 'building');
          const type = s.tables.buildingIndex.get(id);
          if (type === undefined) throw new Error(`Unknown building "${id}"`);
          const col = intArg(args, 1, 'col');
          const row = intArg(args, 2, 'row');
          const turn = rotationArg(args, 3).rotation;
          const rotation = turn ?? facingResource(s.tables.buildings[type]!, id, col, row, ctx);
          const world = ctx.service('world');
          const reason =
            world.canBuild(col, row, 'building', id, rotation) ??
            resourceVeto(s.tables.buildings[type]!, col, row, ctx.service('resources'));
          // The way it would stand: the player's turn, or the one World picks.
          return {
            building: id,
            col,
            row,
            ok: reason === null,
            reason,
            rotation: world.facingFor(col, row, rotation),
          };
        },
      },
      buildings: {
        help: 'List buildings, optionally of one type',
        usage: '[building]',
        run(s, args, ctx) {
          maxArgs(args, 1);
          const out = [];
          for (let b = 0; b < s.type.length; b++) {
            if (s.type[b] === REMOVED) continue;
            const info = buildingInfo(s, b, ctx.config);
            if (args[0] === undefined || info.type === args[0]) {
              out.push({ ...info, status: STATUS_NAMES[info.status] });
            }
          }
          return out;
        },
      },
      sites: {
        help: 'Houses, depots and trade houses under construction: materials, builders, progress',
        run(s, args, ctx) {
          maxArgs(args, 0);
          const out: SiteSnapshot[] = [];
          for (let c = 0; c < s.cSite.length; c++) if (s.cSite[c]! >= 0) out.push(siteInfo(s, c, ctx.config));
          return out;
        },
      },
      building: {
        help: "One building's full state: buffers, doorstep, food and tools",
        usage: '<id>',
        run(s, args, ctx) {
          maxArgs(args, 1);
          const b = intArg(args, 0, 'id');
          if (!alive(s, b)) throw new Error(`No building ${b}`);
          const def = s.tables.buildings[s.type[b]!]!;
          const info = buildingInfo(s, b, ctx.config);
          return {
            ...info,
            status: STATUS_NAMES[info.status],
            buffer: goodsList(def.bufferGoods, s.buffer[b]!),
            requested: goodsList(def.bufferGoods, s.outstanding[b]!),
            doorstep: goodsList(def.doorstepGoods, s.doorstep[b]!),
            fedTicks: s.fedTicks[b]!,
            rationOverride: s.rationOverride[b]! >= 0 ? s.tables.tierIds[s.rationOverride[b]!]! : null,
            toolWear: goodsList(
              def.toolLocals.map((local) => def.bufferGoods[local]!),
              s.toolWear[b]!,
            ),
          };
        },
      },
      'building-stats': {
        help: `One building's last ${HISTORY_DAYS} days, oldest first, today last: units made and used, ticks in each status`,
        usage: '<id>',
        run(s, args) {
          maxArgs(args, 1);
          const b = intArg(args, 0, 'id');
          if (!alive(s, b)) throw new Error(`No building ${b}`);
          const def = s.tables.buildings[s.type[b]!]!;
          const days = s.history?.[b];
          const count = Math.min(HISTORY_DAYS, s.day + 1);
          const stride = def.doorstepGoods.length + def.bufferGoods.length + STATUS_COUNT;
          // Day by day, oldest first, for one offset into the slot.
          const series = (offset: number) => {
            const out: number[] = [];
            for (let day = s.day - count + 1; day <= s.day; day++)
              out.push(days?.[(day % HISTORY_DAYS) * stride + offset] ?? 0);
            return out;
          };
          const named = (names: readonly string[], base: number) => {
            const out: Record<string, number[]> = {};
            names.forEach((name, i) => {
              const v = series(base + i);
              if (v.some((n) => n > 0)) out[name] = v;
            });
            return out;
          };
          return {
            day: s.day,
            made: named(def.doorstepGoods, 0),
            used: named(def.bufferGoods, def.doorstepGoods.length),
            status: named(
              Object.values(Status).map((v) => STATUS_NAMES[v]),
              def.doorstepGoods.length + def.bufferGoods.length,
            ),
          };
        },
      },
      'build-cost': {
        help: 'What a building type costs to put up: goods and builder-ticks',
        usage: '<building>',
        run(s, args, ctx) {
          maxArgs(args, 1);
          const type = s.tables.buildingIndex.get(wordArg(args, 0, 'building'));
          if (type === undefined) throw new Error(`No building type "${args[0]}"`);
          const cost = buildCostOf(s.tables.buildings[type]!, ctx.config);
          return {
            goods: goodsList(
              cost.goods.map((c) => c.good),
              cost.goods.map((c) => c.amount),
            ),
            ticks: cost.ticks,
          };
        },
      },
      recipes: {
        help: 'Recipes with their inputs (alternatives in preference order), outputs and byproducts',
        usage: '[building]',
        run(_s, args) {
          maxArgs(args, 1);
          const list = (amounts: { good: string; amount: number }[]) =>
            amounts.map((a) => `${a.amount} ${a.good}`).join(', ');
          return data.recipes
            .filter((r) => args[0] === undefined || r.building === args[0])
            .map((r) => ({
              id: r.id,
              building: r.building,
              workTicks: r.workTicks,
              inputs: r.inputs.map((slot) => slot.map((a) => `${a.amount} ${a.good}`).join(' | ')),
              outputs: list(r.outputs),
              ...(r.byproducts.length ? { byproducts: list(r.byproducts) } : {}),
              ...(r.resource ? { resource: r.resource } : {}),
              ...(r.season ? { season: r.season } : {}),
            }));
        },
      },
      'production-settings': {
        help: 'Ration caps and blocked inputs set for a network',
        usage: '[network=0]',
        run(s, args, ctx) {
          maxArgs(args, 1);
          const network = intArg(args, 0, 'network', 0);
          const rationCaps: Record<string, string> = {};
          for (let t = 0; t < s.tables.buildings.length; t++) {
            const def = s.tables.buildings[t]!;
            if (!def.rations) continue;
            const tier = s.rationCaps.get(network * 1024 + t);
            rationCaps[def.id] = tier === undefined ? ctx.config.defaultRationCap : s.tables.tierIds[tier]!;
          }
          const blocked: { building: string; good: string }[] = [];
          for (const k of [...s.blocked].sort((a, b) => a - b)) {
            const pair = Math.floor(k / 4096);
            if (Math.floor(pair / 1024) !== network) continue;
            blocked.push({ building: s.tables.buildings[pair % 1024]!.id, good: goodIds[k % 4096]! });
          }
          return { network, rationCaps, blocked };
        },
      },
      'production-data': {
        help: 'Warnings about the loaded production data, and chain steps per good',
        run(_s, _args, ctx) {
          const { issues, steps } = validateProduction(data, { maxChainSteps: ctx.config.maxChainSteps });
          return {
            issues: issues.map((i) => `${i.level} ${i.kind} ${i.id}: ${i.message}`),
            steps: Object.fromEntries([...steps].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
          };
        },
      },
      'building-types': {
        help: 'Building types the loaded data defines, with their recipes and what they cost to build',
        run: (s, _args, ctx) =>
          s.tables.buildings.map((b) => {
            const cost = buildCostOf(b, ctx.config);
            return {
              id: b.id,
              maxWorkers: b.maxWorkers,
              recipes: b.recipes.map((r) => r.id),
              cost: ctx.config.construction ? cost.goods.map((c) => ({ ...c })) : [],
              buildTicks: ctx.config.construction ? cost.ticks : 0,
              /** Extension slots. */
              slots: slotsOf(b, ctx.config),
              /** A builders' hut: its workers are builders kept ready. */
              ...(b.builders ? { builders: true } : {}),
              /** Extension types it can take, with its own name for each. */
              extensions: ctx.config.extensions
                .filter(
                  (x) =>
                    b.hasInputs || x.inputSavePercent === 0 || x.workers + x.porters + x.doorstepBonus > 0,
                )
                .map((x) => ({
                  id: x.id,
                  name:
                    ctx.config.extensionNames.find((n) => n.building === b.id && n.extension === x.id)
                      ?.name ?? x.name,
                })),
            };
          }),
      },
      'extension-types': {
        help: 'Extension types: what each costs and gives, and the milestone it waits for',
        run: (s, _args, ctx) =>
          ctx.config.extensions.map((x) => {
            const milestone = ctx.config.extensionUnlocks.find((u) => u.extension === x.id)?.milestone ?? '';
            return {
              id: x.id,
              name: x.name,
              cost: x.cost.map((c) => ({ ...c })),
              ticks: x.ticks,
              workers: x.workers,
              porters: x.porters,
              inputSavePercent: x.inputSavePercent,
              doorstepBonus: x.doorstepBonus,
              bufferBonus: x.bufferBonus,
              milestone,
              open: milestone === '' || s.milestones.includes(milestone),
            };
          }),
      },
      'site-costs': {
        help: "What other modules' sites (houses, depots, trade houses) cost to build, by kind",
        run: (_s, _args, ctx) =>
          ctx.config.construction
            ? ctx.config.siteCosts.map((c) => ({
                kind: c.kind,
                cost: c.cost.map((g) => ({ ...g })),
                ticks: c.ticks,
              }))
            : [],
      },
      'production-stats': {
        help: 'Building counts by status',
        stat: true,
        run(s) {
          const byStatus: Record<string, number> = {};
          let total = 0;
          for (let b = 0; b < s.type.length; b++) {
            if (s.type[b] === REMOVED) continue;
            const name = STATUS_NAMES[s.status[b] as Status];
            byStatus[name] = (byStatus[name] ?? 0) + 1;
            total++;
          }
          return { buildings: total, byStatus };
        },
      },
    },

    on: {
      'workforce/leave'(s, { site, count }, ctx) {
        const c = s.bySiteC.get(site);
        if (c !== undefined) {
          s.cBuilders[c] = Math.max(0, s.cBuilders[c]! - count);
          return;
        }
        const b = goodsAt(s, site);
        if (b === undefined) return;
        let left = count;
        const w = Math.min(left, s.workers[b]!);
        s.workers[b]! -= w;
        left -= w;
        const e = Math.min(left, s.extBuilders[b]!);
        s.extBuilders[b]! -= e;
        left -= e;
        const p = Math.min(left, s.station[b]!);
        if (p > 0) {
          s.station[b]! -= p;
          left -= p;
          ctx.service('network').stationPorters?.(site, s.station[b]!);
        }
        s.builders[b] = Math.max(0, s.builders[b]! - left);
      },

      'unlocks/milestone'(s, { name }, ctx) {
        // Only milestones an extension waits for: without any, nothing is kept or hashed.
        if (!ctx.config.extensionUnlocks.some((u) => u.milestone === name) || s.milestones.includes(name))
          return;
        s.milestones.push(name);
        s.milestones.sort();
      },

      'territory/lost'(s, { col, row }, ctx) {
        const at = standingAt(s, col, row);
        if (!at) return;
        if (at.b >= 0) sendHome(s, at.b, ctx);
        else {
          releaseBuilders(ctx.service('workforce'), s.cSite[at.c]!, s.cBuilders[at.c]!);
          s.cBuilders[at.c] = 0;
        }
        const site = at.b >= 0 ? s.site[at.b]! : s.cSite[at.c]!;
        s.lost = [...(s.lost ?? []).filter((x) => x !== site), site].sort((x, y) => x - y);
      },

      'territory/regained'(s, { col, row }) {
        const at = standingAt(s, col, row);
        if (!at) return;
        const site = at.b >= 0 ? s.site[at.b]! : s.cSite[at.c]!;
        s.lost = s.lost?.filter((x) => x !== site);
      },

      'territory/ruined'(s, { col, row }, ctx) {
        const at = standingAt(s, col, row);
        if (!at) return;
        if (at.b >= 0) {
          removeBuilding(s, at.b, ctx, 'ruin');
          return;
        }
        const network = ctx.service('network');
        const site = s.cSite[at.c]!;
        offerDelivered(siteCostOf(s.cKind[at.c]!, ctx.config).goods, s.cNeed[at.c]!, site, network);
        if (network.abandon) network.abandon(site);
        else network.removeSite(site);
        closeSite(s, at.c, ctx);
      },

      'raiders/wrecked'(s, { col, row }, ctx) {
        const at = standingAt(s, col, row);
        if (at && at.b >= 0) removeBuilding(s, at.b, ctx, 'wrecked');
      },

      'construction/demolished'(_s, { site, kind }, ctx) {
        const network = ctx.service('network');
        refund(siteCostOf(kind, ctx.config).goods, ctx.config, site, network);
        if (network.abandon) network.abandon(site);
        else network.removeSite(site);
      },

      'construction/start'(s, { site, kind, col, row }, ctx) {
        if (!isInt(site) || typeof kind !== 'string' || !isInt(col) || !isInt(row)) return;
        if (!ctx.config.construction) {
          ctx.emit('construction/finished', { site });
          return;
        }
        const cost = siteCostOf(kind, ctx.config);
        s.bySiteC.set(site, s.cSite.length);
        s.cSite.push(site);
        s.cKind.push(kind);
        s.cCol.push(col);
        s.cRow.push(row);
        s.cBuilt.push(0);
        s.cBuilders.push(0);
        s.cNeed.push(cost.goods.map((c) => c.amount));
        const net = ctx.service('network');
        for (const c of cost.goods) net.request(site, c.good, c.amount);
      },

      'network/delivered'(s, { site, good, amount }, ctx) {
        const c = s.bySiteC.get(site);
        if (c !== undefined) {
          takeDelivery(s.cNeed[c]!, siteCostOf(s.cKind[c]!, ctx.config).goods, good, amount);
          return;
        }
        const b = goodsAt(s, site);
        if (b === undefined) return;
        const def = s.tables.buildings[s.type[b]!]!;
        if (s.built[b]! >= 0) {
          // A construction site: the goods go into the building.
          takeDelivery(s.buildNeed[b]!, buildCostOf(def, ctx.config).goods, good, amount);
          return;
        }
        let left = amount;
        const need = s.extNeed[b]!;
        if (s.extType[b]! >= 0 && need.length > 0) {
          // Extension goods first. A good the building also works with (planks at
          // a toolsmith) was asked for twice, so the rest still arrive for its buffer.
          const before = need.reduce((a, n) => a + n, 0);
          takeDelivery(need, ctx.config.extensions[s.extType[b]!]!.cost, good, left);
          left -= before - need.reduce((a, n) => a + n, 0);
          if (left === 0) return;
        }
        const local = def.bufferGoods.indexOf(good);
        if (local < 0) {
          // Late goods for a cancelled extension: back out as a pile, not lost.
          giveBack(s, b, good, left, ctx.service('network'));
          return;
        }
        s.buffer[b]![local]! += left;
        s.outstanding[b]![local] = Math.max(0, s.outstanding[b]![local]! - left);
        if (def.toolLocals.includes(local)) tellEquipped(s, b, ctx);
        if (s.tables.spoilDays.has(good)) {
          const batches = s.batches[b]!;
          const n = batches.length;
          if (n > 0 && batches[n - 3] === local && batches[n - 2] === s.day) batches[n - 1]! += left;
          else batches.push(local, s.day, left);
        }
      },

      'network/pickedUp'(s, { site, good, amount }) {
        const b = goodsAt(s, site);
        if (b === undefined) return;
        const local = s.tables.buildings[s.type[b]!]!.doorstepGoods.indexOf(good);
        if (local >= 0) s.doorstep[b]![local] = Math.max(0, s.doorstep[b]![local]! - amount);
      },

      'time/dayStarted'(s, { day }, ctx) {
        s.day = day;
        if (day > 0) ctx.emit('production/dayReport', dayReport(s, day - 1, ctx));
        // A new day's slot starts empty.
        s.history?.forEach((days) => {
          if (!days) return;
          const stride = days.length / HISTORY_DAYS;
          days.fill(0, (day % HISTORY_DAYS) * stride, ((day % HISTORY_DAYS) + 1) * stride);
        });
        if (!ctx.config.spoilage) return;
        const network = ctx.service('network');
        if (ctx.config.storesSpoil) network.spoil?.(s.tables.spoilDays, day);
        for (let b = 0; b < s.type.length; b++) {
          if (s.type[b] === REMOVED) continue;
          const def = s.tables.buildings[s.type[b]!]!;
          const batches = s.batches[b]!;
          for (let i = batches.length - 3; i >= 0; i -= 3) {
            const good = def.bufferGoods[batches[i]!]!;
            if (day - batches[i + 1]! >= s.tables.spoilDays.get(good)!) {
              ctx.emit('network/spoiled', {
                network: network.networkOf(s.site[b]!),
                good,
                amount: batches[i + 2]!,
              });
              s.buffer[b]![batches[i]!]! -= batches[i + 2]!;
              batches.splice(i, 3);
            }
          }
        }
      },
    },

    /**
     * A save from before some goods or buildings were added gets today's data,
     * so the player can build them. If anything it knew has changed since, it
     * keeps the data it was made with: its buildings are laid out by that.
     */
    upgrade(s, ctx) {
      if (s.dataHash === dataHash) return;
      const tables = compileProduction(data, toolGoodsOf(ctx.config), ctx.config.everyoneEats);
      const old = s.tables;
      const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
      const typeNow = old.buildings.map((b) => tables.buildingIndex.get(b.id) ?? -1);
      if (typeNow.some((t, i) => t < 0 || !same(tables.buildings[t], old.buildings[i]))) return;
      if (!same(old.tierIds, tables.tierIds)) return;
      const known = new Set(old.buildings.flatMap((b) => [...b.bufferGoods, ...b.doorstepGoods]));
      const goodsThen = goodIds.filter((g) => known.has(g));
      const pairNow = (pair: number) => pair - (pair % 1024) + typeNow[pair % 1024]!;
      s.type = s.type.map((t) => (t === REMOVED ? t : typeNow[t]!));
      s.rationCaps = new Map([...s.rationCaps].map(([pair, tier]) => [pairNow(pair), tier]));
      s.blocked = new Set(
        [...s.blocked].map(
          (k) => pairNow(Math.floor(k / 4096)) * 4096 + goodIndex.get(goodsThen[k % 4096]!)!,
        ),
      );
      s.tables = tables;
      s.dataHash = dataHash;
    },

    hash(s, h) {
      h.u32(s.dataHash).u32(s.day).u32(s.type.length);
      const ints = (list: number[]) => {
        h.u32(list.length);
        for (const v of list) h.i32(v);
      };
      for (const list of [
        s.type,
        s.col,
        s.row,
        s.site,
        s.workersWanted,
        s.workers,
        s.recipe,
        s.progress,
        s.fedTicks,
        s.fedTier,
        s.status,
        s.rationOverride,
        s.built,
        s.builders,
        s.extType,
        s.extBuilt,
        s.extBuilders,
        s.station,
      ]) {
        ints(list);
      }
      for (let b = 0; b < s.type.length; b++) {
        ints(s.buffer[b]!);
        ints(s.outstanding[b]!);
        ints(s.doorstep[b]!);
        ints(s.batches[b]!);
        ints(s.toolWear[b]!);
        ints(s.buildNeed[b]!);
        ints(s.ext[b]!);
        ints(s.extNeed[b]!);
        ints(s.saved[b]!);
      }
      // Only games where a worker ever carried goods out, so the rest keep their hashes.
      if (s.away?.some((n) => n > 0)) {
        h.string('away');
        ints(s.away);
      }
      // Only games where the player moved a work area.
      if (s.areas && s.areas.size > 0) {
        h.string('areas');
        hashSorted(h, [...s.areas.keys()], (b) =>
          h.i32(b).i32(s.areas!.get(b)!.col).i32(s.areas!.get(b)!.row),
        );
      }
      // Only games where the player switched a recipe off.
      if (s.hungry && s.hungry.size > 0) {
        h.string('hungry');
        hashSorted(h, [...s.hungry], (b) => h.i32(b));
      }
      if (s.recipesOff && s.recipesOff.size > 0) {
        h.string('recipesOff');
        hashSorted(h, [...s.recipesOff.keys()], (b) => h.i32(b).i32(s.recipesOff!.get(b)!));
      }
      // Only games with buildings on lost land.
      if (s.lost && s.lost.length > 0) {
        h.string('lost');
        ints(s.lost);
      }
      h.u32(s.milestones.length);
      for (const m of s.milestones) h.u32(hashString(m));
      hashSorted(h, [...s.rationCaps.keys()], (k) => h.i32(k).i32(s.rationCaps.get(k)!));
      hashSorted(h, [...s.blocked], (k) => h.i32(k));
      for (const list of [s.cSite, s.cCol, s.cRow, s.cBuilt, s.cBuilders]) ints(list);
      for (let c = 0; c < s.cSite.length; c++) {
        h.u32(hashString(s.cKind[c]!));
        ints(s.cNeed[c]!);
      }
    },

    snapshot(s, ctx): ProductionSnapshot {
      const buildings: BuildingSnapshot[] = [];
      for (let b = 0; b < s.type.length; b++)
        if (s.type[b] !== REMOVED) {
          const info = buildingInfo(s, b, ctx.config);
          const left = s.built[b]! < 0 ? digsLeft(s, b, ctx) : null;
          buildings.push(left === null ? info : { ...info, digsLeft: left });
        }
      const sites: SiteSnapshot[] = [];
      for (let c = 0; c < s.cSite.length; c++) if (s.cSite[c]! >= 0) sites.push(siteInfo(s, c, ctx.config));
      const extensionsOpen = ctx.config.extensions
        .filter((x) => {
          const m = ctx.config.extensionUnlocks.find((u) => u.extension === x.id)?.milestone ?? '';
          return m === '' || s.milestones.includes(m);
        })
        .map((x) => x.id);
      return { buildings, extensionsOpen, sites };
    },
  });
}

/** Digs left in reach of a building that works a deposit, or null for any other. */
function digsLeft(s: ProductionState, b: number, ctx: Ctx): number | null {
  const resources = ctx.service('resources');
  const at = s.areas?.get(b) ?? { col: s.col[b]!, row: s.row[b]! };
  for (const r of s.tables.buildings[s.type[b]!]!.recipes) {
    const left = r.resource ? (resources.left?.(r.resource, at.col, at.row) ?? null) : null;
    if (left !== null) return left;
  }
  return null;
}

type Cost = { goods: { good: string; amount: number }[]; ticks: number };

/** Builders go home, the way they were claimed. */
function releaseBuilders(workforce: WorkforceService, site: number, count: number): void {
  if (workforce.releaseBuilders) workforce.releaseBuilders(site, count);
  else workforce.release(site, count);
}

/**
 * One tick of work on a construction site, for buildings and other modules'
 * sites alike. Returns true when the site is finished (its builders are
 * released and `built` is -1).
 */
function advanceSite(
  work: { built: number[]; builders: number[]; need: number[][] },
  i: number,
  site: number,
  col: number,
  row: number,
  cost: Cost,
  network: number,
  ctx: Ctx,
): boolean {
  const total = cost.ticks * 100;
  let units = 0;
  let missing = 0;
  cost.goods.forEach((c, k) => {
    units += c.amount;
    missing += work.need[i]![k]!;
  });
  // Work goes no further than the goods on site allow.
  const cap = units === 0 ? total : Math.floor((total * (units - missing)) / units);
  const workforce = ctx.service('workforce');
  const want = work.built[i]! < cap ? ctx.config.buildersPerSite : 0;
  // Builders with nothing to build until more goods come go back to work elsewhere.
  if (work.builders[i]! > want) {
    releaseBuilders(workforce, site, work.builders[i]! - want);
    work.builders[i] = want;
  }
  if (network >= 0 && (ctx.tick + i) % ctx.config.refreshTicks === 0 && work.builders[i]! < want)
    work.builders[i]! += workforce.claimBuilders
      ? workforce.claimBuilders(site, want - work.builders[i]!)
      : workforce.claim(site, want - work.builders[i]!);
  if (work.builders[i]! === 0) return false;
  const speed = workforce.efficiency(site, col, row);
  work.built[i] = Math.min(cap, work.built[i]! + work.builders[i]! * speed);
  if (work.built[i]! < total) return false;
  releaseBuilders(workforce, site, work.builders[i]!);
  work.builders[i] = 0;
  work.built[i] = -1;
  work.need[i] = [];
  return true;
}

/** refundPercent of a cost, rounded down per good, as a pile at a site. */
function refund(cost: Cost['goods'], config: ProductionConfig, site: number, net: NetworkService): void {
  for (const c of cost) {
    const n = Math.floor((c.amount * config.refundPercent) / 100);
    if (n > 0) net.offer(site, c.good, n);
  }
}

/** What had come of a cost (`need`: units that had not), as a pile at a site. */
function offerDelivered(cost: Cost['goods'], need: number[], site: number, net: NetworkService): void {
  cost.forEach((c, i) => net.offer(site, c.good, c.amount - need[i]!));
}

/** Goods delivered to a site: they count off what it still needs, entry by entry. */
function takeDelivery(need: number[], goods: Cost['goods'], good: string, amount: number): void {
  let left = amount;
  goods.forEach((c, i) => {
    if (c.good !== good || left === 0) return;
    const n = Math.min(left, need[i]!);
    need[i]! -= n;
    left -= n;
  });
}

/** Goods put back on a building's doorstep for porters to carry away. */
function giveBack(s: ProductionState, b: number, good: string, amount: number, net: NetworkService): void {
  if (amount <= 0) return;
  net.offer(s.site[b]!, good, amount);
  // A good the building also makes: count it with its doorstep, as pick-ups will.
  const local = s.tables.buildings[s.type[b]!]!.doorstepGoods.indexOf(good);
  if (local >= 0) s.doorstep[b]![local]! += amount;
}

/** Config errors in the extension lists: unknown goods, buildings or types, repeats. */
function checkExtensions(
  config: ProductionConfig,
  goodIndex: Map<string, number>,
  data: ProductionData,
): void {
  const ids = new Set<string>();
  for (const x of config.extensions) {
    const at = `extensions: "${x.id}"`;
    if (typeof x.id !== 'string' || x.id === '' || ids.has(x.id))
      throw new Error(`${at}: each needs its own id`);
    ids.add(x.id);
    for (const c of x.cost ?? [])
      if (!goodIndex.has(c.good) || !isInt(c.amount) || c.amount < 1)
        throw new Error(`${at}: cost "${c.good}" needs a known good and an amount of 1 or more`);
    for (const key of [
      'ticks',
      'workers',
      'porters',
      'inputSavePercent',
      'doorstepBonus',
      'bufferBonus',
    ] as const)
      if (!isInt(x[key]) || x[key] < 0) throw new Error(`${at}: ${key} must be a whole number, 0 or more`);
    if (x.inputSavePercent > 100) throw new Error(`${at}: inputSavePercent is at most 100`);
  }
  for (const n of config.extensionNames) {
    if (!ids.has(n.extension)) throw new Error(`extensionNames: no extension "${n.extension}"`);
    if (!data.buildings.some((b) => b.id === n.building))
      throw new Error(`extensionNames: no building "${n.building}"`);
  }
  for (const u of config.extensionUnlocks)
    if (!ids.has(u.extension)) throw new Error(`extensionUnlocks: no extension "${u.extension}"`);
}

/** What another module's site costs: `siteCosts` for its kind, or the defaults. */
function siteCostOf(kind: string, config: ProductionConfig): Cost {
  const own = config.siteCosts.find((c) => c.kind === kind);
  if (own && own.ticks > 0) return { goods: own.cost, ticks: own.ticks };
  return { goods: config.defaultBuildCost, ticks: Math.max(1, config.defaultBuildTicks) };
}

function siteInfo(s: ProductionState, c: number, config: ProductionConfig): SiteSnapshot {
  const cost = siteCostOf(s.cKind[c]!, config);
  const materials: Record<string, { have: number; need: number }> = {};
  cost.goods.forEach((g, i) => {
    const m = (materials[g.good] ??= { have: 0, need: 0 });
    m.need += g.amount;
    m.have += g.amount - s.cNeed[c]![i]!;
  });
  return {
    site: s.cSite[c]!,
    kind: s.cKind[c]!,
    col: s.cCol[c]!,
    row: s.cRow[c]!,
    construction: Math.min(99, Math.floor(s.cBuilt[c]! / cost.ticks)),
    builders: s.cBuilders[c]!,
    materials,
  };
}

/**
 * The way a mine, quarry or fisher placed without a turn should stand: its
 * door toward the nearest deposit or water its recipes work, or the nearest
 * direction to that whose door is free. Undefined (World picks the door) when
 * it works no such resource, none is in reach, or no turn is allowed here.
 */
function facingResource(
  def: CompiledBuilding,
  id: string,
  col: number,
  row: number,
  ctx: Ctx,
): number | undefined {
  const resources = ctx.service('resources');
  if (!resources.facing) return undefined;
  let target: { col: number; row: number } | null = null;
  for (const r of def.recipes) if (r.resource && !target) target = resources.facing(r.resource, col, row);
  if (!target) return undefined;
  // Cube coordinates: the direction that points most nearly at the target scores highest.
  const here = offsetToAxial(col, row);
  const there = offsetToAxial(target.col, target.row);
  const [dq, dr] = [there.q - here.q, there.r - here.r];
  const steps = offsetSteps(row);
  const score = (d: number) => {
    const n = offsetToAxial(col + steps[d]![0], row + steps[d]![1]);
    const [q, r] = [n.q - here.q, n.r - here.r];
    return q * dq + r * dr + (q + r) * (dq + dr);
  };
  // Ties go the way World itself prefers a door (front to the camera first).
  const order = [4, 5, 3, 0, 2, 1].sort((a, b) => score(b) - score(a));
  const world = ctx.service('world');
  for (const door of order) {
    const rotation = (door + 2) % 6;
    if (world.canBuild(col, row, 'building', id, rotation) === null) return rotation;
  }
  return undefined;
}

/** What a building type costs to put up: its data, or the config's defaults when the data gives none. */
function buildCostOf(
  def: CompiledBuilding,
  config: ProductionConfig,
): { goods: { good: string; amount: number }[]; ticks: number } {
  if (def.buildTicks > 0) return { goods: def.cost, ticks: def.buildTicks };
  return { goods: config.defaultBuildCost, ticks: Math.max(1, config.defaultBuildTicks) };
}

function buildingInfo(s: ProductionState, b: number, config: ProductionConfig): BuildingSnapshot {
  const def = s.tables.buildings[s.type[b]!]!;
  const recipe = s.recipe[b]! >= 0 ? def.recipes[s.recipe[b]!]! : null;
  let doorstep = 0;
  for (const n of s.doorstep[b]!) doorstep += n;
  const site: Partial<BuildingSnapshot> = {};
  if (s.built[b]! >= 0) {
    const cost = buildCostOf(def, config);
    site.construction = Math.min(99, Math.floor(s.built[b]! / cost.ticks));
    site.builders = s.builders[b]!;
    site.materials = {};
    cost.goods.forEach((c, i) => {
      const m = (site.materials![c.good] ??= { have: 0, need: 0 });
      m.need += c.amount;
      m.have += c.amount - s.buildNeed[b]![i]!;
    });
  }
  if (s.extType[b]! >= 0) {
    const type = config.extensions[s.extType[b]!]!;
    const materials: Record<string, { have: number; need: number }> = {};
    type.cost.forEach((c, i) => {
      const m = (materials[c.good] ??= { have: 0, need: 0 });
      m.need += c.amount;
      m.have += c.amount - s.extNeed[b]![i]!;
    });
    site.extending = {
      extension: type.id,
      construction: Math.min(99, Math.floor(Math.max(0, s.extBuilt[b]!) / Math.max(1, type.ticks))),
      builders: s.extBuilders[b]!,
      materials,
    };
  }
  if (s.station[b]! > 0) site.stationPorters = s.station[b]!;
  if (config.everyoneEats && def.rations && s.built[b]! < 0 && s.fedTicks[b]! <= 0 && s.workers[b]! > 0)
    site.hungry = true;
  const area = s.areas?.get(b);
  if (area) site.area = { ...area };
  const off = s.recipesOff?.get(b) ?? 0;
  if (off) site.recipesOff = def.recipes.filter((_, r) => (off & (1 << r)) !== 0).map((r) => r.id);
  return {
    ...site,
    id: b,
    type: def.id,
    col: s.col[b]!,
    row: s.row[b]!,
    workers: s.workers[b]!,
    workersWanted: s.workersWanted[b]!,
    maxWorkers: maxWorkersOf(s, b, config),
    status: s.status[b] as Status,
    recipe: recipe?.id ?? null,
    percent: recipe ? Math.min(100, Math.floor(s.progress[b]! / recipe.workTicks)) : 0,
    rationTier: s.fedTier[b]! >= 0 ? s.tables.tierIds[s.fedTier[b]!]! : null,
    doorstep,
    extensions: s.ext[b]!.map((e) => config.extensions[e]!.id),
    freeSlots: Math.max(0, slotsOf(def, config) - s.ext[b]!.length - (s.extType[b]! >= 0 ? 1 : 0)),
  };
}

/** Goods by id with their counts, leaving out zeros. */
function goodsList(ids: readonly string[], counts: readonly number[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (let i = 0; i < ids.length; i++) if (counts[i]) out[ids[i]!] = counts[i]!;
  return out;
}

function hashSorted(h: Hasher, keys: number[], each: (key: number) => void): void {
  keys.sort((a, b) => a - b);
  h.u32(keys.length);
  for (const k of keys) each(k);
}
