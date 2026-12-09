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
import type {} from '@game/time';
import { compileProduction, type CompiledBuilding, type CompiledData, type LocalAmount } from './compile';
import { serializeProduction, type ProductionData } from './data';
import type { NetworkService, ResourceService } from './interfaces';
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
  /** Feature switch: goods with spoilDays rot in building buffers. */
  spoilage: boolean;
  /** Worker-ticks one meal lasts. */
  mealTicks: number;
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
   * Goods porters bring before a workshop's upgrade takes effect, by the level
   * it reaches: entry 0 for level 1, entry 1 for level 2. A level with no
   * entry (or an empty one) upgrades at once, for free. The building keeps
   * working while it waits.
   */
  upgradeCosts: { good: string; amount: number }[][];
  /**
   * Per upgrade level (index = level reached, entry 0 unused): a milestone
   * ('unlocks/milestone', e.g. "charter-market") the upgrade waits for. Empty
   * or "": no wait.
   */
  upgradeMilestones: string[];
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
  spoilage: true,
  mealTicks: 3_000,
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
  upgradeCosts: [],
  upgradeMilestones: [],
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
  level: number[];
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
  /** Per building, per entry of its next level's upgrade cost: units still to arrive. Empty unless upgrading. */
  upNeed: number[][];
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
  /** Milestones some upgrade level waits for that were reached, sorted. Older saves lack it. */
  milestones?: string[];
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
  level: number;
  workers: number;
  workersWanted: number;
  maxWorkers: number;
  status: Status;
  recipe: string | null;
  /** Cycle progress, 0..100. */
  percent: number;
  rationTier: string | null;
  doorstep: number;
  /** Construction progress in percent, left out once the building is finished. */
  construction?: number;
  /** Builders at work on the construction site. */
  builders?: number;
  /** Construction goods: units delivered and units needed, per good. */
  materials?: Record<string, { have: number; need: number }>;
  /** While an upgrade waits for its goods: units delivered and needed, per good. */
  upgrading?: Record<string, { have: number; need: number }>;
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
  /** Houses, depots and trade houses under construction. */
  sites: SiteSnapshot[];
  /** Per upgrade level (index = level reached): the milestone it still waits for, or "". */
  upgradeNeeds?: string[];
}

declare module '@game/sim' {
  interface SimEvents {
    /** A building finished a cycle. */
    'production/produced': { building: number; recipe: string };
    /** A construction site was finished: the building starts hiring. */
    'production/built': { building: number };
    /** A workplace's workers ran out of food (`hungry`), or ate again, or the workplace went. */
    'production/hungry': { site: number; hungry: boolean };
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

function maxWorkersOf(b: CompiledBuilding, level: number): number {
  return b.maxWorkers + level * b.workersPerLevel;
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
    const days = (history[b] ??= new Array<number>(HISTORY_DAYS * stride).fill(0));
    days[(s.day % HISTORY_DAYS) * stride + offset]! += amount;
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

  /** Try to start a cycle. Returns the status to show. */
  function tryStart(s: ProductionState, b: number, network: number, ctx: Ctx): Status {
    const type = s.tables.buildings[s.type[b]!]!;
    const net = ctx.service('network');
    const season = ctx.service('time').date().seasonName;
    let total = 0;
    for (const n of s.doorstep[b]!) total += n;
    if (total >= ctx.config.doorstepLimit)
      return carryOut(s, b, ctx) ? Status.CarryingOut : Status.DoorstepFull;

    let reason: Status = Status.AtMax;
    for (let r = 0; r < type.recipes.length; r++) {
      const recipe = type.recipes[r]!;
      let why: Status | null = null;
      if (recipe.season && recipe.season !== season) why = Status.OutOfSeason;
      else if (recipe.outputs.length > 0 && atMax(s, b, net, network, recipe.outputs[0]!)) why = Status.AtMax;
      else if (recipe.resource && !ctx.service('resources').canWork(recipe.resource, s.col[b]!, s.row[b]!))
        why = Status.NoResource;
      if (why !== null) {
        if (reason === Status.AtMax) reason = why;
        continue;
      }
      const picked = pickAll(s, b, recipe.slots, network);
      if (!picked) {
        if (reason === Status.AtMax) reason = Status.WaitingForInputs;
        continue;
      }
      if (type.rations && s.fedTicks[b]! <= 0 && !eat(s, b, network, ctx)) return Status.WaitingForFood;
      for (const alt of picked) consume(s, b, alt.local, alt.amount);
      if (recipe.resource) ctx.service('resources').take(recipe.resource, s.col[b]!, s.row[b]!);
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
    if (type.rations && s.fedTicks[b]! <= 0 && !eat(s, b, network, ctx)) return Status.WaitingForFood;
    const bonus = type.rations ? s.tables.tierBonus[s.fedTier[b]!]! : 0;
    const speed = ctx.service('workforce').efficiency(s.site[b]!, s.col[b]!, s.row[b]!);
    s.progress[b]! += Math.floor((effective * (100 + bonus) * speed) / 100);
    if (type.rations) s.fedTicks[b]! -= effective;
    if (ctx.config.toolWear) wearTools(s, b, type, effective, ctx);

    const recipe = type.recipes[s.recipe[b]!]!;
    if (s.progress[b]! >= recipe.workTicks * 100) {
      const net = ctx.service('network');
      for (const out of [...recipe.outputs, ...recipe.byproducts]) {
        s.doorstep[b]![out.local]! += out.amount;
        net.offer(s.site[b]!, out.good, out.amount);
        record(s, b, out.local, out.amount);
      }
      s.recipe[b] = -1;
      s.progress[b] = 0;
      ctx.emit('production/produced', { building: b, recipe: recipe.id });
    }
    return Status.Working;
  }

  /** Ask the network to top up the input buffer. */
  function refreshRequests(s: ProductionState, b: number, network: number, ctx: Ctx): void {
    const type = s.tables.buildings[s.type[b]!]!;
    const net = ctx.service('network');
    const workers = s.workers[b]!;
    if (workers === 0) return;
    const target = new Array<number>(type.bufferGoods.length).fill(0);
    const season = ctx.service('time').date().seasonName;

    const want = (slot: LocalAmount[], units: number) => {
      let chosen: LocalAmount | null = null;
      for (const alt of slot) {
        if (s.blocked.has(blockKey(network, s.type[b]!, alt.good))) continue;
        chosen ??= alt;
        // An alternative counts only if a full cycle's worth is in reach: a
        // leftover unit in the buffer must not hold out for more that isn't coming.
        const have = s.buffer[b]![alt.local]!;
        if (have >= alt.amount || net.stock(network, alt.good) >= alt.amount - have) {
          chosen = alt;
          break;
        }
      }
      if (chosen) target[chosen.local] = Math.max(target[chosen.local]!, chosen.amount * units);
    };

    for (const recipe of type.recipes) {
      if (recipe.season && recipe.season !== season) continue;
      if (recipe.outputs.length > 0 && atMax(s, b, net, network, recipe.outputs[0]!)) continue;
      for (const slot of recipe.slots) want(slot, ctx.config.bufferCycles * workers);
    }
    if (type.rations && type.meals.length > 0) {
      const cap = Math.min(capOf(s, b, network, ctx), type.meals.length - 1);
      if (cap >= 0) for (const slot of type.meals[cap]!) want(slot, workers);
    }
    // One tool per worker, the best the network has: a fallback is asked for
    // only for workers that no better tool in the building or network covers.
    let short = workers;
    for (let k = 0; k < type.toolLocals.length && short > 0; k++) {
      const local = type.toolLocals[k]!;
      const good = type.bufferGoods[local]!;
      if (k > 0 && s.blocked.has(blockKey(network, s.type[b]!, good))) continue;
      target[local] = short;
      const have = s.buffer[b]![local]!;
      short -= Math.min(short, have + Math.max(0, net.stock(network, good)));
    }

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
    ctx.service('network').constructing?.(s.site[b]!, false);
    s.status[b] = Status.NoWorkers;
    ctx.emit('production/built', { building: b });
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
    ctx.service('network').constructing?.(site, false);
    ctx.emit('construction/finished', { site });
  }

  function tickBuilding(s: ProductionState, b: number, ctx: Ctx): void {
    const type = s.tables.buildings[s.type[b]!]!;
    const network = ctx.service('network').networkOf(s.site[b]!);
    if (s.built[b]! >= 0) {
      tickSite(s, b, network, ctx);
      return;
    }
    const refresh = (ctx.tick + b) % ctx.config.refreshTicks === 0;

    if (refresh && s.workers[b]! < s.workersWanted[b]!) {
      s.workers[b]! += ctx.service('workforce').claim(s.site[b]!, s.workersWanted[b]! - s.workers[b]!);
    }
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

  function setWorkers(s: ProductionState, b: number, count: number, ctx: Ctx): void {
    const max = maxWorkersOf(s.tables.buildings[s.type[b]!]!, s.level[b]!);
    s.workersWanted[b] = Math.max(0, Math.min(count, max));
    if (s.workers[b]! > s.workersWanted[b]!) {
      ctx.service('workforce').release(s.site[b]!, s.workers[b]! - s.workersWanted[b]!);
      s.workers[b] = s.workersWanted[b]!;
    }
  }

  /** One level up: more max workers; a building at its max keeps hiring up to the new one. */
  function levelUp(s: ProductionState, b: number, ctx: Ctx): void {
    const def = s.tables.buildings[s.type[b]!]!;
    const wasMax = s.workersWanted[b] === maxWorkersOf(def, s.level[b]!);
    s.level[b]! += 1;
    if (wasMax) setWorkers(s, b, maxWorkersOf(def, s.level[b]!), ctx);
  }

  function goodsAt(s: ProductionState, site: number): number | undefined {
    const b = s.bySite.get(site);
    return b !== undefined && s.type[b] !== REMOVED ? b : undefined;
  }

  return defineModule<ProductionState, ProductionConfig>({
    id: 'production',
    needs: ['time', 'world', 'resources', 'workforce', 'network'],
    provides: ['meals'],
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
      const tables = compileProduction(data, toolGoods);
      return {
        dataHash,
        tables,
        day: 0,
        type: [],
        level: [],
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
        upNeed: [],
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
        const wasHungry = s.status[b] === Status.WaitingForFood;
        tickBuilding(s, b, ctx);
        const hungry = s.status[b] === Status.WaitingForFood;
        if (hungry !== wasHungry) ctx.emit('production/hungry', { site: s.site[b]!, hungry });
        const def = s.tables.buildings[s.type[b]!]!;
        record(s, b, def.doorstepGoods.length + def.bufferGoods.length + s.status[b]!, 1);
      }
      for (let c = 0; c < s.cSite.length; c++) if (s.cSite[c]! >= 0) tickForeignSite(s, c, ctx);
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
        const rotation = rotationOf(d);
        if (rotation === null) return;
        const world = ctx.service('world');
        if (!world.permitBuild(d['col'], d['row'], 'building', d['building'], rotation)) return;
        const def = s.tables.buildings[type]!;
        const veto = resourceVeto(def, d['col'], d['row'], ctx.service('resources'));
        if (veto !== null) {
          world.rejectBuild(d['col'], d['row'], 'building', veto);
          return;
        }
        const b = s.type.length;
        const site = ctx.service('network').addSite(d['col'], d['row'], rotation);
        claimResources(def, d['col'], d['row'], true, ctx.service('resources'));
        s.type.push(type);
        s.level.push(0);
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
          net.constructing?.(site, true);
          for (const c of cost.goods) net.request(site, c.good, c.amount);
        } else {
          s.built.push(-1);
          s.buildNeed.push([]);
        }
        s.builders.push(0);
        s.upNeed.push([]);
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
        ctx.service('workforce').release(site, s.cBuilders[c]!);
        ctx.service('network').removeSite(site);
        s.cBuilders[c] = 0;
        s.cSite[c] = -1;
        s.bySiteC.delete(site);
        ctx.emit('construction/cancel', { site });
      },

      /**
       * { id } — tear a building down. A finished one leaves refundPercent of its
       * cost, and the goods waiting on its doorstep, as a pile for porters (when
       * the network can keep one); goods inside it are lost.
       */
      'production/remove'(s, d, ctx) {
        if (!isObj(d) || !alive(s, d['id'])) return;
        const b = d['id'];
        if (s.status[b] === Status.WaitingForFood)
          ctx.emit('production/hungry', { site: s.site[b]!, hungry: false });
        const network = ctx.service('network');
        ctx.service('workforce').release(s.site[b]!, s.workers[b]! + s.builders[b]!);
        if (network.abandon) {
          if (s.built[b]! < 0) {
            const def = s.tables.buildings[s.type[b]!]!;
            for (const c of buildCostOf(def, ctx.config).goods) {
              const n = Math.floor((c.amount * ctx.config.refundPercent) / 100);
              if (n > 0) network.offer(s.site[b]!, c.good, n);
            }
          }
          network.abandon(s.site[b]!);
        } else network.removeSite(s.site[b]!);
        claimResources(
          s.tables.buildings[s.type[b]!]!,
          s.col[b]!,
          s.row[b]!,
          false,
          ctx.service('resources'),
        );
        s.bySite.delete(s.site[b]!);
        s.type[b] = REMOVED;
        s.workers[b] = 0;
        s.workersWanted[b] = 0;
        s.buffer[b] = [];
        s.outstanding[b] = [];
        s.doorstep[b] = [];
        s.batches[b] = [];
        s.builders[b] = 0;
        s.buildNeed[b] = [];
        s.upNeed[b] = [];
      },

      /** { id, count } — how many workers should be active, up to the building's max. */
      'production/setWorkers'(s, d, ctx) {
        if (!isObj(d) || !alive(s, d['id']) || !isInt(d['count'])) return;
        setWorkers(s, d['id'], d['count'], ctx);
      },

      /**
       * { id } — one upgrade level: more max workers, and so a bigger buffer.
       * With an upgrade cost, porters bring it first (see `upgradeCosts`).
       */
      'production/upgrade'(s, d, ctx) {
        if (!isObj(d) || !alive(s, d['id'])) return;
        const b = d['id'];
        const def = s.tables.buildings[s.type[b]!]!;
        if (s.level[b]! >= def.upgradeLevels || s.built[b]! >= 0 || s.upNeed[b]!.length > 0) return;
        if (upgradeWaitsFor(s, s.level[b]! + 1, ctx.config)) return;
        const cost = upgradeCostOf(s.level[b]! + 1, ctx.config);
        if (cost.length === 0) {
          levelUp(s, b, ctx);
          return;
        }
        s.upNeed[b] = cost.map((c) => c.amount);
        const net = ctx.service('network');
        for (const c of cost) net.request(s.site[b]!, c.good, c.amount);
      },

      /**
       * { id } — stop an upgrade that waits for goods. What has come goes back
       * out as a pile for porters; what nobody is bringing yet is no longer
       * asked for. Goods the building works with still come, for its inputs.
       */
      'production/cancelUpgrade'(s, d, ctx) {
        if (!isObj(d) || !alive(s, d['id'])) return;
        const b = d['id'];
        const need = s.upNeed[b]!;
        if (need.length === 0) return;
        const def = s.tables.buildings[s.type[b]!]!;
        const net = ctx.service('network');
        upgradeCostOf(s.level[b]! + 1, ctx.config).forEach((c, i) => {
          giveBack(s, b, c.good, c.amount - need[i]!, net);
          if (def.bufferGoods.includes(c.good)) return;
          net.withdraw?.(s.site[b]!, c.good, need[i]!);
        });
        s.upNeed[b] = [];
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
      upgrade: {
        help: 'Upgrade a building one level',
        usage: '<id>',
        command: 'production/upgrade',
        parse: (args) => (maxArgs(args, 1), { id: intArg(args, 0, 'id') }),
      },
      'cancel-upgrade': {
        help: 'Stop an upgrade that waits for goods; what has come goes back out as a pile',
        usage: '<id>',
        command: 'production/cancelUpgrade',
        parse: (args) => (maxArgs(args, 1), { id: intArg(args, 0, 'id') }),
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
          const { rotation } = rotationArg(args, 3);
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
              upgradeLevels: b.upgradeLevels,
              /** Max workers each upgrade level adds. */
              workersPerLevel: b.workersPerLevel,
              recipes: b.recipes.map((r) => r.id),
              cost: ctx.config.construction ? cost.goods.map((c) => ({ ...c })) : [],
              buildTicks: ctx.config.construction ? cost.ticks : 0,
              /** What each upgrade costs: entry 0 reaches level 1. */
              upgradeCosts: Array.from({ length: b.upgradeLevels }, (_, i) =>
                upgradeCostOf(i + 1, ctx.config).map((c) => ({ ...c })),
              ),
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
      'unlocks/milestone'(s, { name }, ctx) {
        // Only milestones an upgrade level waits for: without any, nothing is kept or hashed.
        if (!ctx.config.upgradeMilestones.includes(name)) return;
        const list = (s.milestones ??= []);
        if (!list.includes(name)) {
          list.push(name);
          list.sort();
        }
      },

      'workforce/leave'(s, { site, count }) {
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
        s.builders[b] = Math.max(0, s.builders[b]! - left);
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
        net.constructing?.(site, true);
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
        const up = s.upNeed[b]!;
        if (up.length > 0) {
          // Upgrade goods first. A good the building also works with (planks at
          // a toolsmith) was asked for twice, so the rest still arrive for its buffer.
          const cost = upgradeCostOf(s.level[b]! + 1, ctx.config);
          const before = up.reduce((a, n) => a + n, 0);
          takeDelivery(up, cost, good, left);
          const after = up.reduce((a, n) => a + n, 0);
          left -= before - after;
          if (after === 0) {
            s.upNeed[b] = [];
            levelUp(s, b, ctx);
          }
          if (left === 0) return;
        }
        const local = def.bufferGoods.indexOf(good);
        if (local < 0) {
          // Late goods for a cancelled upgrade: back out as a pile, not lost.
          giveBack(s, b, good, left, ctx.service('network'));
          return;
        }
        s.buffer[b]![local]! += left;
        s.outstanding[b]![local] = Math.max(0, s.outstanding[b]![local]! - left);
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
        // A new day's slot starts empty.
        s.history?.forEach((days) => {
          if (!days) return;
          const stride = days.length / HISTORY_DAYS;
          days.fill(0, (day % HISTORY_DAYS) * stride, ((day % HISTORY_DAYS) + 1) * stride);
        });
        if (!ctx.config.spoilage) return;
        for (let b = 0; b < s.type.length; b++) {
          if (s.type[b] === REMOVED) continue;
          const def = s.tables.buildings[s.type[b]!]!;
          const batches = s.batches[b]!;
          for (let i = batches.length - 3; i >= 0; i -= 3) {
            const days = s.tables.spoilDays.get(def.bufferGoods[batches[i]!]!)!;
            if (day - batches[i + 1]! >= days) {
              s.buffer[b]![batches[i]!]! -= batches[i + 2]!;
              batches.splice(i, 3);
            }
          }
        }
      },
    },

    hash(s, h) {
      h.u32(s.dataHash).u32(s.day).u32(s.type.length);
      const ints = (list: number[]) => {
        h.u32(list.length);
        for (const v of list) h.i32(v);
      };
      for (const list of [
        s.type,
        s.level,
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
        ints(s.upNeed[b]!);
      }
      // Only games where a worker ever carried goods out, so the rest keep their hashes.
      if (s.away?.some((n) => n > 0)) {
        h.string('away');
        ints(s.away);
      }
      hashSorted(h, [...s.rationCaps.keys()], (k) => h.i32(k).i32(s.rationCaps.get(k)!));
      hashSorted(h, [...s.blocked], (k) => h.i32(k));
      // Only games with upgrade milestones have any: others hash as before.
      if (s.milestones && s.milestones.length > 0) {
        h.u32(s.milestones.length);
        for (const m of s.milestones) h.string(m);
      }
      for (const list of [s.cSite, s.cCol, s.cRow, s.cBuilt, s.cBuilders]) ints(list);
      for (let c = 0; c < s.cSite.length; c++) {
        h.u32(hashString(s.cKind[c]!));
        ints(s.cNeed[c]!);
      }
    },

    snapshot(s, ctx): ProductionSnapshot {
      const buildings: BuildingSnapshot[] = [];
      for (let b = 0; b < s.type.length; b++)
        if (s.type[b] !== REMOVED) buildings.push(buildingInfo(s, b, ctx.config));
      const sites: SiteSnapshot[] = [];
      for (let c = 0; c < s.cSite.length; c++) if (s.cSite[c]! >= 0) sites.push(siteInfo(s, c, ctx.config));
      const upgradeNeeds = ctx.config.upgradeMilestones.map(
        (_, level) => upgradeWaitsFor(s, level, ctx.config) ?? '',
      );
      return { buildings, sites, upgradeNeeds };
    },
  });
}

/** The milestone an upgrade to `level` still waits for, or undefined. */
function upgradeWaitsFor(s: ProductionState, level: number, config: ProductionConfig): string | undefined {
  const name = config.upgradeMilestones[level];
  return name && !(s.milestones ?? []).includes(name) ? name : undefined;
}

type Cost = { goods: { good: string; amount: number }[]; ticks: number };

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
    workforce.release(site, work.builders[i]! - want);
    work.builders[i] = want;
  }
  if (network >= 0 && (ctx.tick + i) % ctx.config.refreshTicks === 0 && work.builders[i]! < want)
    work.builders[i]! += workforce.claim(site, want - work.builders[i]!);
  if (work.builders[i]! === 0) return false;
  const speed = workforce.efficiency(site, col, row);
  work.built[i] = Math.min(cap, work.built[i]! + work.builders[i]! * speed);
  if (work.built[i]! < total) return false;
  workforce.release(site, work.builders[i]!);
  work.builders[i] = 0;
  work.built[i] = -1;
  work.need[i] = [];
  return true;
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

/** What reaching an upgrade level costs: `upgradeCosts`, nothing when it lists none. */
function upgradeCostOf(level: number, config: ProductionConfig): { good: string; amount: number }[] {
  return config.upgradeCosts[level - 1] ?? [];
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
  if (s.upNeed[b]!.length > 0) {
    site.upgrading = {};
    upgradeCostOf(s.level[b]! + 1, config).forEach((c, i) => {
      const m = (site.upgrading![c.good] ??= { have: 0, need: 0 });
      m.need += c.amount;
      m.have += c.amount - s.upNeed[b]![i]!;
    });
  }
  return {
    ...site,
    id: b,
    type: def.id,
    col: s.col[b]!,
    row: s.row[b]!,
    level: s.level[b]!,
    workers: s.workers[b]!,
    workersWanted: s.workersWanted[b]!,
    maxWorkers: maxWorkersOf(def, s.level[b]!),
    status: s.status[b] as Status,
    recipe: recipe?.id ?? null,
    percent: recipe ? Math.min(100, Math.floor(s.progress[b]! / recipe.workTicks)) : 0,
    rationTier: s.fedTier[b]! >= 0 ? s.tables.tierIds[s.fedTier[b]!]! : null,
    doorstep,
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
