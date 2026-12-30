import type { CostField, PathfindingService } from '@game/pathfinding';
// Type-only: the Network interface is declared by its consumer, production.
import type { LedgerService } from '@game/history';
import type { NetworkService } from '@game/production';
// Type-only: declared by raiders, who rob the stores.
import type { Batch, StoreroomService } from '@game/raiders';
// Type-only: declared by roads, which paves the links goods are relayed over.
import type { RelayLink, RelayService } from '@game/roads';
// Type-only: declared by trade, which reads the stock lines (and wears trade routes).
import type { ImportTo, OutpostService, StockLine, StockLineService } from '@game/trade';
// Type-only: declared by unlocks, which watches what the player holds.
import type { StoresService } from '@game/unlocks';
import {
  defineModule,
  intArg,
  isInt,
  maxArgs,
  placeArgs,
  rotationOf,
  type ModuleContext,
  wordArg,
} from '@game/sim';
import {
  CHUNK_SHIFT,
  CHUNK_SIZE,
  CHUNK_TILES,
  chunkIndex,
  doorOfRotation,
  FOOTPRINT_WALL,
  hexDistance,
  offsetSteps,
  offsetToAxial,
  type DenseLayerWriter,
} from '@game/world';
import { checkConfig, LOGISTICS_DEFAULTS, type LogisticsConfig } from './config';
import './events';
import { expire, newFreshness, pullBatch, putBatch, type Batches, type Freshness } from './freshness';

/** Porter states. */
/** A depot's store rule for a good. */
export const enum Rule {
  /** Porters may bring it here to store. */
  Allow = 0,
  /** Nothing new comes in to be stored; what is here stays until used. */
  Deny = 1,
  /** As Deny, and porters carry what is here to depots that allow it. */
  Clear = 2,
}
const RULE_NAMES = ['allow', 'deny', 'clear'] as const;
export type RuleName = (typeof RULE_NAMES)[number];

export const enum Porter {
  Gone = -1,
  /** Inside its depot, waiting for a job. */
  Idle = 0,
  /** Walking empty to a doorstep to pick something up. */
  Fetch = 1,
  /** Carrying one unit to a site or a depot. */
  Carry = 2,
  /** Walking home empty. */
  Home = 3,
  /**
   * Walking empty to a store (a depot or warehouse that isn't its home) for a
   * unit already set aside for it there (`pSource` is the store), then Carry.
   */
  Collect = 4,
}

const DEST_SITE = 1;
const DEST_DEPOT = 2;

/** `pFinal` of a porter carrying a full store's surplus away (see `overflow`). */
const OVERFLOW = -2;

/**
 * All logistics state. Entities are parallel arrays indexed by id; nested
 * arrays are per good (by index into `goods`), grown as goods appear.
 */
export interface LogisticsState {
  width: number;
  /** Goods in the order the module first saw them. */
  goods: string[];

  // Depots. Level -1 = removed.
  dLevel: number[];
  /**
   * Depot type: 0 = a plain depot, i + 1 = `depotTypes[i]` (the mountain
   * depot). Saves from before depot types lack it: all plain.
   */
  dType?: number[];
  /** The headquarters' depot id, or -1 before the settlement is founded. */
  hq: number;
  dCol: number[];
  dRow: number[];
  /** Porters the player wants: the bunks the depot offers population. */
  dWanted: number[];
  /** Porters population has given the depot ('workforce/porters'). */
  dGranted: number[];
  /** Porters on staff. Follows dGranted; busy porters leave once they are home. */
  dStaff: number[];
  /** Higher is served first. */
  dPriority: number[];
  /** Network id: the lowest depot id in the depot's network. */
  dNetwork: number[];
  /**
   * Names the player gave networks, by depot id (as a string key). A network
   * shows the name of its lowest named depot; unnamed networks get a name from
   * the UI. Saves from before names lack it.
   */
  netNames?: Record<string, string>;
  /** The depot's own site id, used in workforce events. */
  dSite: number[];
  /** 1 when paths in the depot's cost field changed since it was computed. */
  dFieldStale: number[];
  /**
   * Depots being built: their site and tile. Not depots yet (no id, porters,
   * stock or area); -1 once finished. Their site is served by the nearest
   * depot, however far, so the goods and the builder can get there.
   */
  bSite: number[];
  bCol: number[];
  bRow: number[];
  /** The depot type each site becomes (as dType). Saves from before depot types lack it. */
  bType?: number[];
  dStock: number[][];
  /** Units being carried into this depot. They count as network stock and use storage. */
  dIncoming: number[][];
  /** Units relayed toward this depot to fill its area's requests, not yet arrived. */
  dInbound: number[][];
  /**
   * Jobs an area's porters did for their own area since they last sent
   * something on to another, up to relayTurn. Only in networks of two areas or
   * more; other games and older saves lack it.
   */
  dLocal?: number[];
  /**
   * The player's store rule per depot and good (Rule): whether porters may
   * bring it here to store. Saves from before store rules lack it.
   */
  dRule?: number[][];
  /**
   * 1 = the store got too full and is being emptied (see `overflow`), per
   * depot. Absent until one first is.
   */
  dOver?: number[];
  /**
   * Depot sites that a search found no way to: site * 65536 + the depot it
   * started from → the tick to look again. A failed search covers half the
   * land around, so it must not run every tick. Absent until one first fails.
   */
  noWay?: Map<number, number>;
  /**
   * Per depot while it waits for its upgrade's goods: units still to come, per
   * entry of the next level's upgradeCost. Empty otherwise. Absent until the
   * first upgrade that costs something.
   */
  dUp?: number[][];

  // Sites: building doorsteps (and each depot's own site).
  sCol: number[];
  sRow: number[];
  sAlive: number[];
  /** The depot whose area the site is in, -1 = none. */
  sDepot: number[];
  /** Doorstep piles: goods waiting to be picked up. */
  sPile: number[][];
  /** Units of each pile a porter is already on the way for. */
  sTaken: number[][];

  // Requests, oldest first. `rOpen` = units nobody is bringing yet.
  rSite: number[];
  rGood: number[];
  rOpen: number[];

  // Porters.
  pState: number[];
  pDepot: number[];
  /** Tile index (row * width + col). */
  pTile: number[];
  pPath: Int32Array[];
  pStep: number[];
  pProgress: number[];
  /** Good carried, or to be fetched; -1 = none. */
  pGood: number[];
  pDestKind: number[];
  pDest: number[];
  /** Site to fetch from. */
  pSource: number[];
  /** For a relay: the depot the unit is finally for, -1 = none, -2 = a full store's surplus. */
  pFinal: number[];
  /**
   * The one site a porter works for (a building's porter station), -1 = any.
   * Such porters live at the site's depot but don't count as its staff.
   * Absent until a porter station is first staffed.
   */
  pOnly?: number[];
  /** Porters each site wants for itself alone (porter stations). Absent until then. */
  sStation?: number[];

  /**
   * Stock lines: network → good → Max (Make up to on screen). (Named after the single Keep amount
   * lines had before Min / Max, so older saves load as they are.)
   */
  keep: Map<number, Map<number, number>>;
  /**
   * Lines whose trade houses import up to Max instead of Min: network → goods.
   * (Named after the older "available" flag, which did the same.)
   */
  available: Map<number, Set<number>>;
  /** Lines whose trade houses import nothing: network → goods. Absent until there is one. */
  noImport?: Map<number, Set<number>>;
  /**
   * Stock lines' Min (Keep on screen): network → good → Min. A line without one comes from an
   * older save: its Min is its Max, or 0 if it imports to Max (was "available").
   * Absent in older saves.
   */
  min?: Map<number, Map<number, number>>;
  /**
   * Units a building's own worker is carrying into a store (drop-in), as
   * [tick it arrives, store, good] triples. Absent in games that never had one.
   */
  drops?: number[];
  /** How old the goods that go bad are. Absent in games where nothing in store does. */
  fresh?: Freshness;
  /** Raw path wear per chunk, only where traffic has been. */
  wear: Map<number, Uint16Array>;
  /** Tiles whose wear band may have changed since the last batch. */
  pending: Set<number>;
  muddy: boolean;
  fieldCursor: number;
  /**
   * Relay trips per link, from depot * 65536 + to depot: [today, daily average
   * in hundredths]. Only shown to the player, so not hashed. Older saves lack it.
   */
  trips?: Map<number, [number, number]>;
  /**
   * Sites on open ground (road works, what a torn-down building left): nothing
   * stands there, so closing one frees no tile. Absent until there first is one.
   */
  sOpen?: number[];

  /**
   * Goods left on the ground (see StoreroomService.leave), as sites with a pile
   * and no building, and the dawns each has left outside every area. Absent
   * until there first are some.
   */
  sLoose?: { site: number; days: number }[];

  /**
   * Sites on lost land, sorted: no porter serves them, and a depot among them
   * has no area. Absent until land is first lost.
   */
  sHalt?: number[];

  /** Sites the player marked First, sorted, at most `firstMax`. Absent until one first is. */
  sFirst?: number[];
  /** Of those, buildings that stand and stay First only until their workers have tools. Absent until one is. */
  sFirstTools?: number[];
  /** Sites that come before all but First ones (see NetworkService.ahead). Absent until one does. */
  sAhead?: number[];
  /** The depots and lodges population was told a First site needs a porter at, sorted. */
  dUrgent?: number[];
  /**
   * Porters lent for a First site ('workforce/lent'): the depot or lodge that
   * got one and the one it came from, -1 = none had two. Absent until one is.
   */
  dLent?: { to: number; from: number }[];
  /** Depots whose lent porter goes because First ended there; the player is told while they stand empty. */
  dLeft?: number[];

  /** Milestones some depot level waits for that were reached, sorted. Older saves lack it. */
  milestones?: string[];

  // Derived from the state above (or from the map at deterministic ticks); not hashed.
  goodIndex: Map<string, number>;
  fields: (CostField | null)[];
  /** Every live depot of a network, add-ons included. */
  netDepots: Map<number, number[]>;
  /** A network's depots with an area (no add-ons): the relay graph. */
  netAreas: Map<number, number[]>;
  /**
   * Per depot: the depot with an area it belongs to: itself, or for an add-on
   * the nearest depot whose area holds it; -1 = removed, or an add-on outside
   * every area (idle).
   */
  dParent: number[];
  /** A depot with an area → itself and its add-ons, by id. */
  groups: Map<number, number[]>;
  depotSites: number[][];
  /** Walking porters per tile, for crowding. */
  occupancy: Map<number, number>;
  /** Open request units per network and good this tick: network * 4096 + good. */
  openByNet: Map<number, number>;
  band: DenseLayerWriter;
}

type Ctx = ModuleContext<LogisticsConfig>;

const val = (a: number[][], i: number, g: number): number => a[i]?.[g] ?? 0;
function add(a: number[][], i: number, g: number, d: number): void {
  const row = a[i]!;
  while (row.length <= g) row.push(0);
  row[g]! += d;
}
/** Units come into a depot's stock; `day` = since when they have been in store (left out: today). */
function stockIn(s: LogisticsState, d: number, g: number, n: number, day?: number): void {
  add(s.dStock, d, g, n);
  if (s.fresh?.keeps[g]) putBatch(s.fresh.stores, d, g, n, day ?? s.fresh.day);
}
/** Units leave a depot's stock, oldest first. Returns since when the oldest has been in store. */
function stockOut(s: LogisticsState, d: number, g: number, n = 1): number {
  add(s.dStock, d, g, -n);
  return s.fresh?.keeps[g] ? pullBatch(s.fresh.stores, d, g, n, s.fresh.day) : 0;
}
/** As stockIn, for a doorstep pile. */
function pileIn(s: LogisticsState, site: number, g: number, n: number, day?: number): void {
  add(s.sPile, site, g, n);
  if (s.fresh?.keeps[g]) putBatch(s.fresh.piles, site, g, n, day ?? s.fresh.day);
}
/** As stockOut, for a doorstep pile. */
function pileOut(s: LogisticsState, site: number, g: number, n = 1): number {
  add(s.sPile, site, g, -n);
  return s.fresh?.keeps[g] ? pullBatch(s.fresh.piles, site, g, n, s.fresh.day) : 0;
}
/** Porter p takes up a unit that has been in store since `day`. */
function carry(s: LogisticsState, p: number, day: number): void {
  if (!s.fresh) return;
  while (s.fresh.carried.length <= p) s.fresh.carried.push(0);
  s.fresh.carried[p] = day;
}
/** Since when porter p's unit has been in store. */
const carriedDay = (s: LogisticsState, p: number): number | undefined => s.fresh?.carried[p];

const sum = (row: number[] | undefined): number => (row ?? []).reduce((x, y) => x + y, 0);

function goodId(s: LogisticsState, good: string): number {
  let g = s.goodIndex.get(good);
  if (g === undefined) {
    g = s.goods.length;
    if (g >= 4096) throw new Error('logistics: too many goods');
    s.goods.push(good);
    s.goodIndex.set(good, g);
  }
  return g;
}

/** The sizes of a depot type (0 = plain depot, i + 1 = `depotTypes[i]`). */
const levelsOf = (ctx: Ctx, type: number) =>
  type > 0 ? ctx.config.depotTypes[type - 1]!.levels : ctx.config.depotLevels;
const typeOf = (s: LogisticsState, d: number) => s.dType?.[d] ?? 0;
/** Is a depot type an add-on (warehouse, porter lodge): no area, joins the depot it stands by? */
const addOnType = (ctx: Ctx, type: number) => type > 0 && ctx.config.depotTypes[type - 1]!.addOn === true;
/** A type that starts a network of its own (the trading post): only a founding party builds it. */
const foundsNetwork = (ctx: Ctx, type: number) =>
  type > 0 && ctx.config.depotTypes[type - 1]!.founds === true;
const isAddOn = (s: LogisticsState, ctx: Ctx, d: number) => addOnType(ctx, typeOf(s, d));
/** The depot with an area that depot d belongs to (itself unless an add-on); -1 = none. */
const parentOf = (s: LogisticsState, d: number) => s.dParent[d] ?? d;
/** A depot with an area and its add-ons. */
const groupOf = (s: LogisticsState, d: number) => s.groups.get(d) ?? [d];
/** Porters on staff at a depot and its lodges. */
const staffOf = (s: LogisticsState, d: number) => groupOf(s, d).reduce((n, e) => n + s.dStaff[e]!, 0);
/** Units of a good in a depot and its warehouses. */
const groupStock = (s: LogisticsState, d: number, g: number) =>
  groupOf(s, d).reduce((n, e) => n + val(s.dStock, e, g), 0);
const level = (s: LogisticsState, ctx: Ctx, d: number) =>
  d === s.hq ? ctx.config.hq : levelsOf(ctx, typeOf(s, d))[s.dLevel[d]!]!;
const maxRadius = (ctx: Ctx) =>
  Math.max(
    ctx.config.hq.radius,
    ...ctx.config.depotLevels.map((l) => l.radius),
    ...ctx.config.depotTypes.flatMap((t) => t.levels.map((l) => l.radius)),
  );
/** A depot type's number from its name ("depot" or left out = 0), or -1 if there is no such type. */
function typeNumber(ctx: Ctx, name: unknown): number {
  if (name === undefined || name === 'depot') return 0;
  const i = ctx.config.depotTypes.findIndex((t) => t.type === name);
  return i < 0 ? -1 : i + 1;
}
/** A depot type's name: "depot" for a plain one. */
const typeName = (ctx: Ctx, type: number) => (type > 0 ? ctx.config.depotTypes[type - 1]!.type : 'depot');
/** Set a per-depot type, creating the list (all plain) for saves from before depot types. */
function setType(list: number[] | undefined, length: number, i: number, type: number): number[] {
  const out = list ?? [];
  while (out.length < length) out.push(0);
  out[i] = type;
  return out;
}
const dist = (c1: number, r1: number, c2: number, r2: number) =>
  hexDistance(offsetToAxial(c1, r1), offsetToAxial(c2, r2));
const tileCol = (s: LogisticsState, t: number) => t % s.width;
const tileRow = (s: LogisticsState, t: number) => (t - (t % s.width)) / s.width;
const depotTile = (s: LogisticsState, d: number) => s.dRow[d]! * s.width + s.dCol[d]!;

function liveDepots(s: LogisticsState): number[] {
  const out: number[] = [];
  for (let d = 0; d < s.dLevel.length; d++) if (s.dLevel[d]! >= 0) out.push(d);
  return out;
}

/** Does a site stand on lost land? */
const halted = (s: LogisticsState, site: number): boolean => s.sHalt?.includes(site) ?? false;

/** Live depots with an area: no add-ons, none on lost land. */
const liveAreas = (s: LogisticsState, ctx: Ctx): number[] =>
  liveDepots(s).filter((d) => !isAddOn(s, ctx, d) && !halted(s, s.dSite[d]!));

/** Depots with an area in service order: priority first, then id. */
function depotOrder(s: LogisticsState, ctx: Ctx): number[] {
  return liveAreas(s, ctx).sort((a, b) => s.dPriority[b]! - s.dPriority[a]! || a - b);
}

function pf(ctx: Ctx): PathfindingService {
  return ctx.service('pathfinding');
}

function profileOf(ctx: Ctx): number {
  return pf(ctx).profile(ctx.config.profile);
}

/**
 * Field radius: reaches the centres of every depot whose area can touch this
 * one. An add-on's reaches across the widest area it can stand in.
 */
const fieldRadius = (s: LogisticsState, ctx: Ctx, d: number) =>
  isAddOn(s, ctx, d) ? 2 * maxRadius(ctx) + 1 : level(s, ctx, d).radius + maxRadius(ctx) + 1;

function computeField(s: LogisticsState, ctx: Ctx, d: number): void {
  s.fields[d] = pf(ctx).field(profileOf(ctx), s.dCol[d]!, s.dRow[d]!, fieldRadius(s, ctx, d));
  s.dFieldStale[d] = 0;
  linksChanged(s, ctx, d);
}

/** Mark the fields that overlap a chunk whose path bands changed. */
function markFieldsStale(s: LogisticsState, ctx: Ctx, chunk: number): void {
  const wc = ctx.service('world').size.widthChunks;
  const c0 = (chunk % wc) << CHUNK_SHIFT;
  const r0 = Math.floor(chunk / wc) << CHUNK_SHIFT;
  for (const d of liveDepots(s)) {
    const r = fieldRadius(s, ctx, d);
    const col = s.dCol[d]!;
    const row = s.dRow[d]!;
    if (col + r < c0 || col - r >= c0 + CHUNK_SIZE || row + r < r0 || row - r >= r0 + CHUNK_SIZE) continue;
    s.dFieldStale[d] = 1;
  }
}

/**
 * Does depot d's area serve a tile: within its radius, and its porters can
 * walk there (a cliff or water can cut off part of the area).
 */
function serves(s: LogisticsState, ctx: Ctx, d: number, col: number, row: number): boolean {
  if (dist(col, row, s.dCol[d]!, s.dRow[d]!) > level(s, ctx, d).radius) return false;
  const field = s.fields[d];
  return !field || field.costAt(col, row) >= 0;
}

/**
 * The depot whose area serves a tile: the nearest with porters, else the
 * nearest; ties to the lowest id. Areas that both serve a tile touch, so the
 * choice never changes the tile's network: a new depot nobody has moved into
 * yet doesn't take sites from a staffed neighbour.
 */
function coverDepot(s: LogisticsState, ctx: Ctx, col: number, row: number, anyDistance = false): number {
  let best = -1;
  let bestKey = Infinity;
  for (const d of liveAreas(s, ctx)) {
    if (!anyDistance && !serves(s, ctx, d, col, row)) continue;
    // Staffed depots first: an empty one counts as farther than any area reaches.
    const key = dist(col, row, s.dCol[d]!, s.dRow[d]!) + (staffOf(s, d) > 0 ? 0 : 1 << 20);
    if (key < bestKey) {
      best = d;
      bestKey = key;
    }
  }
  return best;
}

/**
 * Drop-in: a site's own worker carries one unit of a good into the nearest
 * store of a drop-in type (the warehouse) within reach, in its network, that
 * takes it and has room (ties: lowest id). The unit leaves the pile now and is
 * in the store's incoming until the worker gets there. Returns the ticks
 * there and back, or 0 if there is no such store or no unit nobody is fetching.
 */
function dropIn(s: LogisticsState, ctx: Ctx, site: number, good: string): number {
  const g = s.goodIndex.get(good);
  const { radius, types } = ctx.config.dropIn;
  if (g === undefined || types.length === 0 || s.sAlive[site] !== 1) return 0;
  if (val(s.sPile, site, g) - val(s.sTaken, site, g) <= 0) return 0;
  const area = s.sDepot[site]!;
  if (area < 0) return 0;
  const network = s.dNetwork[area]!;
  const col = s.sCol[site]!;
  const row = s.sRow[site]!;
  let best = -1;
  let bestDist = Infinity;
  let cost = 0;
  for (const e of s.netDepots.get(network) ?? []) {
    if (!types.includes(typeName(ctx, typeOf(s, e)))) continue;
    if (ruleOf(s, e, g) !== Rule.Allow || !hasRoom(s, ctx, e)) continue;
    const k = dist(col, row, s.dCol[e]!, s.dRow[e]!);
    if (k > radius || k >= bestDist) continue;
    const c = s.fields[e]?.costAt(col, row) ?? -1;
    if (c < 0) continue;
    best = e;
    bestDist = k;
    cost = c;
  }
  if (best < 0) return 0;
  const there = Math.max(1, Math.ceil(cost / ctx.config.porterSpeed));
  const day = pileOut(s, site, g);
  ctx.emit('network/pickedUp', { site, good, amount: 1 });
  add(s.dIncoming, best, g, 1);
  (s.drops ??= []).push(ctx.tick + there, best, g);
  s.fresh?.drops.push(day);
  return 2 * there;
}

/** Units on their way into each depot, counted from who carries them: what `dIncoming` must be. */
export function unitsOnTheWay(s: LogisticsState): number[][] {
  const out: number[][] = s.dIncoming.map(() => []);
  s.pState.forEach((st, p) => {
    if (st !== Porter.Fetch && st !== Porter.Carry && st !== Porter.Collect) return;
    if (s.pDestKind[p] === DEST_DEPOT) add(out, s.pDest[p]!, s.pGood[p]!, 1);
  });
  for (let i = 0; i + 2 < (s.drops?.length ?? 0); i += 3) add(out, s.drops![i + 1]!, s.drops![i + 2]!, 1);
  return out;
}

/** Drop-in units whose carrier reached the store: into its stock (lost if the store is gone). */
function landDrops(s: LogisticsState, ctx: Ctx): void {
  const drops = s.drops;
  if (!drops || drops.length === 0) return;
  const left: number[] = [];
  const leftDays: number[] = [];
  for (let i = 0; i + 2 < drops.length; i += 3) {
    const [due, store, g] = [drops[i]!, drops[i + 1]!, drops[i + 2]!];
    const day = s.fresh?.drops[i / 3];
    if (due > ctx.tick) {
      left.push(due, store, g);
      if (day !== undefined) leftDays.push(day);
      continue;
    }
    if (s.dLevel[store]! < 0) continue;
    add(s.dIncoming, store, g, -1);
    stockIn(s, store, g, 1, day);
  }
  s.drops = left;
  if (s.fresh) s.fresh.drops = leftDays;
}

/**
 * A new day: food that has been in store or on doorsteps for longer than it
 * keeps goes bad. Goods seen here for the first time are counted from today.
 */
function spoil(s: LogisticsState, ctx: Ctx, keeps: ReadonlyMap<string, number>, day: number): void {
  const fresh = (s.fresh ??= newFreshness(day));
  fresh.day = day;
  fresh.keeps = [];
  for (const good of [...keeps.keys()].sort()) {
    const g = goodId(s, good);
    while (fresh.keeps.length <= g) fresh.keeps.push(0);
    fresh.keeps[g] = keeps.get(good)!;
  }
  /** Take the bad units out of every place's stock; `lost` hears about each loss. */
  const clear = (batches: Batches, stock: number[][], lost: (at: number, g: number, n: number) => void) => {
    for (let at = 0; at < stock.length; at++)
      fresh.keeps.forEach((days, g) => {
        if (days <= 0) return;
        const n = expire(batches, at, g, val(stock, at, g), day - days + 1, day);
        if (n === 0) return;
        add(stock, at, g, -n);
        lost(at, g, n);
      });
  };
  clear(fresh.stores, s.dStock, (d, g, amount) =>
    ctx.emit('network/spoiled', { network: s.dNetwork[d]!, good: s.goods[g]!, amount }),
  );
  clear(fresh.piles, s.sPile, (site, g, amount) => {
    const d = s.sDepot[site]!;
    ctx.emit('network/spoiled', { network: d >= 0 ? s.dNetwork[d]! : -1, good: s.goods[g]!, amount });
    // Gone from the doorstep: whoever put it there has room again.
    ctx.emit('network/pickedUp', { site, good: s.goods[g]!, amount });
    // The last of a torn-down building's pile: the site goes.
    if (s.sAlive[site] === 2 && sum(s.sPile[site]) <= 0) removeSite(s, ctx, site);
  });
}

/** Is this site a depot being built? */
const buildingDepot = (s: LogisticsState, site: number): boolean => s.bSite.includes(site);

/**
 * The depot that serves a site: the nearest whose area covers it; for a depot
 * being built outside every area, the nearest at all, so its goods and its
 * builder can still come. Nobody serves a site on lost land.
 */
function serveDepot(s: LogisticsState, ctx: Ctx, site: number): number {
  if (halted(s, site)) return -1;
  const d = coverDepot(s, ctx, s.sCol[site]!, s.sRow[site]!);
  if (d >= 0 || !buildingDepot(s, site)) return d;
  return coverDepot(s, ctx, s.sCol[site]!, s.sRow[site]!, true);
}

/**
 * The way from depot `from` to depot `to`: its cost field reaches every
 * neighbour; a hop past an empty depot may lie beyond it, then a route.
 */
function depotPath(s: LogisticsState, ctx: Ctx, from: number, to: number): Int32Array | null {
  const field = s.fields[from];
  const col = s.dCol[to]!;
  const row = s.dRow[to]!;
  if (field && field.costAt(col, row) >= 0) return field.pathFromOrigin(col, row);
  return pf(ctx).route(profileOf(ctx), s.dCol[from]!, s.dRow[from]!, col, row);
}

/** Ticks before looking again for a way to a depot site that had none: a day. */
const NO_WAY_TICKS = 600;

/** The way from depot d to a site: its cost field, or a route when the site lies beyond it. */
function pathToSite(s: LogisticsState, ctx: Ctx, d: number, site: number): Int32Array | null {
  const field = s.fields[d];
  const col = s.sCol[site]!;
  const row = s.sRow[site]!;
  if (field && field.costAt(col, row) >= 0) return field.pathFromOrigin(col, row);
  if (!buildingDepot(s, site)) return null;
  const key = site * 65536 + d;
  if ((s.noWay?.get(key) ?? 0) > ctx.tick) return null;
  const way = pf(ctx).route(profileOf(ctx), s.dCol[d]!, s.dRow[d]!, col, row);
  if (way) s.noWay?.delete(key);
  else {
    const failed = (s.noWay ??= new Map());
    for (const k of [...failed.keys()]) if (!buildingDepot(s, Math.floor(k / 65536))) failed.delete(k);
    failed.set(key, ctx.tick + NO_WAY_TICKS);
  }
  return way;
}

/** Longest network name the player may give. */
const MAX_NETWORK_NAME = 24;

/** The name the player gave a network: its lowest named live depot's, or undefined. */
function networkNameOf(s: LogisticsState, network: number): string | undefined {
  const names = s.netNames;
  if (!names || network < 0) return undefined;
  const members = s.netDepots.get(network) ?? [network];
  for (const d of [...members].sort((a, b) => a - b)) {
    const name = names[String(d)];
    if (name) return name;
  }
  return undefined;
}

/**
 * Depots whose areas overlap or touch form one network, named after its
 * lowest depot id. Stock lines follow their depots: a merged network keeps the
 * lines of the network its lowest depot came from and adds lines it lacked
 * from the others; a split copies the list to each part.
 */
function recomputeNetworks(s: LogisticsState, ctx: Ctx): void {
  towardsCaches.delete(s);
  const live = liveAreas(s, ctx);
  const root = new Map<number, number>(live.map((d) => [d, d]));
  const find = (d: number): number => {
    let r = d;
    while (root.get(r) !== r) r = root.get(r)!;
    return r;
  };
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const a = live[i]!;
      const b = live[j]!;
      const reach = level(s, ctx, a).radius + level(s, ctx, b).radius + 1;
      if (dist(s.dCol[a]!, s.dRow[a]!, s.dCol[b]!, s.dRow[b]!) > reach) continue;
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) root.set(Math.max(ra, rb), Math.min(ra, rb));
    }
  }
  const old = [...s.dNetwork];
  const oldParent = [...s.dParent];
  s.netDepots = new Map();
  s.netAreas = new Map();
  s.groups = new Map();
  s.dParent = s.dLevel.map(() => -1);
  for (const d of live) {
    const n = find(d);
    s.dNetwork[d] = n;
    s.dParent[d] = d;
    s.groups.set(d, [d]);
    if (!s.netAreas.has(n)) s.netAreas.set(n, []);
    s.netAreas.get(n)!.push(d);
  }
  // Add-ons join the nearest depot whose area holds them (ties: lowest id), or
  // stand idle, as every depot on lost land does.
  for (const d of liveDepots(s)) {
    const lost = halted(s, s.dSite[d]!);
    if (!lost && !isAddOn(s, ctx, d)) continue;
    let parent = -1;
    let best = Infinity;
    for (const a of lost ? [] : live) {
      if (!serves(s, ctx, a, s.dCol[d]!, s.dRow[d]!)) continue;
      const k = dist(s.dCol[d]!, s.dRow[d]!, s.dCol[a]!, s.dRow[a]!);
      if (k < best) {
        best = k;
        parent = a;
      }
    }
    s.dParent[d] = parent;
    s.dNetwork[d] = parent >= 0 ? s.dNetwork[parent]! : -1;
    if (parent >= 0) s.groups.get(parent)!.push(d);
  }
  for (const d of liveDepots(s)) {
    const n = s.dNetwork[d]!;
    if (n < 0) continue;
    if (!s.netDepots.has(n)) s.netDepots.set(n, []);
    s.netDepots.get(n)!.push(d);
  }
  for (let d = 0; d < s.dLevel.length; d++) if (s.dLevel[d]! < 0) s.dNetwork[d] = -1;
  // An add-on that came into an area, or fell out of every one, offers its bunks
  // again or gives them up; so does a depot whose land was lost or won back.
  for (const d of liveDepots(s)) {
    if ((!isAddOn(s, ctx, d) && !s.sHalt) || s.dSite[d]! < 0) continue;
    if ((oldParent[d] ?? -1) >= 0 !== s.dParent[d]! >= 0) emitBunks(s, ctx, d);
  }

  const keep = new Map<number, Map<number, number>>();
  const available = new Map<number, Set<number>>();
  const noImport = new Map<number, Set<number>>();
  const min = new Map<number, Map<number, number>>();
  for (const [n, members] of [...s.netDepots].sort((a, b) => a[0] - b[0])) {
    const merged = new Map<number, number>();
    const flags = new Set<number>();
    const none = new Set<number>();
    const mins = new Map<number, number>();
    for (const m of members) {
      const lines = s.keep.get(old[m] ?? -1);
      if (!lines) continue;
      for (const g of [...lines.keys()].sort((a, b) => a - b)) {
        if (merged.has(g)) continue;
        merged.set(g, lines.get(g)!);
        if (s.available.get(old[m]!)?.has(g)) flags.add(g);
        if (s.noImport?.get(old[m]!)?.has(g)) none.add(g);
        const low = s.min?.get(old[m]!)?.get(g);
        if (low !== undefined) mins.set(g, low);
      }
    }
    if (merged.size > 0) keep.set(n, merged);
    if (flags.size > 0) available.set(n, flags);
    if (none.size > 0) noImport.set(n, none);
    if (mins.size > 0) min.set(n, mins);
  }
  s.keep = keep;
  s.available = available;
  if (noImport.size > 0) s.noImport = noImport;
  else delete s.noImport;
  s.min = min;

  reassignSites(s, ctx);
}

/** Every site to the depot that should serve it now. */
function reassignSites(s: LogisticsState, ctx: Ctx): void {
  s.depotSites = s.dLevel.map(() => []);
  for (let site = 0; site < s.sCol.length; site++) {
    s.sDepot[site] = s.sAlive[site] ? serveDepot(s, ctx, site) : -1;
    if (s.sDepot[site]! >= 0) s.depotSites[s.sDepot[site]!]!.push(site);
  }
}

/**
 * Every building, house and depot is a site. It stands on its tile: World
 * clears the trees around it and gives it a door, and walkers go round it.
 */
function addSite(s: LogisticsState, ctx: Ctx, col: number, row: number, rotation?: number): number {
  ctx.service('world').occupy(col, row, rotation);
  return newSite(s, ctx, col, row);
}

/** A site without a building: see RelayService.openSite. */
function openSite(s: LogisticsState, ctx: Ctx, col: number, row: number): number {
  const site = newSite(s, ctx, col, row);
  (s.sOpen ??= []).push(site);
  return site;
}

function newSite(s: LogisticsState, ctx: Ctx, col: number, row: number): number {
  const site = s.sCol.length;
  s.sCol.push(col);
  s.sRow.push(row);
  s.sAlive.push(1);
  s.sPile.push([]);
  s.sTaken.push([]);
  const d = coverDepot(s, ctx, col, row);
  s.sDepot.push(d);
  if (d >= 0) s.depotSites[d]!.push(site);
  return site;
}

/** Serve a site by the depot that should now (after its supply changed). */
function reserve(s: LogisticsState, ctx: Ctx, site: number): void {
  const old = s.sDepot[site]!;
  const d = s.sAlive[site] ? serveDepot(s, ctx, site) : -1;
  if (d === old) return;
  if (old >= 0) s.depotSites[old] = s.depotSites[old]!.filter((x) => x !== site);
  s.sDepot[site] = d;
  if (d >= 0) s.depotSites[d]!.push(site);
}

/** Tell population how many porters the depot houses (0 = gone). */
function emitBunks(s: LogisticsState, ctx: Ctx, d: number): void {
  ctx.emit('workforce/depotBunks', {
    site: s.dSite[d]!,
    // An add-on outside every area houses nobody: its porters go back to the settlers.
    bunks: s.dLevel[d]! >= 0 && parentOf(s, d) >= 0 ? s.dWanted[d]! : 0,
    col: s.dCol[d]!,
    row: s.dRow[d]!,
    // The HQ and its add-ons get porters before any other depot when settlers are short.
    ...(s.hq >= 0 && (d === s.hq || s.dParent[d] === s.hq) ? { first: true } : {}),
    ...(s.dUrgent?.includes(d) ? { urgent: true } : {}),
  });
}

/** Area depots that have a First site to serve, sorted. */
const firstAreas = (s: LogisticsState): number[] =>
  [...new Set((s.sFirst ?? []).map((site) => s.sDepot[site]!))].filter((d) => d >= 0).sort((a, b) => a - b);

/** Was area depot d (or a lodge of it) lent a porter for a First site? */
const wasLent = (s: LogisticsState, d: number): boolean =>
  s.dLent?.some((l) => l.from >= 0 && parentOf(s, l.to) === d) ?? false;

/** A site is no longer First: the player's choice, it is built (and has its tools), or it is gone. */
function endFirst(s: LogisticsState, site: number): void {
  if (!s.sFirst?.includes(site)) return;
  s.sFirst = s.sFirst.filter((x) => x !== site);
  if (s.sFirstTools) s.sFirstTools = s.sFirstTools.filter((x) => x !== site);
  const d = s.sDepot[site]!;
  if (d < 0 || !wasLent(s, d) || firstAreas(s).includes(d) || s.dLeft?.includes(d)) return;
  s.dLeft = [...(s.dLeft ?? []), d].sort((a, b) => a - b);
}

/** Give a site its place before the others, or take it away. */
function setAhead(s: LogisticsState, site: number, on: boolean): void {
  if ((s.sAhead?.includes(site) ?? false) === on) return;
  const list = (s.sAhead ?? []).filter((x) => x !== site);
  if (on) list.push(site);
  s.sAhead = list.sort((a, b) => a - b);
}

/** Can the porters of a site's area bring it things? */
function served(s: LogisticsState, site: number): boolean {
  const d = s.sDepot[site]!;
  if (d < 0 || staffOf(s, d) === 0) return false;
  return site === s.dSite[d] || (s.fields[d]?.costAt(s.sCol[site]!, s.sRow[site]!) ?? -1) >= 0;
}

/**
 * Is a unit of a good kept from the network's other sites, because a site
 * that is ahead still waits for as many as the network has? Only what porters
 * can get at counts.
 */
function heldBack(s: LogisticsState, network: number, g: number): boolean {
  if (!s.sAhead || s.sAhead.length === 0) return false;
  let need = 0;
  for (let i = 0; i < s.rSite.length; i++) {
    const site = s.rSite[i]!;
    if (s.rGood[i] !== g || s.rOpen[i] === 0 || !s.sAhead.includes(site) || !served(s, site)) continue;
    if (s.dNetwork[s.sDepot[site]!] === network) need += s.rOpen[i]!;
  }
  if (need === 0) return false;
  let have = 0;
  for (const d of s.netAreas.get(network) ?? []) {
    if (staffOf(s, d) === 0) continue;
    have += groupStock(s, d, g);
    for (const site of s.depotSites[d]!) have += val(s.sPile, site, g) - val(s.sTaken, site, g);
  }
  return have <= need;
}

/** May a site get a unit of a good now? Not one kept for a site that is ahead, unless the player marked it First. */
const mayGet = (s: LogisticsState, site: number, g: number): boolean =>
  !s.sAhead ||
  s.sAhead.includes(site) ||
  (s.sFirst?.includes(site) ?? false) ||
  s.sDepot[site]! < 0 ||
  !heldBack(s, s.dNetwork[s.sDepot[site]!]!, g);

/**
 * Tell population which depots a First site needs a porter at: one home per
 * area, the depot itself or, when only its lodges want porters, the first of
 * those. Sites change depots in many ways, so this looks every tick.
 */
function syncFirst(s: LogisticsState, ctx: Ctx): void {
  if (s.sFirst || s.dUrgent) {
    const old = s.dUrgent ?? [];
    const now = firstAreas(s)
      .map((d) => groupOf(s, d).find((e) => s.dWanted[e]! > 0) ?? -1)
      .filter((d) => d >= 0)
      .sort((a, b) => a - b);
    if (now.length !== old.length || now.some((d, i) => d !== old[i])) {
      s.dUrgent = now;
      for (const d of [...new Set([...old, ...now])].sort((a, b) => a - b))
        if (old.includes(d) !== now.includes(d) && s.dLevel[d]! >= 0) emitBunks(s, ctx, d);
    }
  }
  // A depot First left empty is no news once it has porters again, or nothing to bring.
  if (s.dLeft && s.dLeft.length > 0)
    s.dLeft = s.dLeft.filter(
      (d) =>
        s.dLevel[d]! >= 0 &&
        !firstAreas(s).includes(d) &&
        (wasLent(s, d) ||
          (groupOf(s, d).every((e) => s.dGranted[e] === 0) &&
            groupOf(s, d).some((e) => s.dWanted[e]! > 0) &&
            s.rSite.some((site, i) => s.rOpen[i]! > 0 && s.sDepot[site] === d))),
    );
}

/** Whether porters can walk onto a tile: a depot must stand on such ground. */
function walkable(ctx: Ctx, col: number, row: number): boolean {
  const p = profileOf(ctx);
  return offsetSteps(row).some(([dc, dr]) => pf(ctx).stepCost(p, col + dc, row + dr, col, row) > 0);
}

/** The live site standing on a tile, or -1. Depots, houses and buildings all have one. */
function siteAt(s: LogisticsState, col: number, row: number): number {
  for (let site = 0; site < s.sCol.length; site++) {
    if (s.sAlive[site] && s.sCol[site] === col && s.sRow[site] === row) return site;
  }
  return -1;
}

/** Would a depot with this radius touch the area of one that stands (or, with `building`, one being built)? */
function touches(
  s: LogisticsState,
  ctx: Ctx,
  col: number,
  row: number,
  radius: number,
  building: boolean,
): boolean {
  const near = (c: number, r: number, reach: number) => dist(col, row, c, r) <= radius + reach + 1;
  if (liveAreas(s, ctx).some((d) => near(s.dCol[d]!, s.dRow[d]!, level(s, ctx, d).radius))) return true;
  return (
    building &&
    s.bSite.some((site, b) => {
      const type = s.bType?.[b] ?? 0;
      return (
        site >= 0 && !addOnType(ctx, type) && near(s.bCol[b]!, s.bRow[b]!, levelsOf(ctx, type)[0]!.radius)
      );
    })
  );
}

/**
 * Would a building's walls cover goods lying on the ground (a torn-down
 * building's, or what raiders dropped)? No porter could fetch them then. Its
 * door's tile stays open.
 */
function coversPile(s: LogisticsState, ctx: Ctx, col: number, row: number, rotation?: number): boolean {
  const beside = s.sCol.flatMap((c, site) =>
    s.sAlive[site] === 2 && dist(col, row, c, s.sRow[site]!) === 1 ? [site] : [],
  );
  if (beside.length === 0) return false;
  const facing = ctx.service('world').facingFor(col, row, rotation);
  if (facing < 0) return false;
  const [dc, dr] = offsetSteps(row)[doorOfRotation(facing)]!;
  return beside.some((site) => s.sCol[site] !== col + dc || s.sRow[site] !== row + dr);
}

/**
 * Logistics' build rules: one thing per tile, and no walls over goods on the ground; houses and buildings inside a
 * depot area; depots and the HQ on walkable ground; one HQ. A type that founds
 * a network keeps clear of the others; with `connectDepots`, every other depot
 * touches one that stands.
 */
function addBuildVeto(s: LogisticsState, ctx: Ctx): void {
  ctx.service('world').addBuildVeto({
    id: 'logistics/sites',
    priority: 100,
    check(col, row, kind, type, rotation) {
      if (siteAt(s, col, row) >= 0) return 'occupied';
      if (coversPile(s, ctx, col, row, rotation)) return 'goods-here';
      if (kind === 'hq' && s.hq >= 0) return 'already-founded';
      if (kind === 'depot' || kind === 'hq') {
        if (!walkable(ctx, col, row)) return 'not-walkable';
        if (kind === 'hq') return null;
        const t = typeNumber(ctx, type);
        // An add-on (warehouse, porter lodge) stands inside a depot's area.
        if (addOnType(ctx, t)) return coverDepot(s, ctx, col, row) < 0 ? 'no-depot' : null;
        const radius = t >= 0 ? levelsOf(ctx, t)[0]!.radius : 0;
        if (foundsNetwork(ctx, t)) return touches(s, ctx, col, row, radius, true) ? 'too-close' : null;
        if (!ctx.config.connectDepots || touches(s, ctx, col, row, radius, false)) return null;
        return 'not-connected';
      }
      if (kind === 'house' || kind === 'building')
        return coverDepot(s, ctx, col, row) >= 0 ? null : 'no-depot';
      return null;
    },
  });
}

function placeDepot(
  s: LogisticsState,
  ctx: Ctx,
  col: number,
  row: number,
  site = -1,
  hq = false,
  rotation?: number,
  type = 0,
): number {
  const world = ctx.service('world');
  if (!world.layers.inBounds(col, row)) return -1;
  if (site < 0 && !walkable(ctx, col, row)) return -1;
  for (const d of liveDepots(s)) if (s.dCol[d] === col && s.dRow[d] === row) return -1;

  const d = s.dLevel.length;
  if (hq) s.hq = d;
  // Only games with a typed depot carry the list, so the rest keep their hashes.
  if (type > 0 || s.dType) s.dType = setType(s.dType, d + 1, d, type);
  s.dLevel.push(0);
  s.dCol.push(col);
  s.dRow.push(row);
  s.dWanted.push(level(s, ctx, d).porterSlots);
  s.dGranted.push(0);
  s.dStaff.push(0);
  s.dPriority.push(0);
  s.dNetwork.push(-1);
  s.dStock.push([]);
  s.dIncoming.push([]);
  s.dInbound.push([]);
  s.fields.push(null);
  s.depotSites.push([]);
  s.dParent.push(-1);
  s.dSite.push(-1);
  s.dFieldStale.push(0);
  recomputeNetworks(s, ctx);
  s.dSite[d] = site >= 0 ? site : addSite(s, ctx, col, row, rotation);
  // Its land was lost in the tick it was finished: it stands idle.
  if (halted(s, s.dSite[d]!)) recomputeNetworks(s, ctx);
  computeField(s, ctx, d);
  emitBunks(s, ctx, d);
  return d;
}

/** The land under a building was lost (`on`) or won back: nobody serves it meanwhile. */
function halt(s: LogisticsState, ctx: Ctx, site: number, on: boolean): void {
  if (site < 0 || halted(s, site) === on) return;
  s.sHalt = on ? [...(s.sHalt ?? []), site].sort((a, b) => a - b) : (s.sHalt ?? []).filter((x) => x !== site);
  if (liveDepots(s).some((d) => s.dSite[d] === site)) recomputeNetworks(s, ctx);
  else reserve(s, ctx, site);
}

/** Ask for one unit again: the network never cancels a request, so lost goods are re-requested. */
function reopen(s: LogisticsState, site: number, g: number): void {
  if (!s.sAlive[site]) return;
  s.rSite.push(site);
  s.rGood.push(g);
  s.rOpen.push(1);
}

function occ(s: LogisticsState, tile: number, delta: number): void {
  const n = (s.occupancy.get(tile) ?? 0) + delta;
  if (n > 0) s.occupancy.set(tile, n);
  else s.occupancy.delete(tile);
}

function setPath(s: LogisticsState, p: number, path: Int32Array): void {
  s.pPath[p] = path;
  s.pStep[p] = 0;
}

/** Path from a porter's tile into depot d: its cost field if the porter is inside it, else a route. */
function pathToDepot(s: LogisticsState, ctx: Ctx, from: number, d: number): Int32Array {
  const col = tileCol(s, from);
  const row = tileRow(s, from);
  if (from === depotTile(s, d)) return new Int32Array(0);
  const viaField = s.fields[d]?.pathToOrigin(col, row);
  if (viaField) return viaField;
  // Off the field or cut off: try a direct route; failing that, step straight in.
  return pf(ctx).route(profileOf(ctx), col, row, s.dCol[d]!, s.dRow[d]!) ?? Int32Array.of(depotTile(s, d));
}

function countTrip(s: LogisticsState, from: number, to: number): void {
  const key = from * 65536 + to;
  const link = (s.trips ??= new Map()).get(key);
  if (link) link[0]++;
  else s.trips.set(key, [1, 0]);
}

/** A day is over: fold its relay trips into the averages, and forget links gone quiet. */
function averageTrips(s: LogisticsState): void {
  for (const [key, link] of s.trips ?? []) {
    link[1] = Math.floor((link[1] * 3 + link[0] * 100) / 4);
    link[0] = 0;
    if (link[1] < 5) s.trips!.delete(key);
  }
}

function relayLinks(s: LogisticsState): RelayLink[] {
  const pairs = new Map<number, RelayLink & { most: number }>();
  for (const [key, [today, average]] of [...(s.trips ?? [])].sort((a, b) => a[0] - b[0])) {
    const from = Math.floor(key / 65536);
    const to = key % 65536;
    if (s.dLevel[from]! < 0 || s.dLevel[to]! < 0) continue;
    // On its first day a link has no average yet.
    const trips = Math.max(average, today * 100);
    const id = Math.min(from, to) * 65536 + Math.max(from, to);
    const pair = pairs.get(id);
    if (!pair) pairs.set(id, { from, to, tripsPerDay100: trips, most: trips });
    else {
      pair.tripsPerDay100 += trips;
      if (trips > pair.most) Object.assign(pair, { from, to, most: trips });
    }
  }
  return [...pairs.values()]
    .sort((a, b) => b.tripsPerDay100 - a.tripsPerDay100 || a.from - b.from || a.to - b.to)
    .map(({ from, to, tripsPerDay100 }) => ({ from, to, tripsPerDay100 }));
}

/** See RelayService.route. */
function relayRoute(
  s: LogisticsState,
  ctx: Ctx,
  from: number,
  to: number,
  as?: Parameters<RelayService['route']>[2],
) {
  const area = (d: number) => isInt(d) && d >= 0 && (s.dLevel[d] ?? -1) >= 0 && s.dParent[d] === d;
  if (from === to || !area(from) || !area(to) || s.dNetwork[from] !== s.dNetwork[to]) return null;
  const path = depotPath(s, ctx, from, to);
  if (!path) return null;
  let cost = 0;
  let at = depotTile(s, from);
  for (const t of path) {
    cost += pf(ctx).stepCost(
      profileOf(ctx),
      tileCol(s, at),
      tileRow(s, at),
      tileCol(s, t),
      tileRow(s, t),
      as?.tiles.has(t) ? as : undefined,
    );
    at = t;
  }
  return { tiles: [...path].slice(0, -1), ticks: Math.ceil(cost / ctx.config.porterSpeed) };
}

function goIdle(s: LogisticsState, p: number): void {
  occ(s, s.pTile[p]!, -1);
  s.pState[p] = Porter.Idle;
  s.pPath[p] = new Int32Array(0);
  s.pStep[p] = 0;
  s.pProgress[p] = 0;
  s.pGood[p] = -1;
  s.pDestKind[p] = 0;
  s.pDest[p] = -1;
  s.pSource[p] = -1;
  s.pFinal[p] = -1;
}

function goHome(s: LogisticsState, ctx: Ctx, p: number): void {
  s.pGood[p] = -1;
  s.pDestKind[p] = 0;
  s.pDest[p] = -1;
  s.pFinal[p] = -1;
  s.pState[p] = Porter.Home;
  setPath(s, p, pathToDepot(s, ctx, s.pTile[p]!, s.pDepot[p]!));
}

function leaveDepot(s: LogisticsState, p: number): void {
  occ(s, s.pTile[p]!, 1);
}

function hire(s: LogisticsState, d: number, only = -1): void {
  let p = s.pState.indexOf(Porter.Gone);
  if (p < 0) {
    p = s.pState.length;
    s.pState.push(0);
    s.pDepot.push(0);
    s.pTile.push(0);
    s.pPath.push(new Int32Array(0));
    s.pStep.push(0);
    s.pProgress.push(0);
    s.pGood.push(-1);
    s.pDestKind.push(0);
    s.pDest.push(-1);
    s.pSource.push(-1);
    s.pFinal.push(-1);
  }
  s.pDepot[p] = d;
  s.pTile[p] = depotTile(s, d);
  s.pState[p] = Porter.Idle;
  s.pPath[p] = new Int32Array(0);
  s.pStep[p] = 0;
  s.pProgress[p] = 0;
  s.pGood[p] = -1;
  s.pDestKind[p] = 0;
  s.pDest[p] = -1;
  s.pSource[p] = -1;
  s.pFinal[p] = -1;
  if (s.pOnly) {
    while (s.pOnly.length < s.pState.length) s.pOnly.push(-1);
    s.pOnly[p] = only;
  }
  if (only < 0) s.dStaff[d]!++;
}

const onlyOf = (s: LogisticsState, p: number): number => s.pOnly?.[p] ?? -1;

/**
 * Porter stations: each site's own porters follow what it wants. They live at
 * the depot whose area the site is in; idle ones over the count, or whose site
 * moved to another depot or went, leave (and are hired again where it is now).
 */
function staffStations(s: LogisticsState): void {
  if (!s.sStation || !s.pOnly) return;
  const have = new Map<number, number>();
  for (let p = 0; p < s.pState.length; p++) {
    const site = onlyOf(s, p);
    if (site < 0 || s.pState[p] === Porter.Gone) continue;
    const keep =
      s.sAlive[site] === 1 &&
      s.sDepot[site] === s.pDepot[p] &&
      (have.get(site) ?? 0) < (s.sStation[site] ?? 0);
    if (!keep && s.pState[p] === Porter.Idle) {
      s.pState[p] = Porter.Gone;
      s.pOnly[p] = -1;
      continue;
    }
    have.set(site, (have.get(site) ?? 0) + 1);
  }
  for (let site = 0; site < s.sStation.length; site++) {
    const want = s.sStation[site]!;
    const d = s.sDepot[site]!;
    if (want <= 0 || s.sAlive[site] !== 1 || d < 0 || !s.fields[d]) continue;
    for (let n = have.get(site) ?? 0; n < want; n++) hire(s, d, site);
  }
}

/**
 * A station porter's next job, for its own site only: bring what the site
 * asks for from the depot's stock, else carry its doorstep pile to the depot.
 */
function stationJob(s: LogisticsState, ctx: Ctx, p: number): void {
  const site = onlyOf(s, p);
  const d = s.pDepot[p]!;
  const field = s.fields[d];
  if (!field || s.sAlive[site] !== 1 || field.costAt(s.sCol[site]!, s.sRow[site]!) < 0) return;
  for (let i = 0; i < s.rSite.length; i++) {
    if (s.rSite[i] !== site || s.rOpen[i] === 0) continue;
    const g = s.rGood[i]!;
    if (val(s.dStock, d, g) <= 0 || !mayGet(s, site, g)) continue;
    const way = pathToSite(s, ctx, d, site);
    if (!way) return;
    leaveDepot(s, p);
    carry(s, p, stockOut(s, d, g));
    s.pState[p] = Porter.Carry;
    s.pGood[p] = g;
    s.pDestKind[p] = DEST_SITE;
    s.pDest[p] = site;
    setPath(s, p, way.slice());
    s.rOpen[i]!--;
    return;
  }
  const pile = s.sPile[site]!;
  for (let g = 0; g < pile.length; g++) {
    if (pile[g]! - val(s.sTaken, site, g) <= 0 || !wanted(s, ctx, s.dNetwork[d]!, g)) continue;
    const to = ruleOf(s, d, g) === Rule.Allow && hasRoom(s, ctx, d) ? d : storeElsewhere(s, ctx, d, g);
    if (to < 0) continue;
    leaveDepot(s, p);
    startFetch(s, p, site, g, DEST_DEPOT, to, field.pathFromOrigin(s.sCol[site]!, s.sRow[site]!)!);
    return;
  }
}

/** Undo what a porter had reserved or carried. Goods it carried are lost and re-requested. */
function dropJob(s: LogisticsState, p: number): void {
  const g = s.pGood[p]!;
  const st = s.pState[p]!;
  if (st === Porter.Fetch) {
    add(s.sTaken, s.pSource[p]!, g, -1);
    if (s.pDestKind[p] === DEST_SITE) reopen(s, s.pDest[p]!, g);
    else add(s.dIncoming, s.pDest[p]!, g, -1);
  } else if (st === Porter.Carry || st === Porter.Collect) {
    // A unit set aside in a store and not picked up yet goes back on the shelf.
    if (st === Porter.Collect && s.dLevel[s.pSource[p]!]! >= 0)
      stockIn(s, s.pSource[p]!, g, 1, carriedDay(s, p));
    if (s.pDestKind[p] === DEST_SITE) reopen(s, s.pDest[p]!, g);
    else {
      add(s.dIncoming, s.pDest[p]!, g, -1);
      if (s.pFinal[p]! >= 0) add(s.dInbound, s.pFinal[p]!, g, -1);
    }
  }
}

/** Goods left on the ground at a tile. True if a depot's area covers it. */
function leaveGoods(
  s: LogisticsState,
  ctx: Ctx,
  col: number,
  row: number,
  goods: readonly Batch[],
  days: number,
): boolean {
  const loose = (s.sLoose ??= []);
  let pile = loose.find((x) => s.sCol[x.site] === col && s.sRow[x.site] === row);
  if (!pile) {
    pile = { site: openSite(s, ctx, col, row), days };
    loose.push(pile);
    // From the start like a torn-down building's pile: gone with its last unit.
    s.sAlive[pile.site] = 2;
  }
  pile.days = days;
  for (const { good, amount, day } of goods) pileIn(s, pile.site, goodId(s, good), amount, day);
  return s.sDepot[pile.site]! >= 0;
}

/**
 * The goods of a site's pile in the order porters fetch them. On the ground lie
 * many at once, so what goes bad soonest comes first.
 */
function pileOrder(s: LogisticsState, site: number): number[] {
  const goods = [...s.sPile[site]!.keys()];
  if (!s.sLoose?.some((x) => x.site === site)) return goods;
  const keeps = (g: number) => s.fresh?.keeps[g] || Infinity;
  return goods.sort((a, b) => (keeps(a) === keeps(b) ? a - b : keeps(a) - keeps(b)));
}

/** A new day for goods on the ground: those no depot's area reaches don't lie there for ever. */
function wasteLoose(s: LogisticsState, ctx: Ctx): void {
  for (const pile of [...(s.sLoose ?? [])])
    if (s.sDepot[pile.site]! < 0 && --pile.days <= 0) removeSite(s, ctx, pile.site);
}

/** Put a unit set aside for a Collect job back in its store (when the job's site goes). */
function unCollect(s: LogisticsState, p: number): void {
  if (s.dLevel[s.pSource[p]!]! >= 0) stockIn(s, s.pSource[p]!, s.pGood[p]!, 1, carriedDay(s, p));
}

/**
 * A building's site is gone but its pile stays (sAlive 2) until porters have
 * carried it off; then the site goes too. It lies on open ground: walkers go
 * over its tile and those around it at once. Requests to it close now.
 */
function abandonSite(s: LogisticsState, ctx: Ctx, site: number): void {
  if (s.sAlive[site] !== 1) return;
  endFirst(s, site);
  setAhead(s, site, false);
  if (sum(s.sPile[site] ?? []) <= 0) {
    removeSite(s, ctx, site);
    return;
  }
  s.sAlive[site] = 2;
  if (!s.sOpen?.includes(site)) {
    (s.sOpen ??= []).push(site);
    ctx.service('world').vacate(s.sCol[site]!, s.sRow[site]!);
  }
  // What is left on lost land is for whoever's porters reach it.
  halt(s, ctx, site, false);
  for (let i = 0; i < s.rSite.length; i++) if (s.rSite[i] === site) s.rOpen[i] = 0;
  for (let p = 0; p < s.pState.length; p++) {
    const st = s.pState[p]!;
    const g = s.pGood[p]!;
    if (s.pDestKind[p] !== DEST_SITE || s.pDest[p] !== site) continue;
    if (st === Porter.Fetch) {
      add(s.sTaken, s.pSource[p]!, g, -1);
      goHome(s, ctx, p);
    } else if (st === Porter.Collect) {
      unCollect(s, p);
      goHome(s, ctx, p);
    } else if (st === Porter.Carry) redirectHome(s, ctx, p, g);
  }
}

/**
 * Where a porter stores a unit it can't deliver: its home if that has room,
 * else the cheapest store of its network with room, else its home's depot
 * (a lodge stores nothing), else its home after all.
 */
function homeStore(s: LogisticsState, ctx: Ctx, p: number, g: number, not = -1): number {
  const home = s.pDepot[p]!;
  if (home !== not && hasRoom(s, ctx, home)) return home;
  const other = storeElsewhere(s, ctx, home, g, not);
  if (other >= 0) return other;
  const area = parentOf(s, home);
  return area >= 0 && area !== not && s.dLevel[area]! >= 0 ? area : home;
}

/** A porter carrying a unit to a site that is gone: to its home depot, or a neighbour with room. */
function redirectHome(s: LogisticsState, ctx: Ctx, p: number, g: number): void {
  const to = homeStore(s, ctx, p, g);
  s.pDestKind[p] = DEST_DEPOT;
  s.pDest[p] = to;
  add(s.dIncoming, to, g, 1);
  setPath(s, p, pathToDepot(s, ctx, s.pTile[p]!, to));
}

function removeSite(s: LogisticsState, ctx: Ctx, site: number): void {
  if (!s.sAlive[site]) return;
  endFirst(s, site);
  setAhead(s, site, false);
  s.sAlive[site] = 0;
  if (halted(s, site)) s.sHalt = s.sHalt!.filter((x) => x !== site);
  if (s.sOpen?.includes(site)) s.sOpen = s.sOpen.filter((x) => x !== site);
  else ctx.service('world').vacate(s.sCol[site]!, s.sRow[site]!);
  if (s.sLoose) s.sLoose = s.sLoose.filter((x) => x.site !== site);
  for (let i = 0; i < s.rSite.length; i++) if (s.rSite[i] === site) s.rOpen[i] = 0;
  s.sPile[site] = [];
  if (s.fresh?.piles[site]) s.fresh.piles[site] = [];
  s.sTaken[site] = [];
  const d = s.sDepot[site]!;
  if (d >= 0) s.depotSites[d] = s.depotSites[d]!.filter((x) => x !== site);
  s.sDepot[site] = -1;
  for (let p = 0; p < s.pState.length; p++) {
    const st = s.pState[p]!;
    const g = s.pGood[p]!;
    if (st === Porter.Fetch && s.pSource[p] === site) {
      if (s.pDestKind[p] === DEST_SITE) reopen(s, s.pDest[p]!, g);
      else add(s.dIncoming, s.pDest[p]!, g, -1);
      goHome(s, ctx, p);
    } else if (st === Porter.Fetch && s.pDestKind[p] === DEST_SITE && s.pDest[p] === site) {
      add(s.sTaken, s.pSource[p]!, g, -1);
      goHome(s, ctx, p);
    } else if (st === Porter.Collect && s.pDestKind[p] === DEST_SITE && s.pDest[p] === site) {
      unCollect(s, p);
      goHome(s, ctx, p);
    } else if (st === Porter.Carry && s.pDestKind[p] === DEST_SITE && s.pDest[p] === site) {
      // Bring it to the home depot instead, or a neighbour with room when home is full.
      redirectHome(s, ctx, p, g);
    }
  }
}

/**
 * Found the settlement: the HQ, finished at once, with the start stock. Its
 * site gets the first settlers' quarters ('settlement/founded').
 */
function found(s: LogisticsState, ctx: Ctx, col: number, row: number, rotation?: number): void {
  const d = placeDepot(s, ctx, col, row, -1, true, rotation);
  if (d < 0) return;
  // The start stock, as far as the HQ has room for it.
  let room = level(s, ctx, d).storage;
  for (const { good, amount } of [...ctx.config.startFood, ...ctx.config.startStock]) {
    const n = Math.min(amount, room);
    stockIn(s, d, goodId(s, good), n);
    room -= n;
  }
  ctx.emit('settlement/founded', { site: s.dSite[d]!, col, row });
}

/**
 * A founding party's depot, finished at once: it starts a network with these
 * goods in store and these stock lines. Returns the sites it needs (see
 * OutpostService), or null if the ground doesn't take it.
 */
function foundOutpost(
  s: LogisticsState,
  ctx: Ctx,
  { type, col, row, rotation, goods, lines }: Parameters<OutpostService['found']>[0],
): { site: number; doorstep: number } | null {
  const d = placeDepot(s, ctx, col, row, -1, false, rotation, typeNumber(ctx, type));
  if (d < 0) return null;
  for (const { good, amount } of goods) stockIn(s, d, goodId(s, good), amount);
  const n = s.dNetwork[d]!;
  for (const { good, min, max } of lines) setLine(s, n, goodId(s, good), min, max);
  return { site: s.dSite[d]!, doorstep: openSite(s, ctx, col, row) };
}

/** The depot goes, and its stock with it; a ruin leaves the stock on the ground, with part of its cost. */
function removeDepot(s: LogisticsState, ctx: Ctx, d: number, ruin = false): void {
  if (s.dLevel[d] === undefined || s.dLevel[d]! < 0 || d === s.hq) return;
  const kind = typeName(ctx, typeOf(s, d));
  if (ruin) cancelUpgrade(s, ctx, d);
  for (let p = 0; p < s.pState.length; p++) {
    if (s.pState[p] === Porter.Gone) continue;
    const st = s.pState[p]!;
    if (s.pDepot[p] === d) {
      dropJob(s, p);
      if (st !== Porter.Idle) occ(s, s.pTile[p]!, -1);
      s.pState[p] = Porter.Gone;
    } else if (st === Porter.Collect && s.pSource[p] === d) {
      // On the way to a unit in the removed store: back on the shelf, to go where the rest of the stock goes.
      stockIn(s, d, s.pGood[p]!, 1, carriedDay(s, p));
      s.pSource[p] = -1;
      if (s.pDestKind[p] === DEST_SITE) reopen(s, s.pDest[p]!, s.pGood[p]!);
      else {
        add(s.dIncoming, s.pDest[p]!, s.pGood[p]!, -1);
        if (s.pFinal[p]! >= 0) add(s.dInbound, s.pFinal[p]!, s.pGood[p]!, -1);
      }
      goHome(s, ctx, p);
    } else if (
      (st === Porter.Carry || st === Porter.Collect) &&
      s.pDestKind[p] === DEST_DEPOT &&
      s.pDest[p] === d
    ) {
      // A relay into the removed depot: the unit is lost (one still on a shelf stays there).
      dropJob(s, p);
      goHome(s, ctx, p);
    } else if (st === Porter.Fetch && s.pDestKind[p] === DEST_DEPOT && s.pDest[p] === d) {
      // On the way to a pile for the removed depot: bring it home instead.
      s.pDest[p] = homeStore(s, ctx, p, s.pGood[p]!, d);
      add(s.dIncoming, s.pDest[p]!, s.pGood[p]!, 1);
    } else if (s.pFinal[p] === d) {
      s.pFinal[p] = -1;
    }
  }
  if (s.dUp?.[d]) s.dUp[d] = [];
  s.dStaff[d] = 0;
  s.dGranted[d] = 0;
  s.dWanted[d] = 0;
  s.dLevel[d] = -1;
  emitBunks(s, ctx, d);
  ctx.emit('network/depotRemoved', { site: s.dSite[d]! });
  const left = s.dStock[d]!;
  s.dStock[d] = [];
  const batches = s.fresh?.stores[d] ?? [];
  if (s.fresh?.stores[d]) s.fresh.stores[d] = [];
  s.dIncoming[d] = [];
  if (s.dRule) s.dRule[d] = [];
  if (s.dOver?.[d]) s.dOver[d] = 0;
  s.dInbound[d] = [];
  s.fields[d] = null;
  const site = s.dSite[d]!;
  if (ruin) {
    left.forEach((n, g) => {
      if (n <= 0) return;
      if (!s.fresh?.keeps[g]) add(s.sPile, site, g, n);
      else
        for (let i = 0; i < (batches[g]?.length ?? 0); i += 2)
          pileIn(s, site, g, batches[g]![i + 1]!, batches[g]![i]);
    });
    ctx.emit('construction/demolished', { site, kind });
  } else removeSite(s, ctx, site);
  recomputeNetworks(s, ctx);
}

/** What upgrading depot `d` to its next level costs, leaving out zero amounts. */
function upgradeCostOf(s: LogisticsState, ctx: Ctx, d: number): { good: string; amount: number }[] {
  const next = levelsOf(ctx, typeOf(s, d))[s.dLevel[d]! + 1];
  return (next?.upgradeCost ?? []).filter((c) => c.amount > 0);
}

/** The depot grows a level: a larger area (and more porters if the level gives them). */
function levelUp(s: LogisticsState, ctx: Ctx, d: number): void {
  const before = level(s, ctx, d).porterSlots;
  s.dLevel[d]!++;
  if (s.dWanted[d] === before) s.dWanted[d] = level(s, ctx, d).porterSlots;
  recomputeNetworks(s, ctx);
  computeField(s, ctx, d);
  emitBunks(s, ctx, d);
}

/** Stop an upgrade waiting for goods: what has come goes back into stock, the rest is no longer asked for. */
function cancelUpgrade(s: LogisticsState, ctx: Ctx, d: number): void {
  const need = s.dUp?.[d];
  if (!need || need.length === 0 || s.dLevel[d]! < 0) return;
  upgradeCostOf(s, ctx, d).forEach((c, i) => {
    const g = goodId(s, c.good);
    if (c.amount - need[i]! > 0) stockIn(s, d, g, c.amount - need[i]!);
    let left = need[i]!;
    for (let r = s.rSite.length - 1; r >= 0 && left > 0; r--) {
      if (s.rSite[r] !== s.dSite[d] || s.rGood[r] !== g) continue;
      const n = Math.min(left, s.rOpen[r]!);
      s.rOpen[r]! -= n;
      left -= n;
    }
  });
  s.dUp![d] = [];
}

/** An upgrade's goods: delivered and needed, per good. */
function upgradeGoods(
  s: LogisticsState,
  ctx: Ctx,
  d: number,
): Record<string, { have: number; need: number }> | undefined {
  const need = s.dUp?.[d];
  if (!need || need.length === 0) return undefined;
  const out: Record<string, { have: number; need: number }> = {};
  upgradeCostOf(s, ctx, d).forEach((c, i) => {
    const m = (out[c.good] ??= { have: 0, need: 0 });
    m.need += c.amount;
    m.have += c.amount - need[i]!;
  });
  return out;
}

function setMax(s: LogisticsState, network: number, g: number, max: number): void {
  if (!s.keep.has(network)) s.keep.set(network, new Map());
  s.keep.get(network)!.set(g, max);
}

const IMPORTS: readonly ImportTo[] = ['nothing', 'keep', 'make'];
/** The console's words; to-min and to-max are older ones. */
const IMPORT_WORDS: Readonly<Record<string, ImportTo>> = {
  'to-nothing': 'nothing',
  'to-keep': 'keep',
  'to-make': 'make',
  'to-min': 'keep',
  'to-max': 'make',
};

function setImport(s: LogisticsState, network: number, g: number, to: ImportTo): void {
  const mark = (sets: Map<number, Set<number>>, on: boolean) => {
    if (!on) sets.get(network)?.delete(g);
    else if (sets.has(network)) sets.get(network)!.add(g);
    else sets.set(network, new Set([g]));
  };
  mark(s.available, to === 'make');
  if (to === 'nothing' || s.noImport) mark((s.noImport ??= new Map()), to === 'nothing');
}

/** How far the player's line for a good imports; a line that says nothing else imports to Keep. */
const importOf = (s: LogisticsState, network: number, g: number): ImportTo =>
  s.available.get(network)?.has(g) ? 'make' : s.noImport?.get(network)?.has(g) ? 'nothing' : 'keep';

function setLine(
  s: LogisticsState,
  network: number,
  g: number,
  min: number,
  max: number,
  importTo: ImportTo = 'keep',
): void {
  setMax(s, network, g, max);
  setImport(s, network, g, importTo);
  if (!s.min) s.min = new Map();
  if (!s.min.has(network)) s.min.set(network, new Map());
  s.min.get(network)!.set(g, min);
}

/** A good's stock line in a network: the player's, or the default one. */
function lineOf(s: LogisticsState, ctx: Ctx, network: number, g: number): StockLine {
  const good = s.goods[g]!;
  const max = s.keep.get(network)?.get(g);
  if (max === undefined) return defaultLineOf(ctx, good);
  const importTo = importOf(s, network, g);
  return { good, min: s.min?.get(network)?.get(g) ?? (importTo === 'make' ? 0 : max), max, importTo };
}

/** The stock line a good has until the player sets one: it imports nothing. */
function defaultLineOf(ctx: Ctx, good: string): StockLine {
  for (const k of ctx.config.lineDefaults)
    if (k.good === good) return { good, min: k.min, max: k.max, importTo: 'nothing' };
  return { good, min: ctx.config.defaultMin, max: ctx.config.defaultMax, importTo: 'nothing' };
}

/** The network's Max for a good: where production stops. */
const maxOf = (s: LogisticsState, ctx: Ctx, network: number, g: number): number =>
  lineOf(s, ctx, network, g).max;

/** Goods move only when pulled: by a stock line above 0 or an open request somewhere in the network. */
function wanted(s: LogisticsState, ctx: Ctx, network: number, g: number): boolean {
  const { min, max } = lineOf(s, ctx, network, g);
  return min > 0 || max > 0 || (s.openByNet.get(network * 4096 + g) ?? 0) > 0;
}

function hasRoom(s: LogisticsState, ctx: Ctx, d: number): boolean {
  return sum(s.dStock[d]) + sum(s.dIncoming[d]) < level(s, ctx, d).storage;
}

const ruleOf = (s: LogisticsState, d: number, g: number): number => s.dRule?.[d]?.[g] ?? Rule.Allow;

/**
 * Where depot d stores a good it doesn't take itself: the cheapest depot of
 * its network within its porters' reach that allows the good and has room
 * (ties: lowest id). -1 = none, and the good waits.
 */
function storeElsewhere(s: LogisticsState, ctx: Ctx, d: number, g: number, not = -1): number {
  const field = s.fields[d];
  if (!field) return -1;
  let best = -1;
  let bestCost = Infinity;
  for (const e of s.netDepots.get(s.dNetwork[d]!) ?? []) {
    if (e === d || e === not || ruleOf(s, e, g) !== Rule.Allow || !hasRoom(s, ctx, e)) continue;
    const c = field.costAt(s.dCol[e]!, s.dRow[e]!);
    if (c >= 0 && c < bestCost) {
      best = e;
      bestCost = c;
    }
  }
  return best;
}

function startFetch(
  s: LogisticsState,
  p: number,
  src: number,
  g: number,
  destKind: number,
  dest: number,
  path: Int32Array,
): void {
  add(s.sTaken, src, g, 1);
  // Bound for a depot: it counts against the depot's room from now, so no more is sent than fits.
  if (destKind === DEST_DEPOT) add(s.dIncoming, dest, g, 1);
  s.pState[p] = Porter.Fetch;
  s.pGood[p] = g;
  s.pSource[p] = src;
  s.pDestKind[p] = destKind;
  s.pDest[p] = dest;
  s.pFinal[p] = -1;
  setPath(s, p, path);
}

/** Link cost between two depots, or -1 if either can't reach the other. */
function linkCost(s: LogisticsState, a: number, b: number, fields = s.fields): number {
  const ab = fields[a]?.costAt(s.dCol[b]!, s.dRow[b]!) ?? -1;
  const ba = fields[b]?.costAt(s.dCol[a]!, s.dRow[a]!) ?? -1;
  // A way that goes round something may lie outside the smaller depot's field
  // only; it can be walked both ways all the same.
  if (ab < 0) return ba;
  if (ba < 0) return ab;
  return Math.floor((ab + ba) / 2);
}

/**
 * Shortest paths over a network's depot graph toward `target`. For each depot,
 * `next` is the neighbour to hand a unit to on the way to the target.
 */
interface Towards {
  cost: Map<number, number>;
  next: Map<number, number>;
}

/**
 * A network's depot graph and its `towards` results per target depot, dropped
 * whenever a cost field or the depot graph changes. Outside the state: it only
 * saves time, never changes an answer, so saves leave it out and a loaded game
 * starts with none.
 */
interface TowardsCache {
  /** Link costs between a network's members, by its member list. */
  graphs: Map<number[], Int32Array>;
  /** Paths per target, with the members' staffed flags they were made for. */
  paths: Map<number, { towards: Towards; staffed: string }>;
}
const towardsCaches = new WeakMap<LogisticsState, TowardsCache>();

function towardsCached(s: LogisticsState, ctx: Ctx, members: number[], target: number): Towards {
  let cache = towardsCaches.get(s);
  if (!cache) towardsCaches.set(s, (cache = { graphs: new Map(), paths: new Map() }));
  // Only depots with porters pass units on, so paths change when one fills or empties.
  const staffed = members.map((d) => (staffOf(s, d) > 0 ? '1' : '0')).join('');
  const have = cache.paths.get(target);
  if (have && have.staffed === staffed) return have.towards;
  let graph = cache.graphs.get(members);
  if (!graph) cache.graphs.set(members, (graph = linkGraph(s, ctx, members)));
  const paths = towards(members, graph, target, (i) => staffed[i] === '1');
  cache.paths.set(target, { towards: paths, staffed });
  return paths;
}

/**
 * Link costs between every two members (row-major by member index), or -1
 * where their areas can't touch or either can't reach the other. Links are
 * the same both ways.
 */
function linkGraph(s: LogisticsState, ctx: Ctx, members: number[], fields = s.fields): Int32Array {
  const n = members.length;
  const w = new Int32Array(n * n).fill(-1);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++)
      w[i * n + j] = w[j * n + i] = link(s, ctx, members[i]!, members[j]!, fields);
  }
  return w;
}

/** The link between two depots of a network: -1 where their areas can't touch. */
function link(s: LogisticsState, ctx: Ctx, u: number, v: number, fields = s.fields): number {
  const reach = level(s, ctx, u).radius + level(s, ctx, v).radius + 1;
  if (dist(s.dCol[u]!, s.dRow[u]!, s.dCol[v]!, s.dRow[v]!) > reach) return -1;
  return linkCost(s, u, v, fields);
}

/**
 * Depots porters can walk to from their network's home, depot by depot. Home is
 * the HQ, or the network's oldest depot. A network is made of areas that touch,
 * so a wall of buildings, water or a cliff can run right through one.
 */
function joinedDepots(s: LogisticsState, ctx: Ctx, fields: LogisticsState['fields']): Set<number> {
  const joined = new Set<number>();
  for (const members of s.netAreas.values()) {
    const queue = [homeOf(s, members)];
    joined.add(queue[0]!);
    for (let i = 0; i < queue.length; i++)
      for (const d of members)
        if (!joined.has(d) && link(s, ctx, queue[i]!, d, fields) >= 0) {
          joined.add(d);
          queue.push(d);
        }
  }
  return joined;
}

/**
 * Buildings and sites the player put inside a depot's area that porters can't
 * walk to: their depot can't reach them, or nobody can reach their depot. With
 * `fields`, as it would be if the depots' cost fields were these.
 */
function cutOffSites(s: LogisticsState, ctx: Ctx, fields = s.fields): number[] {
  const joined = joinedDepots(s, ctx, fields);
  const areas = liveAreas(s, ctx);
  const open = new Set(s.sOpen);
  const lost = new Set(s.sHalt);
  const depotSites = new Set(s.bSite);
  const out: number[] = [];
  for (let site = 0; site < s.sCol.length; site++) {
    if (s.sAlive[site] !== 1 || open.has(site) || lost.has(site)) continue;
    const d = s.sDepot[site]!;
    const col = s.sCol[site]!;
    const row = s.sRow[site]!;
    if (d < 0) {
      // Nobody serves it: cut off if it lies in an area, and else simply out of reach.
      if (areas.some((a) => dist(col, row, s.dCol[a]!, s.dRow[a]!) <= level(s, ctx, a).radius))
        out.push(site);
    } else if (!joined.has(d)) out.push(site);
    else if ((fields[d]?.costAt(col, row) ?? 0) < 0) {
      // A depot being built may lie beyond the field: cut off if it was in it, or if the search failed too.
      const beyond = depotSites.has(site) && (s.fields[d]?.costAt(col, row) ?? -1) < 0;
      if (!beyond || s.noWay?.has(site * 65536 + d)) out.push(site);
    }
  }
  return out;
}

/** The way porters walk to a building or a depot. */
export interface Way {
  /**
   * Where it starts, as [col, row]: the depot that serves the building; for a
   * depot, the one before it on the way from its network's home.
   */
  from: [number, number];
  /** Steps on foot, and as the crow flies. */
  steps: number;
  straight: number;
}

/** What a building put on a tile would do to the ways around it. */
export interface WayCheck {
  /** Buildings and sites porters could no longer walk to, as [col, row]. */
  closes: [number, number][];
  /** Porters couldn't walk to the new building itself. */
  self: boolean;
  /** The way to the new building; null where no depot would serve it, or none can be walked. */
  way: Way | null;
  /** Buildings, sites and depots with more steps to walk than now, from the same depot: depots first, then most added. */
  longer: { col: number; row: number; from: [number, number]; before: number; after: number }[];
}

/** The tiles from depot a to depot b, from either's cost field (see `linkCost`), or null. */
function linkPath(s: LogisticsState, a: number, b: number, fields = s.fields): Int32Array | null {
  const out = fields[a]?.pathFromOrigin(s.dCol[b]!, s.dRow[b]!);
  if (out) return out;
  return fields[b]?.pathToOrigin(s.dCol[a]!, s.dRow[a]!) ?? null;
}

/** The home of a network's area depots: the HQ, or the oldest. */
const homeOf = (s: LogisticsState, members: readonly number[]): number =>
  members.includes(s.hq) ? s.hq : members[0]!;

/** The area depot whose own site this is, or -1. */
const areaDepotAt = (s: LogisticsState, ctx: Ctx, site: number): number =>
  liveAreas(s, ctx).find((d) => s.dSite[d] === site) ?? -1;

/**
 * Each area depot's neighbour on the way to its network's home; none for a home
 * itself. Whether a depot has porters doesn't matter: the way leads by it.
 */
function towardsHome(s: LogisticsState, ctx: Ctx, fields = s.fields): Towards {
  const cost = new Map<number, number>();
  const next = new Map<number, number>();
  for (const members of s.netAreas.values()) {
    const home = homeOf(s, members);
    const ways = towards(members, linkGraph(s, ctx, members, fields), home);
    for (const [d, c] of ways.cost) cost.set(d, c);
    for (const [d, n] of ways.next) next.set(d, n);
  }
  return { cost, next };
}

/** Steps from depot a to depot b of its network, over the depots between where that is the cheaper way; -1 = none. */
function relaySteps(
  s: LogisticsState,
  ctx: Ctx,
  a: number,
  b: number,
  fields: LogisticsState['fields'],
): number {
  const members = s.netAreas.get(s.dNetwork[a]!) ?? [];
  const { next } = towards(members, linkGraph(s, ctx, members, fields), a);
  let steps = 0;
  for (let at = b; at !== a; at = next.get(at)!) {
    if (!next.has(at)) return -1;
    steps += linkPath(s, next.get(at)!, at, fields)?.length ?? 0;
  }
  return steps;
}

/** The way porters walk to a site, with its tiles; null for a home depot, and where there is none. */
function wayTo(s: LogisticsState, ctx: Ctx, site: number): (Way & { tiles: Int32Array }) | null {
  const d = areaDepotAt(s, ctx, site);
  const from = d >= 0 ? (towardsHome(s, ctx).next.get(d) ?? -1) : s.sDepot[site]!;
  if (from < 0) return null;
  const [col, row] = [s.sCol[site]!, s.sRow[site]!];
  const tiles = d >= 0 ? linkPath(s, from, d) : (s.fields[from]?.pathFromOrigin(col, row) ?? null);
  return tiles && { ...wayFrom(s, from, col, row, tiles.length), tiles };
}

const wayFrom = (s: LogisticsState, d: number, col: number, row: number, steps: number): Way => ({
  from: [s.dCol[d]!, s.dRow[d]!],
  steps,
  straight: dist(s.dCol[d]!, s.dRow[d]!, col, row),
});

/** What porters would walk further to with these cost fields than they do now. */
function longerWays(s: LogisticsState, ctx: Ctx, fields: LogisticsState['fields']): WayCheck['longer'] {
  const out: WayCheck['longer'] = [];
  const areas = new Map(liveAreas(s, ctx).map((d) => [s.dSite[d]!, d]));
  const open = new Set(s.sOpen);
  const { next } = towardsHome(s, ctx);
  for (let site = 0; site < s.sCol.length; site++) {
    if (s.sAlive[site] !== 1 || open.has(site)) continue;
    const [col, row] = [s.sCol[site]!, s.sRow[site]!];
    const d = areas.get(site);
    const from = d === undefined ? s.sDepot[site]! : (next.get(d) ?? -1);
    if (from < 0 || (fields[from] === s.fields[from] && (d === undefined || fields[d] === s.fields[d])))
      continue;
    const steps = (f: LogisticsState['fields']) =>
      (d === undefined ? f[from]?.pathFromOrigin(col, row) : linkPath(s, from, d, f))?.length ?? -1;
    const before = steps(s.fields);
    let after = steps(fields);
    if (d !== undefined && before >= 0 && (after < 0 || after > before))
      after = relaySteps(s, ctx, from, d, fields);
    if (before >= 0 && after > before)
      out.push({ col, row, from: [s.dCol[from]!, s.dRow[from]!], before, after });
  }
  const depots = new Set([...areas.values()].map((d) => depotTile(s, d)));
  const last = (w: (typeof out)[number]) => (depots.has(w.row * s.width + w.col) ? 0 : 1);
  return out.sort((a, b) => last(a) - last(b) || b.after - b.before - (a.after - a.before));
}

/** How far from a new building `waysStayJoined` looks for a way round it. */
const ROUND_IT = 4;

/**
 * Whether all the open ground right around a new building still joins up close
 * by, so that it closes no way. Most places pass, and spare `checkWays` the
 * cost fields no way of which leads through here. (A way round that only just leaves a far depot's field is
 * missed; the alert still tells of that one once it stands.) `walls`: the building's own tiles.
 */
function waysStayJoined(ctx: Ctx, col: number, row: number, walls: ReadonlyMap<number, number>): boolean {
  const { layers } = ctx.service('world');
  const width = layers.widthTiles;
  const p = profileOf(ctx);
  const around: number[] = [];
  for (let r = row - 2; r <= row + 2; r++)
    for (let c = col - 2; c <= col + 2; c++)
      if (
        layers.inBounds(c, r) &&
        dist(c, r, col, row) <= 2 &&
        !walls.has(r * width + c) &&
        walkable(ctx, c, r)
      )
        around.push(r * width + c);
  if (around.length === 0) return false;
  const seen = new Set<number>([around[0]!]);
  // A set's own order: tiles added while going through it come last.
  for (const tile of seen) {
    const c = tile % width;
    const r = (tile - c) / width;
    for (const [dc, dr] of offsetSteps(r)) {
      const next = (r + dr) * width + c + dc;
      if (!layers.inBounds(c + dc, r + dr) || seen.has(next) || walls.has(next)) continue;
      if (dist(c + dc, r + dr, col, row) > ROUND_IT) continue;
      if (pf(ctx).stepCost(p, c, r, c + dc, r + dr) > 0) seen.add(next);
    }
  }
  return around.every((tile) => seen.has(tile));
}

/**
 * Depots of `near` with a way to a building, a site or another depot that leads
 * over tiles a new building would take. Every other way stays as it is.
 */
function depotsCrossed(
  s: LogisticsState,
  ctx: Ctx,
  near: readonly number[],
  walls: ReadonlyMap<number, number>,
): Set<number> {
  const crosses = (path: Int32Array | null | undefined) => path?.some((t) => walls.has(t)) ?? false;
  const out = new Set<number>();
  for (const d of near) {
    const field = s.fields[d];
    if (s.depotSites[d]!.some((site) => crosses(field?.pathFromOrigin(s.sCol[site]!, s.sRow[site]!))))
      out.add(d);
    for (const e of s.netAreas.get(s.dNetwork[d]!) ?? []) {
      if (e === d || (out.has(d) && out.has(e)) || link(s, ctx, d, e) < 0) continue;
      if (crosses(field?.pathFromOrigin(s.dCol[e]!, s.dRow[e]!))) out.add(d).add(e);
    }
  }
  return out;
}

/**
 * The ways as they would be with a building on a tile, turned by `rotation`.
 * `radius`: the area it would have, for a depot.
 */
function checkWays(
  s: LogisticsState,
  ctx: Ctx,
  col: number,
  row: number,
  rotation: number,
  radius: number,
): WayCheck {
  const { layers } = ctx.service('world');
  const door = doorOfRotation(rotation);
  const walls = new Map<number, number>([[row * s.width + col, door + 1]]);
  offsetSteps(row).forEach(([dc, dr], d) => {
    if (d !== door && layers.inBounds(col + dc, row + dr))
      walls.set((row + dr) * s.width + col + dc, FOOTPRINT_WALL);
  });
  const fields = [...s.fields];
  const stayJoined = waysStayJoined(ctx, col, row, walls);
  const around = liveAreas(s, ctx).filter((d) => {
    const r = fieldRadius(s, ctx, d);
    return Math.abs(s.dCol[d]! - col) <= r + 1 && Math.abs(s.dRow[d]! - row) <= r + 1;
  });
  const fieldWith = (d: number) =>
    pf(ctx).field(profileOf(ctx), s.dCol[d]!, s.dRow[d]!, fieldRadius(s, ctx, d), walls);
  for (const d of stayJoined ? depotsCrossed(s, ctx, around, walls) : around) fields[d] = fieldWith(d);
  const before = new Set(stayJoined ? [] : cutOffSites(s, ctx));
  const joined = joinedDepots(s, ctx, fields);
  const [doorCol, doorRow] = [col + offsetSteps(row)[door]![0], row + offsetSteps(row)[door]![1]];
  const near = liveAreas(s, ctx).filter(
    (d) => dist(col, row, s.dCol[d]!, s.dRow[d]!) <= level(s, ctx, d).radius + (radius > 0 ? radius + 1 : 0),
  );
  const reach = near.filter((d) => joined.has(d) && (fields[d]?.costAt(doorCol, doorRow) ?? -1) >= 0);
  let from = -1;
  if (radius > 0) {
    // A depot: the neighbour it has the shortest way home by, in the HQ's network if it touches that.
    const { cost } = towardsHome(s, ctx, fields);
    const far = (d: number) => (cost.get(d) ?? 0) + fields[d]!.costAt(doorCol, doorRow);
    const main = reach.filter((d) => s.hq >= 0 && s.dNetwork[d] === s.dNetwork[s.hq]);
    for (const d of main.length > 0 ? main : reach) if (from < 0 || far(d) < far(from)) from = d;
  } else {
    // As `coverDepot` chooses.
    const far = (d: number) => dist(col, row, s.dCol[d]!, s.dRow[d]!) + (staffOf(s, d) > 0 ? 0 : 1 << 20);
    for (const d of reach) if (from < 0 || far(d) < far(from)) from = d;
  }
  const field = from < 0 ? null : fields[from] === s.fields[from] ? fieldWith(from) : fields[from]!;
  const steps = field?.pathFromOrigin(col, row)?.length ?? -1;
  return {
    closes: (stayJoined ? [] : cutOffSites(s, ctx, fields))
      .filter((site) => !before.has(site))
      .map((site) => [s.sCol[site]!, s.sRow[site]!]),
    self: near.length > 0 && reach.length === 0,
    way: steps < 0 ? null : wayFrom(s, from, col, row, steps),
    longer: longerWays(s, ctx, fields),
  };
}

/**
 * Depot d's cost field was made again: update its links in the cached graphs,
 * and drop the cached paths only if a link really changed (worn paths remake
 * fields often, and most remakes change no link between depots).
 */
function linksChanged(s: LogisticsState, ctx: Ctx, d: number): void {
  const cache = towardsCaches.get(s);
  if (!cache) return;
  let changed = false;
  for (const [members, w] of cache.graphs) {
    const i = members.indexOf(d);
    if (i < 0) continue;
    const n = members.length;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const c = link(s, ctx, d, members[j]!);
      if (c === w[i * n + j]) continue;
      w[i * n + j] = w[j * n + i] = c;
      changed = true;
    }
  }
  if (changed) cache.paths.clear();
}

/**
 * Dijkstra over the members' graph toward `target`. Ties go to the earlier
 * member. A unit's next hop is the next member on the way that `forwards`
 * (by member index), or the target: a depot with nobody in it can't carry
 * units on, so the porter walks on through its area to the one after.
 */
function towards(
  members: number[],
  graph: Int32Array,
  target: number,
  forwards: (i: number) => boolean = () => true,
): Towards {
  const n = members.length;
  const cost = new Map<number, number>([[target, 0]]);
  const next = new Map<number, number>();
  const t = members.indexOf(target);
  if (t < 0) return { cost, next };
  const c = new Float64Array(n);
  const reached = new Uint8Array(n);
  const done = new Uint8Array(n);
  const via = new Int32Array(n).fill(-1);
  reached[t] = 1;
  for (;;) {
    let u = -1;
    for (let i = 0; i < n; i++) {
      if (done[i] || !reached[i]) continue;
      if (u < 0 || c[i]! < c[u]!) u = i;
    }
    if (u < 0) break;
    done[u] = 1;
    const row = u * n;
    for (let v = 0; v < n; v++) {
      if (done[v] || v === u) continue;
      const w = graph[row + v]!;
      if (w < 0) continue;
      const cv = c[u]! + w;
      if (!reached[v] || cv < c[v]!) {
        reached[v] = 1;
        c[v] = cv;
        via[v] = u;
      }
    }
  }
  for (let i = 0; i < n; i++) {
    if (i === t || !reached[i]) continue;
    cost.set(members[i]!, c[i]!);
    let hop = via[i]!;
    while (hop !== t && !forwards(hop)) hop = via[hop]!;
    next.set(members[i]!, members[hop]!);
  }
  return { cost, next };
}

/**
 * The store of area depot d's own group (the depot and its warehouses) a pile
 * at a site goes to: the nearest that allows the good and has room (ties:
 * lowest id); -1 = none.
 */
function groupStore(s: LogisticsState, ctx: Ctx, d: number, site: number, g: number): number {
  let best = -1;
  let bestDist = Infinity;
  for (const e of groupOf(s, d)) {
    if (ruleOf(s, e, g) !== Rule.Allow || !hasRoom(s, ctx, e)) continue;
    const k = dist(s.sCol[site]!, s.sRow[site]!, s.dCol[e]!, s.dRow[e]!);
    if (k < bestDist) {
      best = e;
      bestDist = k;
    }
  }
  return best;
}

/**
 * Where a pile in area d's area is stored: the nearest store of d's own group
 * that allows it and has room, else the cheapest such store elsewhere in the
 * network, warehouses included. -1 = none, and the good waits.
 */
function chooseStore(s: LogisticsState, ctx: Ctx, d: number, site: number, g: number): number {
  const own = groupStore(s, ctx, d, site, g);
  return own >= 0 ? own : storeElsewhere(s, ctx, d, g);
}

/** The store of area depot d's group holding a good that is nearest a tile (ties: lowest id); -1 = none. */
function storeWith(s: LogisticsState, d: number, g: number, col: number, row: number): number {
  let best = -1;
  let bestDist = Infinity;
  for (const e of groupOf(s, d)) {
    if (val(s.dStock, e, g) <= 0) continue;
    const k = dist(col, row, s.dCol[e]!, s.dRow[e]!);
    if (k < bestDist) {
      best = e;
      bestDist = k;
    }
  }
  return best;
}

/**
 * Porter p, just sent out with `way` from its home to `store`, takes one unit
 * of a good from that store to a site or a depot. A porter at home in that
 * store carries it straight off along `leg`; one from elsewhere (a lodge)
 * walks over first, the unit set aside for it.
 */
function dispatch(
  s: LogisticsState,
  p: number,
  way: Int32Array,
  store: number,
  g: number,
  destKind: number,
  dest: number,
  final: number,
  leg: Int32Array,
): void {
  carry(s, p, stockOut(s, store, g));
  s.pGood[p] = g;
  s.pDestKind[p] = destKind;
  s.pDest[p] = dest;
  s.pFinal[p] = final;
  if (way.length === 0) {
    s.pState[p] = Porter.Carry;
    s.pSource[p] = -1;
    setPath(s, p, leg);
  } else {
    s.pState[p] = Porter.Collect;
    s.pSource[p] = store;
    setPath(s, p, way);
  }
}

/**
 * A busy area sends every good it can use to its own sites first, so the areas
 * further out would only ever get what it has no use for. After relayTurn jobs
 * of its own its next porter goes to another area that lacks something it has.
 */
function fairRelays(
  s: LogisticsState,
  ctx: Ctx,
  order: number[],
  hasIdle: (d: number) => boolean,
  relay: (src: number, x: number, g: number, paths: Towards) => boolean,
): void {
  const { relayTurn } = ctx.config;
  if (relayTurn === 0 || !s.dLocal) return;
  const due = order.filter((d) => (s.dLocal![d] ?? 0) >= relayTurn && hasIdle(d));
  if (due.length === 0) return;
  const open: number[][] = s.dLevel.map(() => []);
  for (let i = 0; i < s.rSite.length; i++) {
    const d = s.sDepot[s.rSite[i]!]!;
    if (d >= 0 && s.rOpen[i]! > 0) add(open, d, s.rGood[i]!, s.rOpen[i]!);
  }
  const lacks = (x: number, g: number) => val(open, x, g) - groupStock(s, x, g) - val(s.dInbound, x, g) > 0;
  const spare = (e: number, g: number) => groupStock(s, e, g) - val(open, e, g) > 0 && staffOf(s, e) > 0;
  const first = firstGoods(s, ctx);
  const marked = firstNeeds(s);
  const send = (d: number): void => {
    const members = s.netAreas.get(s.dNetwork[d]!) ?? [];
    const n = members.length;
    // Areas and goods take turns, so one that always lacks something can't have every trip.
    const turn = ctx.tick % Math.max(1, n);
    const rank = (x: number) => (members.indexOf(x) - turn + n) % n;
    const others = members
      .filter((x) => x !== d)
      .sort((a, b) => s.dPriority[b]! - s.dPriority[a]! || rank(a) - rank(b));
    for (const x of others) {
      const turned = s.goods.map((_, k) => (k + ctx.tick) % s.goods.length);
      for (const g of [...first, ...turned]) {
        if (
          !lacks(x, g) ||
          heldBack(s, s.dNetwork[d]!, g) ||
          groupStock(s, d, g) - (marked ? val(marked, d, g) : 0) <= 0
        )
          continue;
        const paths = towardsCached(s, ctx, members, x);
        const cost = paths.cost.get(d);
        if (cost === undefined) break;
        // One nearer by with some to spare brings it anyway.
        if (members.some((e) => e !== d && e !== x && (paths.cost.get(e) ?? cost) < cost && spare(e, g)))
          continue;
        if (relay(d, x, g, paths)) return;
      }
    }
  };
  for (const d of due) send(d);
}

/** Which sites are served first: 0 = marked First, 1 = ahead of the rest, 2 = all others, oldest request first. */
const siteRank = (s: LogisticsState, site: number): number =>
  s.sFirst?.includes(site) ? 0 : s.sAhead?.includes(site) ? 1 : 2;

/** Units of a good other sites of the network wait for that come before a site's own (see NetworkService.before). */
function askedBefore(s: LogisticsState, site: number, good: string, anyRank = false): number {
  const g = s.goodIndex.get(good);
  const d = s.sDepot[site] ?? -1;
  if (g === undefined || d < 0) return 0;
  const mine = s.rSite.findIndex((x, i) => x === site && s.rGood[i] === g && s.rOpen[i]! > 0);
  const own = siteRank(s, site);
  return s.rSite.reduce((n, x, i) => {
    if (x === site || s.rGood[i] !== g || s.rOpen[i] === 0) return n;
    const e = s.sDepot[x]!;
    if (e < 0 || s.dNetwork[e] !== s.dNetwork[d]) return n;
    if (anyRank) return n + s.rOpen[i]!;
    const rank = siteRank(s, x);
    return rank < own || (rank === own && (mine < 0 || i < mine)) ? n + s.rOpen[i]! : n;
  }, 0);
}

/** The goods porters carry before all others. */
const firstGoods = (s: LogisticsState, ctx: Ctx): number[] =>
  ctx.config.firstGoods.map((good) => s.goodIndex.get(good) ?? -1).filter((g) => g >= 0);

/**
 * Per area and good: units its First sites, and those ahead of the rest
 * (unless `firstOnly`), still need brought. Null when there are none.
 */
function firstNeeds(s: LogisticsState, firstOnly = false): number[][] | null {
  const sites = [...(s.sFirst ?? []), ...(firstOnly ? [] : (s.sAhead ?? []))];
  if (sites.length === 0) return null;
  const out: number[][] = s.dLevel.map(() => []);
  for (let i = 0; i < s.rSite.length; i++) {
    const d = s.sDepot[s.rSite[i]!]!;
    if (d >= 0 && s.rOpen[i]! > 0 && sites.includes(s.rSite[i]!)) add(out, d, s.rGood[i]!, s.rOpen[i]!);
  }
  return out;
}

function assignJobs(s: LogisticsState, ctx: Ctx): void {
  // Idle porters by home: a depot or a porter lodge.
  const idle: number[][] = s.dLevel.map(() => []);
  for (let p = s.pState.length - 1; p >= 0; p--)
    if (s.pState[p] === Porter.Idle && onlyOf(s, p) < 0) idle[s.pDepot[p]!]!.push(p);
  // 0. Porter stations: a building's own porters serve it first.
  if (s.pOnly)
    for (let p = 0; p < s.pState.length; p++)
      if (s.pState[p] === Porter.Idle && onlyOf(s, p) >= 0) stationJob(s, ctx, p);
  /** Does area depot d's pool (its own porters and its lodges') have anyone in? */
  const hasIdle = (d: number): boolean => groupOf(s, d).some((h) => idle[h]!.length > 0);
  /**
   * Send out a porter of area d's pool for a job that starts at a tile: from
   * the home (the depot or one of its lodges) that is the cheapest walk away
   * (ties: lowest id). Returns it and its way there; null = nobody can go.
   */
  const take = (d: number, col: number, row: number): { p: number; way: Int32Array } | null => {
    let home = -1;
    let best = Infinity;
    for (const h of groupOf(s, d)) {
      if (idle[h]!.length === 0) continue;
      const here = s.dCol[h] === col && s.dRow[h] === row;
      const c = here ? 0 : (s.fields[h]?.costAt(col, row) ?? -1);
      if (c >= 0 && c < best) {
        home = h;
        best = c;
      }
    }
    if (home < 0) return null;
    const here = s.dCol[home] === col && s.dRow[home] === row;
    const way = here ? new Int32Array(0) : s.fields[home]!.pathFromOrigin(col, row)!;
    const p = idle[home]!.pop()!;
    leaveDepot(s, p);
    return { p, way };
  };
  const order = depotOrder(s, ctx);

  // Stores that got too full. A porter carries surplus off before any other
  // work of the area but what a First site there waits for, or a busy depot
  // would never get round to it.
  markOverflow(s, ctx);
  const over = (d: number) => groupOf(s, d).filter((e) => s.dOver?.[e] === 1);
  /** Send up to `count` porters of area d off with surplus, the biggest first. */
  const pushSurplus = (d: number, count: number): void => {
    const stores = over(d);
    if (stores.length === 0) return;
    const open: number[] = [];
    for (let i = 0; i < s.rSite.length; i++)
      if (s.sDepot[s.rSite[i]!] === d) open[s.rGood[i]!] = (open[s.rGood[i]!] ?? 0) + s.rOpen[i]!;
    let left = count;
    for (const e of stores) {
      const surplus = s.dStock[e]!.map((n, g) => ({ g, n: n - (open[g] ?? 0) }))
        .filter((x) => x.n > 0)
        .sort((a, b) => b.n - a.n || a.g - b.g);
      // Goods on their way out no longer count, so this stops by itself at toPercent.
      for (const x of surplus) {
        while (left > 0 && x.n > 0 && hasIdle(d) && fillOf(s, ctx, e) > ctx.config.overflow.toPercent) {
          const to = overflowStore(s, ctx, e, x.g);
          const leg = to < 0 ? null : depotPath(s, ctx, e, to);
          if (!leg) break;
          const job = take(d, s.dCol[e]!, s.dRow[e]!);
          if (!job) break;
          add(s.dIncoming, to, x.g, 1);
          dispatch(s, job.p, job.way, e, x.g, DEST_DEPOT, to, OVERFLOW, leg);
          x.n--;
          left--;
        }
      }
    }
  };
  /**
   * Does a First site in area d still wait for something that lies in its
   * stores, and can get it? Then the porters there have better things to do.
   */
  const firstWaits = (d: number): boolean =>
    !!s.sFirst?.some((site) => s.sDepot[site] === d) &&
    s.rSite.some(
      (site, i) =>
        s.rOpen[i]! > 0 &&
        s.sDepot[site] === d &&
        s.sFirst!.includes(site) &&
        groupStock(s, d, s.rGood[i]!) > 0 &&
        mayGet(s, site, s.rGood[i]!) &&
        (s.fields[d]?.costAt(s.sCol[site]!, s.sRow[site]!) ?? -1) >= 0,
    );
  if (s.dOver?.includes(1)) {
    const pushing = new Set<number>();
    for (let p = 0; p < s.pState.length; p++)
      if (s.pFinal[p] === OVERFLOW && s.pState[p] !== Porter.Gone) pushing.add(parentOf(s, s.pDepot[p]!));
    for (const d of order) if (!pushing.has(d) && hasIdle(d) && !firstWaits(d)) pushSurplus(d, 1);
  }

  /** Send a porter of area `src` with a unit for area `x`, one hop along `paths`. False = nobody or nothing could go. */
  const relay = (src: number, x: number, g: number, paths: Towards): boolean => {
    // Relays don't check the hop's room: the unit only passes through, and
    // waiting on a full depot in the middle would stall the whole chain.
    const hop = paths.next.get(src)!;
    const store = storeWith(s, src, g, s.dCol[hop]!, s.dRow[hop]!);
    if (store < 0) return false;
    const leg = depotPath(s, ctx, store, hop);
    if (!leg) return false;
    const own = take(src, s.dCol[store]!, s.dRow[store]!);
    // With everybody out, someone idle at the next depot walks over and fetches it,
    // unless a First site at home waits for them.
    const fetch = !own && ctx.config.relayFetch && !firstWaits(hop);
    const job = own ?? (fetch ? take(hop, s.dCol[store]!, s.dRow[store]!) : null);
    if (!job) return false;
    add(s.dIncoming, hop, g, 1);
    add(s.dInbound, x, g, 1);
    dispatch(s, job.p, job.way, store, g, DEST_DEPOT, hop, x, leg);
    countTrip(s, src, hop);
    // A fetched unit is no trip of the source's own porters: they still owe one.
    if (own && s.dLocal) s.dLocal[src] = 0;
    return true;
  };
  fairRelays(s, ctx, order, hasIdle, relay);
  /** An area's porter took a job for its own area. */
  const didLocal = (d: number): void => {
    if (ctx.config.relayTurn === 0 || (s.netAreas.get(s.dNetwork[d]!)?.length ?? 0) < 2) return;
    const n = (s.dLocal ??= []);
    while (n.length <= d) n.push(0);
    n[d] = Math.min(n[d]! + 1, ctx.config.relayTurn);
  };

  /** Open units per area; `s.openByNet` gets those per network. */
  const countOpen = (): number[][] => {
    s.openByNet.clear();
    const openAt: number[][] = s.dLevel.map(() => []);
    for (let i = 0; i < s.rSite.length; i++) {
      const d = s.sDepot[s.rSite[i]!]!;
      if (s.rOpen[i] === 0 || d < 0) continue;
      const key = s.dNetwork[d]! * 4096 + s.rGood[i]!;
      s.openByNet.set(key, (s.openByNet.get(key) ?? 0) + s.rOpen[i]!);
      add(openAt, d, s.rGood[i]!, s.rOpen[i]!);
    }
    return openAt;
  };
  /**
   * Move units one hop at a time toward the areas that ask for them: these
   * goods, or all. `marked`: only First sites and those ahead are counted, and
   * the good an area lacks the least of goes first: one tool before eight flour.
   */
  const relays = (openAt: number[][], only?: readonly number[], marked = false): void => {
    const { relayFetch } = ctx.config;
    for (const [, members] of [...s.netAreas].sort((a, b) => a[0] - b[0])) {
      if (members.length < 2) continue;
      if (relayFetch && !members.some(hasIdle)) continue;
      const spare = (e: number, g: number): boolean => groupStock(s, e, g) - val(openAt, e, g) > 0;
      // Per good: the staffed areas that had some to spare when first asked.
      // Relays only ever take from stock, so no other can come to have any.
      const spares: number[][] = [];
      const sparing = (g: number): number[] =>
        (spares[g] ??= members.filter((e) => spare(e, g) && staffOf(s, e) > 0));
      // Within a priority, the depot served first takes turns tick by tick, so one
      // busy flow can't keep a shared porter forever (other goods would starve).
      const turn = ctx.tick % members.length;
      const rank = (d: number) => (members.indexOf(d) - turn + members.length) % members.length;
      const byPriority = [...members].sort((a, b) => s.dPriority[b]! - s.dPriority[a]! || rank(a) - rank(b));
      for (const x of byPriority) {
        const goods = openAt[x]!;
        let paths: Towards | null = null;
        const turns = marked
          ? [...(only ?? goods.keys())].sort((a, b) => (goods[a] ?? 0) - (goods[b] ?? 0) || a - b)
          : (only ?? goods.keys());
        for (const g of turns) {
          let deficit = (goods[g] ?? 0) - groupStock(s, x, g) - val(s.dInbound, x, g);
          if (deficit <= 0) continue;
          // What is kept for a site that is ahead travels only with the marked ones.
          if (!marked && heldBack(s, s.dNetwork[x]!, g)) continue;
          // Nothing to do unless some depot has spare stock and, where only its own porters go, one of them in.
          if (!sparing(g).some((e) => e !== x && (relayFetch || hasIdle(e)) && spare(e, g))) continue;
          while (deficit > 0) {
            paths ??= towardsCached(s, ctx, members, x);
            let src = -1;
            // A depot with nobody in it can't send anything: its stock waits for porters.
            for (const e of sparing(g)) {
              if (e === x || !paths.next.has(e) || !spare(e, g)) continue;
              if (src < 0 || paths.cost.get(e)! < paths.cost.get(src)!) src = e;
            }
            // Only ever from the nearest stock. If its porters are busy (and the
            // next depot's too, where those fetch), wait for them: pulling from farther away instead leaves units mid-chain, they
            // stop counting as inbound and the deficit pulls yet more.
            if (src < 0 || !(hasIdle(src) || (relayFetch && hasIdle(paths.next.get(src)!)))) break;
            if (!relay(src, x, g, paths)) break;
            deficit--;
          }
        }
      }
    }
  };
  /** Per area: how many of each good the network's other areas wait for and no store has to spare. */
  const missing = (openAt: number[][]): number[][] => {
    const out: number[][] = s.dLevel.map(() => []);
    for (const members of s.netAreas.values()) {
      if (members.length < 2) continue;
      for (let g = 0; g < s.goods.length; g++) {
        let lack = 0;
        const own = members.map((x) => {
          const short = val(openAt, x, g) - groupStock(s, x, g) - val(s.dInbound, x, g);
          lack += short;
          return Math.max(0, short);
        });
        members.forEach((x, k) => {
          if (lack - own[k]! > 0) add(out, x, g, lack - own[k]!);
        });
      }
    }
    return out;
  };
  /**
   * Bring doorstep piles into a store, when something pulls them: all of them,
   * or only `these` goods and what other areas wait for (`due`, used up here).
   */
  const collect = (these?: number[], due?: number[][]): void => {
    for (const d of order) {
      const field = s.fields[d];
      if (!field) continue;
      for (const site of s.depotSites[d]!) {
        if (!hasIdle(d)) break;
        if (site === s.dSite[d] || field.costAt(s.sCol[site]!, s.sRow[site]!) < 0) continue;
        const pile = s.sPile[site]!;
        for (const g of pileOrder(s, site)) {
          if (!hasIdle(d)) break;
          let avail = pile[g]! - val(s.sTaken, site, g);
          if (these && !these.includes(g)) avail = Math.min(avail, val(due!, d, g));
          while (avail > 0 && hasIdle(d) && wanted(s, ctx, s.dNetwork[d]!, g)) {
            // The nearest of the depot's own stores that takes it, else a neighbour that does.
            const to = chooseStore(s, ctx, d, site, g);
            if (to < 0) break;
            const job = take(d, s.sCol[site]!, s.sRow[site]!);
            if (!job) break;
            startFetch(s, job.p, site, g, DEST_DEPOT, to, job.way);
            if (due) add(due, d, g, -1);
            avail--;
          }
        }
      }
    }
  };

  // Before anything else, food on its way to other areas and into the stores, and
  // goods other areas wait for that lie on a doorstep here: a busy area would
  // never get round to those. Among food, what First sites wait for goes first.
  const first = firstGoods(s, ctx);
  const openBefore = countOpen();
  const markedFood = first.length > 0 ? firstNeeds(s, true) : null;
  if (markedFood) relays(markedFood, first, true);
  if (first.length > 0) relays(openBefore, first);
  // Then what First sites wait for. Counting only their needs, an area has
  // everything else to spare, also what its own sites want.
  const marked = firstNeeds(s);
  if (marked) relays(marked, undefined, true);
  collect(first, missing(openBefore));

  // 1. Requests in each depot's own area: from its stores' stock, or straight from a doorstep nearby.
  const openHere: number[][] = s.dLevel.map(() => []);
  for (let i = 0; i < s.rSite.length; i++) {
    const d = s.sDepot[s.rSite[i]!]!;
    if (s.rOpen[i] !== 0 && d >= 0 && (hasIdle(d) || s.rSite[i] === s.dSite[d])) openHere[d]!.push(i);
  }
  // Food and the like (for First sites before others), then what First sites want,
  // then those ahead of the rest, then the oldest. First sites take turns: the
  // one that has waited longest for something there is goes first. It gets what
  // it asks the least of first: its one tool must not wait for eight units of
  // flour that are no use without it.
  const rank = (i: number) => {
    const site = siteRank(s, s.rSite[i]!);
    if (first.includes(s.rGood[i]!)) return site === 0 ? 0 : 1;
    return 2 + site;
  };
  if (first.length > 0 || marked)
    openHere.forEach((list, d) => {
      // Per First site: its oldest order the stores here can fill.
      const turns = new Map<number, number>();
      for (const i of list)
        if (rank(i) === 2 && !turns.has(s.rSite[i]!) && groupStock(s, d, s.rGood[i]!) > 0)
          turns.set(s.rSite[i]!, i);
      const turn = (i: number) => turns.get(s.rSite[i]!) ?? s.rSite.length;
      list.sort(
        (a, b) =>
          rank(a) - rank(b) || (rank(a) === 2 ? turn(a) - turn(b) || s.rOpen[a]! - s.rOpen[b]! : 0) || a - b,
      );
    });
  for (const d of order) {
    const field = s.fields[d];
    if (!field) continue;
    for (const i of openHere[d]!) {
      // The depot's own site (the HQ's quarters): handed over from stock, no walk.
      if (s.rSite[i] === s.dSite[d]) {
        const g = s.rGood[i]!;
        while (s.rOpen[i]! > 0 && val(s.dStock, d, g) > 0 && mayGet(s, s.rSite[i]!, g)) {
          stockOut(s, d, g);
          s.rOpen[i]!--;
          ctx.emit('network/delivered', { site: s.dSite[d]!, good: s.goods[g]!, amount: 1 });
        }
        continue;
      }
      if (!hasIdle(d)) break;
      const site = s.rSite[i]!;
      const far = field.costAt(s.sCol[site]!, s.sRow[site]!) < 0;
      if (far && !buildingDepot(s, site)) continue;
      const g = s.rGood[i]!;
      while (s.rOpen[i]! > 0 && hasIdle(d) && mayGet(s, site, g)) {
        const store = storeWith(s, d, g, s.sCol[site]!, s.sRow[site]!);
        if (store >= 0) {
          const leg = pathToSite(s, ctx, store, site);
          if (!leg) break;
          const job = take(d, s.dCol[store]!, s.dRow[store]!);
          if (!job) break;
          dispatch(s, job.p, job.way, store, g, DEST_SITE, site, -1, leg);
          didLocal(d);
          s.rOpen[i]!--;
          continue;
        }
        // A far site gets its goods from the depot's stock only.
        if (far) break;
        let src = -1;
        let best = Infinity;
        for (const other of s.depotSites[d]!) {
          if (val(s.sPile, other, g) - val(s.sTaken, other, g) <= 0) continue;
          if (field.costAt(s.sCol[other]!, s.sRow[other]!) < 0) continue;
          const k = dist(s.sCol[other]!, s.sRow[other]!, s.sCol[site]!, s.sRow[site]!);
          if (k < best) {
            best = k;
            src = other;
          }
        }
        if (src < 0) break;
        const job = take(d, s.sCol[src]!, s.sRow[src]!);
        if (!job) break;
        startFetch(s, job.p, src, g, DEST_SITE, site, job.way);
        didLocal(d);
        s.rOpen[i]!--;
      }
    }
  }

  // 2. Relays, with what is still open after local service.
  const openAt = countOpen();
  relays(openAt);

  // 3. Doorstep piles into a store.
  collect();

  // 4. Nothing else to do: more of a full store's surplus.
  if (s.dOver?.includes(1)) for (const d of order) if (hasIdle(d)) pushSurplus(d, Infinity);

  // 5. Clear out: stock the player wants gone, beyond what the area still asks for.
  if (!s.dRule) return;
  for (const d of order) {
    for (const e of groupOf(s, d)) {
      const rules = s.dRule[e];
      if (!rules || !s.fields[e]) continue;
      for (let g = 0; g < rules.length && hasIdle(d); g++) {
        if (rules[g] !== Rule.Clear) continue;
        let spare = val(s.dStock, e, g) - (e === d ? val(openAt, d, g) : 0);
        while (spare > 0 && hasIdle(d)) {
          const to = storeElsewhere(s, ctx, e, g);
          if (to < 0) break;
          const leg = depotPath(s, ctx, e, to);
          if (!leg) break;
          const job = take(d, s.dCol[e]!, s.dRow[e]!);
          if (!job) break;
          add(s.dIncoming, to, g, 1);
          dispatch(s, job.p, job.way, e, g, DEST_DEPOT, to, -1, leg);
          spare--;
        }
      }
    }
  }
}

/** How full a store is, in percent, goods on their way in counted. A store without storage is never full. */
function fillOf(s: LogisticsState, ctx: Ctx, d: number): number {
  const { storage } = level(s, ctx, d);
  return storage > 0 ? Math.floor(((sum(s.dStock[d]) + sum(s.dIncoming[d])) * 100) / storage) : 0;
}

/** Note which stores have got too full, and which are down again. */
function markOverflow(s: LogisticsState, ctx: Ctx): void {
  const { atPercent, toPercent, types, hq } = ctx.config.overflow;
  if (types.length === 0 && !hq) return;
  for (const d of liveDepots(s)) {
    const was = s.dOver?.[d] === 1;
    const full = fillOf(s, ctx, d);
    const is = !types.includes(typeName(ctx, typeOf(s, d))) && (was ? full > toPercent : full >= atPercent);
    if (is === was) continue;
    const over = (s.dOver ??= []);
    while (over.length <= d) over.push(0);
    over[d] = is ? 1 : 0;
  }
}

/**
 * Where a full store's surplus of a good goes: the nearest warehouse (or the
 * HQ) of its network that takes it and isn't getting full itself. Those its
 * porters reach come first, by the walk; then farther ones, by the way from
 * depot to depot (none across water nobody can cross).
 */
function overflowStore(s: LogisticsState, ctx: Ctx, d: number, g: number): number {
  const field = s.fields[d];
  const { atPercent, types, hq } = ctx.config.overflow;
  if (!field) return -1;
  const area = parentOf(s, d);
  const members = s.netAreas.get(s.dNetwork[d]!) ?? [];
  let best = -1;
  let bestCost = Infinity;
  let far = -1;
  let farCost = Infinity;
  for (const e of s.netDepots.get(s.dNetwork[d]!) ?? []) {
    if (e === d || !(e === s.hq ? hq : types.includes(typeName(ctx, typeOf(s, e))))) continue;
    // A store that stands idle (a warehouse outside every area) gives nothing back.
    if (parentOf(s, e) < 0 || ruleOf(s, e, g) !== Rule.Allow) continue;
    if (!hasRoom(s, ctx, e) || fillOf(s, ctx, e) >= atPercent) continue;
    const c = field.costAt(s.dCol[e]!, s.dRow[e]!);
    if (c >= 0 && c < bestCost) {
      best = e;
      bestCost = c;
    }
    if (c >= 0 || best >= 0) continue;
    const k = towardsCached(s, ctx, members, parentOf(s, e)).cost.get(area) ?? Infinity;
    if (k < farCost) {
      far = e;
      farCost = k;
    }
  }
  return best >= 0 ? best : far;
}

/** After a delivery: take something waiting nearby to a store of its depot instead of walking home empty. */
function backhaul(s: LogisticsState, ctx: Ctx, p: number): boolean {
  const area = parentOf(s, s.pDepot[p]!);
  if (area < 0 || s.dLevel[area]! < 0) return false;
  const col = tileCol(s, s.pTile[p]!);
  const row = tileRow(s, s.pTile[p]!);
  let bestSite = -1;
  let bestGood = -1;
  let bestStore = -1;
  let best = Infinity;
  const only = onlyOf(s, p);
  for (const site of s.depotSites[area]!) {
    if (only >= 0 && site !== only) continue;
    const k = dist(col, row, s.sCol[site]!, s.sRow[site]!);
    if (k > ctx.config.backhaulRadius || k >= best) continue;
    const pile = s.sPile[site]!;
    for (const g of pileOrder(s, site)) {
      if (pile[g]! - val(s.sTaken, site, g) <= 0 || !wanted(s, ctx, s.dNetwork[area]!, g)) continue;
      const to = groupStore(s, ctx, area, site, g);
      if (to < 0) continue;
      bestSite = site;
      bestGood = g;
      bestStore = to;
      best = k;
      break;
    }
  }
  if (bestSite < 0) return false;
  const path = pf(ctx).route(profileOf(ctx), col, row, s.sCol[bestSite]!, s.sRow[bestSite]!);
  if (!path) return false;
  startFetch(s, p, bestSite, bestGood, DEST_DEPOT, bestStore, path);
  return true;
}

function arrive(s: LogisticsState, ctx: Ctx, p: number): void {
  const g = s.pGood[p]!;
  switch (s.pState[p]) {
    case Porter.Fetch: {
      const src = s.pSource[p]!;
      add(s.sTaken, src, g, -1);
      if (!s.sAlive[src] || val(s.sPile, src, g) <= 0) {
        if (s.pDestKind[p] === DEST_SITE) reopen(s, s.pDest[p]!, g);
        else add(s.dIncoming, s.pDest[p]!, g, -1);
        goHome(s, ctx, p);
        return;
      }
      carry(s, p, pileOut(s, src, g));
      ctx.emit('network/pickedUp', { site: src, good: s.goods[g]!, amount: 1 });
      s.pState[p] = Porter.Carry;
      // The last of a torn-down building's pile: the site goes (after the porter counts as carrying, or it would be sent home).
      if (s.sAlive[src] === 2 && sum(s.sPile[src]!) <= 0) removeSite(s, ctx, src);
      const dest = s.pDest[p]!;
      if (s.pDestKind[p] === DEST_DEPOT) {
        setPath(s, p, pathToDepot(s, ctx, s.pTile[p]!, dest));
        return;
      }
      const path = pf(ctx).route(profileOf(ctx), s.sCol[src]!, s.sRow[src]!, s.sCol[dest]!, s.sRow[dest]!);
      if (path) setPath(s, p, path);
      else {
        // No way through: store it at home (or the nearest store with room) and ask again.
        reopen(s, dest, g);
        const to = homeStore(s, ctx, p, g);
        s.pDestKind[p] = DEST_DEPOT;
        s.pDest[p] = to;
        add(s.dIncoming, to, g, 1);
        setPath(s, p, pathToDepot(s, ctx, s.pTile[p]!, to));
      }
      return;
    }
    case Porter.Carry: {
      const dest = s.pDest[p]!;
      if (s.pDestKind[p] === DEST_SITE) {
        ctx.emit('network/delivered', { site: dest, good: s.goods[g]!, amount: 1 });
        s.pGood[p] = -1;
        if (!backhaul(s, ctx, p)) goHome(s, ctx, p);
        return;
      }
      add(s.dIncoming, dest, g, -1);
      stockIn(s, dest, g, 1, carriedDay(s, p));
      if (s.pFinal[p]! >= 0) add(s.dInbound, s.pFinal[p]!, g, -1);
      if (dest === s.pDepot[p]) goIdle(s, p);
      else goHome(s, ctx, p);
      return;
    }
    case Porter.Collect: {
      // At the store: pick up the unit set aside and carry it on.
      const store = s.pSource[p]!;
      const dest = s.pDest[p]!;
      const leg =
        s.pDestKind[p] === DEST_SITE
          ? (pathToSite(s, ctx, store, dest) ??
            pf(ctx).route(profileOf(ctx), s.dCol[store]!, s.dRow[store]!, s.sCol[dest]!, s.sRow[dest]!))
          : pathToDepot(s, ctx, s.pTile[p]!, dest);
      if (!leg) {
        dropJob(s, p);
        goHome(s, ctx, p);
        return;
      }
      s.pState[p] = Porter.Carry;
      s.pSource[p] = -1;
      setPath(s, p, leg);
      return;
    }
    case Porter.Home:
      goIdle(s, p);
      return;
  }
}

function move(s: LogisticsState, ctx: Ctx): void {
  const pathfinding = pf(ctx);
  const profile = profileOf(ctx);
  const { porterSpeed, crowdPercent } = ctx.config;
  for (let p = 0; p < s.pState.length; p++) {
    const st = s.pState[p]!;
    if (st === Porter.Gone || st === Porter.Idle) continue;
    s.pProgress[p]! += porterSpeed;
    const path = s.pPath[p]!;
    while (s.pStep[p]! < path.length) {
      const cur = s.pTile[p]!;
      const next = path[s.pStep[p]!]!;
      let cost = pathfinding.stepCost(
        profile,
        tileCol(s, cur),
        tileRow(s, cur),
        tileCol(s, next),
        tileRow(s, next),
      );
      // The map changed under the path: wade through slowly rather than get stuck.
      if (cost === 0) cost = 1000;
      // Doorsteps and depot yards are meant to be busy: no crowding on the last tile.
      if (s.pStep[p]! < path.length - 1) {
        const n = s.occupancy.get(next) ?? 0;
        cost = Math.floor((cost * (100 + crowdPercent * n * n)) / 100);
      }
      if (s.pProgress[p]! < cost) break;
      s.pProgress[p]! -= cost;
      occ(s, cur, -1);
      occ(s, next, 1);
      s.pTile[p] = next;
      s.pStep[p]!++;
      addWear(s, ctx, next);
    }
    if (s.pStep[p]! >= path.length) {
      s.pProgress[p] = 0;
      arrive(s, ctx, p);
    }
  }
}

/**
 * A building went up or came down on a tile. Cost fields around it are
 * computed again now, and walkers whose way led across it find a new one (one
 * standing on it walks out by the door).
 */
function footprintChanged(s: LogisticsState, ctx: Ctx, col: number, row: number, occupied: boolean): void {
  for (const d of liveDepots(s)) {
    const r = fieldRadius(s, ctx, d);
    if (Math.abs(s.dCol[d]! - col) > r + 1 || Math.abs(s.dRow[d]! - row) > r + 1) continue;
    computeField(s, ctx, d);
  }
  if (!occupied) return;
  // The building's tile and the walls around it.
  const blocked = new Set<number>([row * s.width + col]);
  for (const [dc, dr] of offsetSteps(row)) blocked.add((row + dr) * s.width + col + dc);
  for (let p = 0; p < s.pState.length; p++) {
    const st = s.pState[p]!;
    if (st === Porter.Gone || st === Porter.Idle) continue;
    const path = s.pPath[p]!;
    const end = path.length - 1;
    let crosses = blocked.has(s.pTile[p]!);
    for (let k = s.pStep[p]!; k < end && !crosses; k++) crosses = blocked.has(path[k]!);
    if (!crosses || end < 0) continue;
    const goal = path[end]!;
    const way = pf(ctx).route(
      profileOf(ctx),
      tileCol(s, s.pTile[p]!),
      tileRow(s, s.pTile[p]!),
      tileCol(s, goal),
      tileRow(s, goal),
    );
    if (way) setPath(s, p, way);
  }
}

// --- Path wear --------------------------------------------------------------

function addWear(s: LogisticsState, ctx: Ctx, tile: number, steps = 1): void {
  const col = tileCol(s, tile);
  const row = tileRow(s, tile);
  const chunk = chunkIndex(ctx.service('world').size, col, row);
  let w = s.wear.get(chunk);
  if (!w) {
    w = new Uint16Array(CHUNK_TILES);
    s.wear.set(chunk, w);
  }
  const i = ((row & (CHUNK_SIZE - 1)) << CHUNK_SHIFT) | (col & (CHUNK_SIZE - 1));
  w[i] = Math.min(ctx.config.wear.cap, w[i]! + ctx.config.wear.perStep * steps);
  s.pending.add(tile);
}

function wearAt(s: LogisticsState, ctx: Ctx, col: number, row: number): number {
  const w = s.wear.get(chunkIndex(ctx.service('world').size, col, row));
  return w ? w[((row & (CHUNK_SIZE - 1)) << CHUNK_SHIFT) | (col & (CHUNK_SIZE - 1))]! : 0;
}

function chunkTile(s: LogisticsState, ctx: Ctx, chunk: number, i: number): number {
  const wc = ctx.service('world').size.widthChunks;
  const col = ((chunk % wc) << CHUNK_SHIFT) + (i & (CHUNK_SIZE - 1));
  const row = (Math.floor(chunk / wc) << CHUNK_SHIFT) + (i >> CHUNK_SHIFT);
  return row * s.width + col;
}

/** Every worn tile loses some wear: unused paths grow back. */
function decayWear(s: LogisticsState, ctx: Ctx): void {
  const { decayPercent } = ctx.config.wear;
  if (decayPercent === 0) return;
  for (const chunk of [...s.wear.keys()].sort((a, b) => a - b)) {
    const w = s.wear.get(chunk)!;
    let any = false;
    for (let i = 0; i < CHUNK_TILES; i++) {
      if (w[i] === 0) continue;
      w[i] = Math.max(0, w[i]! - Math.max(1, Math.floor((w[i]! * decayPercent) / 100)));
      s.pending.add(chunkTile(s, ctx, chunk, i));
      if (w[i]! > 0) any = true;
    }
    if (!any) s.wear.delete(chunk);
  }
}

/** Band for a wear value, moving from the current band with hysteresis so paths don't flicker. */
function bandFor(ctx: Ctx, wear: number, current: number): number {
  const { bands, hysteresis } = ctx.config.wear;
  let b = Math.min(current, bands.length);
  while (b < bands.length && wear >= bands[b]!) b++;
  while (b > 0 && wear < bands[b - 1]! - hysteresis) b--;
  return b;
}

/**
 * Write the band layer for tiles whose band changed and tell pathfinding which
 * chunks to rebuild. The layer value is the band, plus (bands + 1) when muddy.
 */
function flushBands(s: LogisticsState, ctx: Ctx): void {
  if (s.pending.size === 0) return;
  const mudOffset = ctx.config.wear.bands.length + 1;
  const size = ctx.service('world').size;
  const changed = new Set<number>();
  for (const tile of [...s.pending].sort((a, b) => a - b)) {
    const col = tileCol(s, tile);
    const row = tileRow(s, tile);
    const cur = s.band.get(col, row);
    const b = bandFor(ctx, wearAt(s, ctx, col, row), cur >= mudOffset ? cur - mudOffset : cur);
    const v = b + (s.muddy && b > 0 && b >= ctx.config.mud.fromBand ? mudOffset : 0);
    if (v === cur) continue;
    s.band.set(col, row, v);
    changed.add(chunkIndex(size, col, row));
  }
  s.pending.clear();
  const pathfinding = pf(ctx);
  for (const chunk of [...changed].sort((a, b) => a - b)) {
    pathfinding.invalidate(chunk);
    markFieldsStale(s, ctx, chunk);
  }
}

// --- Commands ----------------------------------------------------------------

const obj = (d: unknown): Record<string, unknown> | null =>
  typeof d === 'object' && d !== null ? (d as Record<string, unknown>) : null;
const depotArg = (s: LogisticsState, d: unknown): number => {
  const o = obj(d);
  const id = o?.['depot'];
  return isInt(id) && id >= 0 && id < s.dLevel.length && s.dLevel[id]! >= 0 ? id : -1;
};

export interface DepotSnapshot {
  id: number;
  /** Its depot type (e.g. "mountain-depot"); left out for a plain depot and the HQ. */
  type?: string;
  col: number;
  row: number;
  level: number;
  /** The headquarters: never removed or upgraded. */
  hq: boolean;
  /**
   * For an add-on (warehouse, porter lodge): the depot it belongs to, whose
   * network it joins; -1 = outside every area, idle. Left out for a depot.
   */
  parent?: number;
  /** For a depot with add-ons: their ids. */
  addOns?: number[];
  radius: number;
  /** Units the depot can hold, goods on their way in included. */
  storage: number;
  network: number;
  /** The name the player gave the depot's network, if any. */
  networkName?: string;
  staff: number;
  /** Porters of its own at work now: walking to a load, or carrying one. */
  busy: number;
  /** Porters of its own out to fetch a unit from another depot, or on the way back with it. Left out when none. */
  fetching?: number;
  granted: number;
  wanted: number;
  /** The most porters it may want. */
  porterSlots: number;
  priority: number;
  /** Its land was lost: it stands idle until it is won back or falls to ruin. */
  lost?: boolean;
  /** While an upgrade waits for its goods: delivered and needed, per good. */
  upgrading?: Record<string, { have: number; need: number }>;
  stock: Record<string, number>;
  /** Units on their way in to be stored here. */
  incoming: Record<string, number>;
  /** Goods whose store rule isn't allow. */
  rules: Record<string, Exclude<RuleName, 'allow'>>;
  /**
   * Land tiles inside the radius its porters can't walk to (below a cliff,
   * across water), as col, row pairs: the area doesn't serve them. Empty on open ground.
   */
  unserved: number[];
}

export interface LogisticsSnapshot {
  depots: DepotSnapshot[];
  /** Depots being built: col, row, and the area radius they will have. */
  building?: { col: number; row: number; radius: number; type?: string }[];
  /** Walking porters: col, row, good index (-1 = empty hands), porter id, per porter. */
  porters: Int32Array;
  goods: string[];
  /** Goods that go bad in store, and after how many days. */
  keeps?: Record<string, number>;
  /** Doorstep piles: col, row, good index, amount. */
  piles: Int32Array;
  /** Per depot level (index = level reached): the milestone it still waits for, or "". */
  upgradeNeeds?: string[];
  first?: FirstSnapshot;
  /** Buildings and sites in a depot's area that porters can't walk to: col, row pairs. */
  cutOff?: number[];
  /**
   * Depots that want porters and have none while goods in their area wait to
   * be brought or fetched: `sites` are the buildings and sites there, as col, row pairs.
   */
  unmanned?: { depot: number; sites: number[] }[];
}

/** The First switch: what is marked, and which porters were lent for it. */
export interface FirstSnapshot {
  /** How many sites may be marked at once. */
  max: number;
  /** `depot`: whose area it is in, -1 = none. */
  sites: { col: number; row: number; depot: number }[];
  /** A depot or lodge that had no porters, and the one that lent it one; -1 = none had two. */
  lent: { to: number; from: number }[];
  /** Depots First ended at, left without porters while their buildings wait for goods. */
  left: number[];
}

/**
 * Why units a site asked for aren't there yet:
 * - `coming`: a porter is bringing them, or bringing them to the site's area;
 * - `none`: its network has none left to send;
 * - `kept`: what there is goes to a site that is ahead (see NetworkService.ahead);
 * - `busy`: its area has some, and its porters have other work first;
 * - `far`: only other areas have some, and nobody has set out with it yet;
 * - `no-porters`: its area has nobody to carry anything, though its depot wants porters;
 * - `porters-off`: the same, because the player set its depot to no porters;
 * - `no-depot`: no depot's area reaches it;
 * - `no-way`: porters can't walk to it, its depot's area or not (walled in, or across water).
 */
export interface SiteWait {
  good: string;
  units: number;
  why: 'coming' | 'none' | 'kept' | 'busy' | 'far' | 'no-porters' | 'porters-off' | 'no-depot' | 'no-way';
  /** With `kept`, `busy` and `far`: units its network has, in stores and on doorsteps nobody is on the way to. */
  stock?: number;
  /** With `busy`: units the area's porters bring before these: older requests, or only First ones if it is First. */
  ahead?: number;
}

/** Depots without the porters they want, whose area has work for them. */
function unmanned(s: LogisticsState, ctx: Ctx): NonNullable<LogisticsSnapshot['unmanned']> {
  const out: NonNullable<LogisticsSnapshot['unmanned']> = [];
  for (const d of liveAreas(s, ctx)) {
    const group = groupOf(s, d);
    if (staffOf(s, d) > 0 || group.some((e) => s.dGranted[e]! > 0) || !group.some((e) => s.dWanted[e]! > 0))
      continue;
    const sites: number[] = [];
    const waiting = new Set<number>();
    s.rSite.forEach((site, i) => s.rOpen[i]! > 0 && waiting.add(site));
    let work = false;
    for (let site = 0; site < s.sCol.length; site++) {
      if (!s.sAlive[site] || s.sDepot[site] !== d || halted(s, site)) continue;
      // Porters couldn't walk there either way.
      if (site !== s.dSite[d] && (s.fields[d]?.costAt(s.sCol[site]!, s.sRow[site]!) ?? -1) < 0) continue;
      if (s.sAlive[site] === 1) sites.push(s.sCol[site]!, s.sRow[site]!);
      work ||= waiting.has(site) || sum(s.sPile[site]) > 0;
    }
    if (work) out.push({ depot: d, sites });
  }
  return out;
}

/** What a site still waits for, one entry per good and reason, in the order it was asked for. */
function siteWaits(s: LogisticsState, site: number): SiteWait[] {
  const d = s.sDepot[site]!;
  const open = new Map<number, number>();
  const coming = new Map<number, number>();
  const count = (m: Map<number, number>, g: number, n: number) => m.set(g, (m.get(g) ?? 0) + n);
  for (let i = 0; i < s.rSite.length; i++)
    if (s.rSite[i] === site && s.rOpen[i]! > 0) count(open, s.rGood[i]!, s.rOpen[i]!);
  for (let p = 0; p < s.pState.length; p++) {
    const st = s.pState[p]!;
    if (st !== Porter.Fetch && st !== Porter.Carry && st !== Porter.Collect) continue;
    if (s.pDestKind[p] === DEST_SITE && s.pDest[p] === site) count(coming, s.pGood[p]!, 1);
  }
  const out: SiteWait[] = [...coming].map(([g, units]) => ({ good: s.goods[g]!, units, why: 'coming' }));
  /** Units on the doorsteps of an area that nobody is on the way for. */
  const piled = (area: number, g: number) =>
    (s.depotSites[area] ?? []).reduce((n, x) => n + val(s.sPile, x, g) - val(s.sTaken, x, g), 0);
  const held = (area: number, g: number) => groupStock(s, area, g) + piled(area, g);
  const has = (area: number, g: number) => held(area, g) > 0;
  // A depot being built, or the depot itself, may lie outside the field.
  const field = d < 0 ? null : s.fields[d];
  const cutOff =
    !!field &&
    !buildingDepot(s, site) &&
    site !== s.dSite[d] &&
    field.costAt(s.sCol[site]!, s.sRow[site]!) < 0;
  const rank = (x: number) => siteRank(s, x);
  /** Units asked for in area d that come before the site's first request for a good. */
  const ahead = (g: number): number => {
    const mine = s.rSite.findIndex((x, i) => x === site && s.rGood[i] === g && s.rOpen[i]! > 0);
    return s.rSite.reduce((n, x, i) => {
      if (x === site || s.sDepot[x] !== d) return n;
      const before = rank(x) === rank(site) ? i < mine : rank(x) < rank(site);
      return before ? n + s.rOpen[i]! : n;
    }, 0);
  };
  for (const [g, units] of open) {
    const others = d < 0 ? [] : (s.netAreas.get(s.dNetwork[d]!) ?? []).filter((e) => e !== d);
    const why = ((): SiteWait['why'] => {
      if (d < 0) return 'no-depot';
      if (cutOff) return 'no-way';
      if (staffOf(s, d) === 0)
        return groupOf(s, d).some((e) => s.dWanted[e]! > 0) ? 'no-porters' : 'porters-off';
      if ([d, ...others].some((e) => has(e, g)) && !mayGet(s, site, g)) return 'kept';
      if (has(d, g)) return 'busy';
      if (val(s.dInbound, d, g) > 0) return 'coming';
      return others.some((e) => has(e, g)) ? 'far' : 'none';
    })();
    out.push({
      good: s.goods[g]!,
      units,
      why,
      ...(why === 'kept' || why === 'busy' || why === 'far'
        ? { stock: [d, ...others].reduce((n, e) => n + held(e, g), 0) }
        : {}),
      ...(why === 'busy' ? { ahead: ahead(g) } : {}),
    });
  }
  return out;
}

/** The milestone an upgrade to `level` still waits for, or undefined. */
function levelWaitsFor(s: LogisticsState, ctx: Ctx, level: number): string | undefined {
  const name = ctx.config.upgradeMilestones[level];
  return name && !(s.milestones ?? []).includes(name) ? name : undefined;
}

/** Porters per home (a depot or a lodge) bringing their own area a unit from another depot (see `relayFetch`). */
function fetchers(s: LogisticsState): number[] {
  const out = s.dLevel.map(() => 0);
  for (let p = 0; p < s.pState.length; p++) {
    const st = s.pState[p]!;
    if ((st !== Porter.Collect && st !== Porter.Carry) || s.pDestKind[p] !== DEST_DEPOT) continue;
    // Only relays have a final depot, and one sent from its own area ends in another.
    const home = s.pDepot[p]!;
    if (s.pFinal[p]! >= 0 && s.pDest[p] === parentOf(s, home)) out[home]!++;
  }
  return out;
}

function depotSnapshots(s: LogisticsState, ctx: Ctx): DepotSnapshot[] {
  const fetching = fetchers(s);
  const busy = new Array<number>(s.dLevel.length).fill(0);
  s.pState.forEach((st, p) => {
    if (st > Porter.Idle) busy[s.pDepot[p]!]!++;
  });
  return liveDepots(s).map((d) => {
    const stock: Record<string, number> = {};
    s.dStock[d]!.forEach((n, g) => {
      if (n > 0) stock[s.goods[g]!] = n;
    });
    const incoming: Record<string, number> = {};
    s.dIncoming[d]!.forEach((n, g) => {
      if (n > 0) incoming[s.goods[g]!] = n;
    });
    const rules: DepotSnapshot['rules'] = {};
    s.dRule?.[d]?.forEach((r, g) => {
      if (r === Rule.Deny || r === Rule.Clear) rules[s.goods[g]!] = RULE_NAMES[r];
    });
    const group = groupOf(s, d);
    return {
      id: d,
      ...(typeOf(s, d) > 0 ? { type: typeName(ctx, typeOf(s, d)) } : {}),
      col: s.dCol[d]!,
      row: s.dRow[d]!,
      level: s.dLevel[d]!,
      hq: d === s.hq,
      ...(isAddOn(s, ctx, d)
        ? { parent: parentOf(s, d) }
        : group.length > 1
          ? { addOns: group.slice(1) }
          : {}),
      radius: level(s, ctx, d).radius,
      storage: level(s, ctx, d).storage,
      network: s.dNetwork[d]!,
      ...(halted(s, s.dSite[d]!) ? { lost: true } : {}),
      staff: s.dStaff[d]!,
      busy: busy[d]!,
      ...(fetching[d]! > 0 ? { fetching: fetching[d]! } : {}),
      granted: s.dGranted[d]!,
      wanted: s.dWanted[d]!,
      porterSlots: level(s, ctx, d).porterSlots,
      priority: s.dPriority[d]!,
      ...(upgradeGoods(s, ctx, d) ? { upgrading: upgradeGoods(s, ctx, d)! } : {}),
      ...(networkNameOf(s, s.dNetwork[d]!) ? { networkName: networkNameOf(s, s.dNetwork[d]!) } : {}),
      stock,
      incoming,
      rules,
      unserved: unservedTiles(s, ctx, d),
    };
  });
}

/** Unserved tiles per cost field: derived from the field alone, so kept beside the state, not in it. */
const unservedCache = new WeakMap<CostField, number[]>();

function unservedTiles(s: LogisticsState, ctx: Ctx, d: number): number[] {
  const field = s.fields[d];
  if (!field) return [];
  let out = unservedCache.get(field);
  if (!out) unservedCache.set(field, (out = unservedIn(ctx, field, level(s, ctx, d).radius)));
  return [...out];
}

/** Land tiles within `radius` of a field's origin that porters walk on but can't reach from it. */
function unservedIn(ctx: Ctx, field: CostField, radius: number): number[] {
  const out: number[] = [];
  const col0 = field.col;
  const row0 = field.row;
  const { layers } = ctx.service('world');
  for (let row = row0 - radius; row <= row0 + radius; row++) {
    for (let col = col0 - radius - 1; col <= col0 + radius + 1; col++) {
      if (!layers.inBounds(col, row) || dist(col, row, col0, row0) > radius) continue;
      if (field.costAt(col, row) < 0 && walkable(ctx, col, row)) out.push(col, row);
    }
  }
  return out;
}

export const logisticsModule = defineModule<LogisticsState, LogisticsConfig>({
  id: 'logistics',
  needs: ['time', 'world', 'pathfinding'],
  provides: ['network', 'stockLines', 'stores', 'ledger', 'relays', 'outposts', 'storerooms'],
  defaults: LOGISTICS_DEFAULTS,

  init(ctx) {
    checkConfig(ctx.config);
    const world = ctx.service('world');
    const s: LogisticsState = {
      width: world.layers.widthTiles,
      goods: [],
      dLevel: [],
      hq: -1,
      dCol: [],
      dRow: [],
      dWanted: [],
      dGranted: [],
      dStaff: [],
      dPriority: [],
      dNetwork: [],
      dSite: [],
      dFieldStale: [],
      bSite: [],
      bCol: [],
      bRow: [],
      dStock: [],
      dIncoming: [],
      dInbound: [],
      dRule: [],
      sCol: [],
      sRow: [],
      sAlive: [],
      sDepot: [],
      sPile: [],
      sTaken: [],
      rSite: [],
      rGood: [],
      rOpen: [],
      pState: [],
      pDepot: [],
      pTile: [],
      pPath: [],
      pStep: [],
      pProgress: [],
      pGood: [],
      pDestKind: [],
      pDest: [],
      pSource: [],
      pFinal: [],
      keep: new Map(),
      available: new Map(),
      min: new Map(),
      wear: new Map(),
      pending: new Set(),
      muddy: false,
      fieldCursor: 0,
      goodIndex: new Map(),
      fields: [],
      netDepots: new Map(),
      netAreas: new Map(),
      dParent: [],
      groups: new Map(),
      depotSites: [],
      occupancy: new Map(),
      openByNet: new Map(),
      band: world.layers.registerDense({ id: 'path-band', owner: 'logistics', type: 'u8', shown: true }),
    };
    profileOf(ctx); // fail early on an unknown profile
    addBuildVeto(s, ctx);
    if (ctx.config.foundAtStart && world.starts.length > 0) {
      const { col, row } = world.starts[0]!;
      found(s, ctx, col, row);
    }
    return s;
  },

  provide: (s, ctx) => {
    /** A site other modules may give up: not one a depot stands on. */
    const theirs = (site: number) =>
      site >= 0 && site < s.sCol.length && !liveDepots(s).some((d) => s.dSite[d] === site);
    return {
      network: {
        addSite: (col, row, rotation) => addSite(s, ctx, col, row, rotation),
        removeSite(site) {
          if (theirs(site)) removeSite(s, ctx, site);
        },
        abandon(site) {
          if (theirs(site)) abandonSite(s, ctx, site);
        },
        networkOf(site) {
          const d = s.sDepot[site] ?? -1;
          return d >= 0 ? s.dNetwork[d]! : -1;
        },
        stock(network, good) {
          const g = s.goodIndex.get(good);
          if (g === undefined) return 0;
          let n = 0;
          for (const d of s.netDepots.get(network) ?? []) n += val(s.dStock, d, g) + val(s.dIncoming, d, g);
          return n;
        },
        open(network, good) {
          const g = s.goodIndex.get(good);
          return g === undefined ? 0 : (s.openByNet.get(network * 4096 + g) ?? 0);
        },
        target(network, good) {
          const g = s.goodIndex.get(good);
          return g === undefined ? defaultLineOf(ctx, good).max : maxOf(s, ctx, network, g);
        },
        request(site, good, amount) {
          if (!s.sAlive[site] || !isInt(amount) || amount <= 0) return;
          s.rSite.push(site);
          s.rGood.push(goodId(s, good));
          s.rOpen.push(amount);
        },
        withdraw(site, good, amount) {
          const g = s.goodIndex.get(good);
          if (g === undefined || !isInt(amount)) return 0;
          let left = amount;
          for (let i = s.rSite.length - 1; i >= 0 && left > 0; i--) {
            if (s.rSite[i] !== site || s.rGood[i] !== g) continue;
            const n = Math.min(left, s.rOpen[i]!);
            s.rOpen[i]! -= n;
            left -= n;
          }
          return amount - left;
        },
        ahead(site, on) {
          if (s.sAlive[site] === 1) setAhead(s, site, on);
        },
        isFirst: (site) => s.sFirst?.includes(site) ?? false,
        waiting(site, good) {
          const g = s.goodIndex.get(good);
          return s.rSite.reduce((n, x, i) => (x === site && s.rGood[i] === g ? n + s.rOpen[i]! : n), 0);
        },
        before: (site, good, anyRank) => askedBefore(s, site, good, anyRank),
        offer(site, good, amount) {
          if (!s.sAlive[site] || !isInt(amount) || amount <= 0) return;
          pileIn(s, site, goodId(s, good), amount);
        },
        take(network, good, amount) {
          const g = s.goodIndex.get(good);
          if (g === undefined || !isInt(amount)) return 0;
          let left = Math.max(0, amount);
          for (const d of s.netDepots.get(network) ?? []) {
            const n = Math.min(left, Math.max(0, val(s.dStock, d, g)));
            if (n === 0) continue;
            stockOut(s, d, g, n);
            left -= n;
          }
          return amount - left;
        },
        spoil: (keeps, day) => spoil(s, ctx, keeps, day),
        dropIn: (site, good) =>
          isInt(site) && site >= 0 && site < s.sCol.length ? dropIn(s, ctx, site, good) : 0,
        stationPorters(site, count) {
          if (!isInt(site) || site < 0 || site >= s.sCol.length || !isInt(count)) return;
          s.pOnly ??= s.pState.map(() => -1);
          s.sStation ??= [];
          while (s.sStation.length <= site) s.sStation.push(0);
          s.sStation[site] = Math.max(0, count);
        },
      } satisfies NetworkService,
      stockLines: {
        lines(network) {
          const lines = s.keep.get(network);
          if (!lines) return [];
          return [...lines.keys()].sort((a, b) => a - b).map((g) => lineOf(s, ctx, network, g));
        },
        line(network, good) {
          const g = s.goodIndex.get(good);
          return g === undefined ? defaultLineOf(ctx, good) : lineOf(s, ctx, network, g);
        },
      } satisfies StockLineService,
      stores: {
        goodsHeld() {
          const held: string[] = [];
          s.goods.forEach((good, g) => {
            for (const d of liveDepots(s)) {
              if (val(s.dStock, d, g) + val(s.dIncoming, d, g) > 0) {
                held.push(good);
                return;
              }
            }
          });
          return held.sort();
        },
        networkCount: () => s.netDepots.size,
        networkAt(col, row) {
          const d = coverDepot(s, ctx, col, row);
          return d < 0 ? -1 : s.dNetwork[d]!;
        },
        areas: () =>
          liveAreas(s, ctx).map((d) => ({
            col: s.dCol[d]!,
            row: s.dRow[d]!,
            radius: level(s, ctx, d).radius,
          })),
      } satisfies StoresService,
      ledger: {
        stockTotals() {
          const out: Record<string, number> = {};
          s.goods.forEach((good, g) => {
            let n = 0;
            for (const d of liveDepots(s)) n += val(s.dStock, d, g) + val(s.dIncoming, d, g);
            if (n > 0) out[good] = n;
          });
          return out;
        },
        stockByNetwork() {
          const out: Record<string, Record<string, number>> = {};
          for (const [n, members] of [...s.netDepots].sort((a, b) => a[0] - b[0])) {
            const mine: Record<string, number> = {};
            s.goods.forEach((good, g) => {
              let k = 0;
              for (const d of members) k += val(s.dStock, d, g) + val(s.dIncoming, d, g);
              if (k > 0) mine[good] = k;
            });
            out[String(n)] = mine;
          }
          return out;
        },
        transport() {
          let porters = 0;
          let busy = 0;
          for (const st of s.pState) {
            if (st >= Porter.Idle) porters++;
            if (st > Porter.Idle) busy++;
          }
          let piles = 0;
          for (const row of s.sPile) piles += sum(row);
          return { porters, busy, waiting: s.rOpen.reduce((a, b) => a + b, 0), piles };
        },
      } satisfies LedgerService,
      relays: {
        bands: ctx.config.wear.bands.length + 1,
        links: () => relayLinks(s),
        route: (from, to, as) => relayRoute(s, ctx, from, to, as),
        openSite: (col, row) => openSite(s, ctx, col, row),
      } satisfies RelayService,
      outposts: {
        connected: (type, col, row) =>
          touches(s, ctx, col, row, levelsOf(ctx, Math.max(0, typeNumber(ctx, type)))[0]!.radius, true),
        found: (order) => foundOutpost(s, ctx, order),
      } satisfies OutpostService,
      storerooms: {
        storerooms: () =>
          [...liveDepots(s)]
            .sort((a, b) => Number(b === s.hq) - Number(a === s.hq) || a - b)
            .map((d) => ({
              site: s.dSite[d]!,
              col: s.dCol[d]!,
              row: s.dRow[d]!,
              held: s.goods
                .map((good, g) => ({ good, amount: Math.max(0, val(s.dStock, d, g)) }))
                .filter((x) => x.amount > 0)
                .sort((a, b) => (a.good < b.good ? -1 : 1)),
            })),
        rob(site, good, amount) {
          const d = liveDepots(s).find((x) => s.dSite[x] === site);
          const g = s.goodIndex.get(good);
          if (d === undefined || g === undefined || !isInt(amount)) return [];
          const n = Math.min(amount, val(s.dStock, d, g));
          if (n <= 0) return [];
          if (!s.fresh?.keeps[g]) {
            stockOut(s, d, g, n);
            return [{ good, amount: n }];
          }
          const out: Required<Batch>[] = [];
          for (let k = 0; k < n; k++) {
            const day = stockOut(s, d, g);
            const last = out.at(-1);
            if (last?.day === day) last.amount++;
            else out.push({ good, amount: 1, day });
          }
          return out;
        },
        leave: (col, row, goods, days) => leaveGoods(s, ctx, col, row, goods, days),
      } satisfies StoreroomService,
    };
  },

  /** Until 2026-12-27 each torn-down building left a unit in `dIncoming` that nobody carried. */
  upgrade(s) {
    s.dIncoming = unitsOnTheWay(s);
  },

  tick(s, ctx) {
    // Staff follows what population grants; extra porters leave once they are idle at home.
    const areas = liveAreas(s, ctx);
    const had = areas.map((d) => staffOf(s, d) > 0);
    for (const d of liveDepots(s)) {
      while (s.dStaff[d]! < s.dGranted[d]!) hire(s, d);
      for (let p = 0; p < s.pState.length && s.dStaff[d]! > s.dGranted[d]!; p++) {
        if (s.pDepot[p] !== d || s.pState[p] !== Porter.Idle || onlyOf(s, p) >= 0) continue;
        s.pState[p] = Porter.Gone;
        s.dStaff[d]!--;
      }
    }
    const emptied = areas.some((d, i) => had[i] !== staffOf(s, d) > 0);
    // A depot got its first porter or lost its last: sites go to depots that can serve them.
    if (emptied) reassignSites(s, ctx);
    staffStations(s);

    // Rolling recomputation of the depot cost fields whose paths changed.
    const stale = liveDepots(s).filter((d) => s.dFieldStale[d] === 1);
    for (let k = 0; k < ctx.config.fieldsPerTick; k++) {
      const d =
        stale.find((x) => x >= s.fieldCursor && s.dFieldStale[x] === 1) ??
        stale.find((x) => s.dFieldStale[x] === 1);
      if (d === undefined) break;
      computeField(s, ctx, d);
      s.fieldCursor = d + 1;
    }

    landDrops(s, ctx);
    syncFirst(s, ctx);
    assignJobs(s, ctx);
    move(s, ctx);

    // Drop requests nobody needs to bring any more.
    if (s.rOpen.includes(0)) {
      const keepIdx = s.rOpen.map((n, i) => (n > 0 ? i : -1)).filter((i) => i >= 0);
      s.rSite = keepIdx.map((i) => s.rSite[i]!);
      s.rGood = keepIdx.map((i) => s.rGood[i]!);
      s.rOpen = keepIdx.map((i) => s.rOpen[i]!);
    }

    const { decayEvery, batchTicks } = ctx.config.wear;
    if (ctx.tick > 0 && ctx.tick % decayEvery === 0) decayWear(s, ctx);
    if (ctx.tick % batchTicks === 0) flushBands(s, ctx);
  },

  commands: {
    /** { col, row, type? }: type names a depot type (mountain-depot); left out = a plain depot. */
    'logistics/placeDepot'(s, d, ctx) {
      const o = obj(d);
      if (!o || !isInt(o['col']) || !isInt(o['row'])) return;
      const rotation = rotationOf(o);
      if (rotation === null) return;
      const type = typeNumber(ctx, o['type']);
      if (type < 0 || foundsNetwork(ctx, type)) return;
      // A typed depot names its type to the build rules (mountain ground takes only some).
      const ruleType = type > 0 ? typeName(ctx, type) : undefined;
      if (!ctx.service('world').permitBuild(o['col'], o['row'], 'depot', ruleType, rotation)) return;
      if (!ctx.config.constructDepots) {
        placeDepot(s, ctx, o['col'], o['row'], -1, false, rotation, type);
        return;
      }
      if (!walkable(ctx, o['col'], o['row'])) return;
      // A construction site first: it becomes a depot once 'construction/finished' says so.
      if (type > 0 || s.bType) s.bType = setType(s.bType, s.bSite.length + 1, s.bSite.length, type);
      s.bSite.push(-1);
      s.bCol.push(o['col']);
      s.bRow.push(o['row']);
      const site = addSite(s, ctx, o['col'], o['row'], rotation);
      s.bSite[s.bSite.length - 1] = site;
      if (s.sDepot[site]! < 0) {
        // Beyond every area: the nearest depot brings its goods.
        s.sDepot[site] = serveDepot(s, ctx, site);
        if (s.sDepot[site]! >= 0) s.depotSites[s.sDepot[site]!]!.push(site);
      }
      // The site's kind is its type: a mountain depot costs what its own line says.
      ctx.emit('construction/start', { site, kind: typeName(ctx, type), col: o['col'], row: o['row'] });
    },
    /** { col, row }: found the settlement with the HQ. Once per game. */
    'logistics/found'(s, d, ctx) {
      const o = obj(d);
      if (!o || !isInt(o['col']) || !isInt(o['row'])) return;
      const rotation = rotationOf(o);
      if (rotation === null) return;
      if (!ctx.service('world').permitBuild(o['col'], o['row'], 'hq', undefined, rotation)) return;
      found(s, ctx, o['col'], o['row'], rotation);
    },
    /** { depot } — the HQ stays. */
    'logistics/removeDepot'(s, d, ctx) {
      const id = depotArg(s, d);
      if (id >= 0) removeDepot(s, ctx, id);
    },
    /** { depot, count }: porters wanted, up to the level's slots. */
    'logistics/setPorters'(s, d, ctx) {
      const id = depotArg(s, d);
      const count = obj(d)?.['count'];
      if (id < 0 || !isInt(count)) return;
      s.dWanted[id] = Math.max(0, Math.min(count, level(s, ctx, id).porterSlots));
      emitBunks(s, ctx, id);
    },
    /**
     * { col, row, on }: mark the building or site on a tile First: porters
     * bring what it asks for right after food. At most `firstMax` at once.
     */
    'logistics/setFirst'(s, d, ctx) {
      const o = obj(d);
      if (!o || !isInt(o['col']) || !isInt(o['row']) || typeof o['on'] !== 'boolean') return;
      const site = siteAt(s, o['col'], o['row']);
      if (site < 0) return;
      if (!o['on']) {
        endFirst(s, site);
        return;
      }
      // Depots have a priority of their own.
      if (s.sAlive[site] !== 1 || s.sFirst?.includes(site) || s.dSite.includes(site)) return;
      if ((s.sFirst?.length ?? 0) >= ctx.config.firstMax) return;
      s.sFirst = [...(s.sFirst ?? []), site].sort((a, b) => a - b);
    },
    /**
     * { depot }: next size: a larger area (storage and porters come from
     * add-ons). When the level has an upgradeCost, its goods are asked for
     * first and the depot grows once they have all come.
     */
    'logistics/upgradeDepot'(s, d, ctx) {
      const id = depotArg(s, d);
      if (id < 0 || id === s.hq || s.dLevel[id]! + 1 >= levelsOf(ctx, typeOf(s, id)).length) return;
      if (levelWaitsFor(s, ctx, s.dLevel[id]! + 1)) return;
      if ((s.dUp?.[id]?.length ?? 0) > 0) return;
      const cost = upgradeCostOf(s, ctx, id);
      if (cost.length === 0) {
        levelUp(s, ctx, id);
        return;
      }
      s.dUp ??= [];
      while (s.dUp.length < s.dLevel.length) s.dUp.push([]);
      s.dUp[id] = cost.map((c) => c.amount);
      for (const c of cost) {
        s.rSite.push(s.dSite[id]!);
        s.rGood.push(goodId(s, c.good));
        s.rOpen.push(c.amount);
      }
    },
    /** { depot }: stop an upgrade waiting for goods. What has come goes back into the depot's stock. */
    'logistics/cancelDepotUpgrade'(s, d, ctx) {
      const id = depotArg(s, d);
      if (id >= 0) cancelUpgrade(s, ctx, id);
    },
    /**
     * { network, name }: name a network (the id is its lowest depot's). The name
     * goes on that depot, so a merged network keeps the name of its lowest named
     * depot. An empty name gives the network back its automatic name.
     */
    'logistics/nameNetwork'(s, d) {
      const o = obj(d);
      const network = o?.['network'];
      const raw = o?.['name'];
      if (!isInt(network) || typeof raw !== 'string') return;
      const members = s.netDepots.get(network);
      if (!members) return;
      const name = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_NETWORK_NAME);
      const names = { ...(s.netNames ?? {}) };
      for (const m of members) delete names[String(m)];
      if (name) names[String(network)] = name;
      s.netNames = names;
    },
    /** { depot, priority }: higher priority depots are served first. */
    'logistics/setPriority'(s, d) {
      const id = depotArg(s, d);
      const priority = obj(d)?.['priority'];
      if (id >= 0 && isInt(priority)) s.dPriority[id] = Math.max(-9, Math.min(9, priority));
    },
    /**
     * { network, good, min, max, importTo? }: the network's stock line for a good.
     * Two numbers that don't limit each other: trade never takes stock below
     * min (Keep on screen), and workshops stop at max (Make up to). importTo:
     * trade houses import nothing, up to min ('keep') or up to max ('make', a
     * hub). Without it an existing line keeps its own; a new one imports to
     * 'keep'. Older saves say toMax: true for 'make', false for 'keep'.
     */
    'network/setLine'(s, d) {
      const o = obj(d);
      if (!o || !isInt(o['network']) || typeof o['good'] !== 'string') return;
      const { min, max, toMax } = o;
      const to = o['importTo'] ?? (toMax === undefined ? undefined : toMax ? 'make' : 'keep');
      if (!isInt(min) || !isInt(max) || min < 0 || max < 0) return;
      if (toMax !== undefined && typeof toMax !== 'boolean') return;
      if (to !== undefined && !IMPORTS.includes(to as ImportTo)) return;
      const network = o['network'];
      if (!s.netDepots.has(network)) return;
      const g = goodId(s, o['good']);
      setLine(s, network, g, min, max, (to as ImportTo | undefined) ?? importOf(s, network, g));
    },
    /**
     * Older saves' command, kept so they replay: { network, good, amount, flag? }
     * set a single Keep amount. Now a line with Max = amount and, for
     * 'reserved' (the default), Min = amount; for 'available', Min 0 and import
     * to Max. Without a flag an existing line keeps its own.
     */
    'network/setKeep'(s, d) {
      const o = obj(d);
      if (!o || !isInt(o['network']) || typeof o['good'] !== 'string' || !isInt(o['amount'])) return;
      if (!s.netDepots.has(o['network']) || o['amount'] < 0) return;
      const flag = o['flag'];
      if (flag !== undefined && flag !== 'reserved' && flag !== 'available') return;
      const network = o['network'];
      const g = goodId(s, o['good']);
      setMax(s, network, g, o['amount']);
      if (flag !== undefined) setImport(s, network, g, flag === 'available' ? 'make' : 'keep');
      // Back to the older rule: Min follows Max and the flag.
      s.min?.get(network)?.delete(g);
    },
    /**
     * { depot, good, rule, network? }: whether porters may store a good at a
     * depot: 'allow', 'deny' (nothing new comes in) or 'clear' (deny, and carry
     * what is here to depots that allow it). network: true sets it at every
     * depot of the depot's network.
     */
    'logistics/setStoreRule'(s, d) {
      const id = depotArg(s, d);
      const o = obj(d);
      const rule = RULE_NAMES.indexOf(o?.['rule'] as RuleName);
      if (id < 0 || !o || typeof o['good'] !== 'string' || rule < 0) return;
      const g = goodId(s, o['good']);
      const depots = o['network'] === true ? (s.netDepots.get(s.dNetwork[id]!) ?? [id]) : [id];
      s.dRule ??= [];
      for (const e of depots) {
        const rules = (s.dRule[e] ??= []);
        while (rules.length <= g) rules.push(Rule.Allow);
        rules[g] = rule;
      }
    },
    /**
     * { network, good, amount }: add stock to the network's depots in order, each
     * up to its room (what fits nowhere is dropped), or with a negative amount
     * remove it from the first depot. For tests and cheats.
     */
    'network/addStock'(s, d, ctx) {
      const o = obj(d);
      if (!o || !isInt(o['network']) || typeof o['good'] !== 'string' || !isInt(o['amount'])) return;
      const members = s.netDepots.get(o['network']);
      if (!members || members.length === 0) return;
      const g = goodId(s, o['good']);
      let left = o['amount'];
      if (left < 0) {
        stockOut(s, members[0]!, g, Math.min(val(s.dStock, members[0]!, g), -left));
        return;
      }
      for (const e of members) {
        if (left === 0) break;
        const room = level(s, ctx, e).storage - sum(s.dStock[e]) - sum(s.dIncoming[e]);
        const n = Math.min(left, Math.max(0, room));
        stockIn(s, e, g, n);
        left -= n;
      }
    },
  },

  on: {
    /** A depot's upgrade goods coming in; the level goes up once all have come. */
    'network/delivered'(s, { site, good, amount }, ctx) {
      if (!s.dUp) return;
      const d = s.dSite.indexOf(site);
      const need = d >= 0 ? s.dUp[d] : undefined;
      if (!need || need.length === 0) return;
      let left = amount;
      upgradeCostOf(s, ctx, d).forEach((c, i) => {
        if (c.good !== good || left === 0) return;
        const n = Math.min(left, need[i]!);
        need[i]! -= n;
        left -= n;
      });
      // More than was asked for (it can't be, but never lose a unit): into stock.
      if (left > 0) stockIn(s, d, goodId(s, good), left);
      if (need.every((n) => n === 0)) {
        s.dUp[d] = [];
        levelUp(s, ctx, d);
      }
    },
    'unlocks/milestone'(s, { name }, ctx) {
      // Only milestones a depot level waits for: without any, nothing is kept or hashed.
      if (!ctx.config.upgradeMilestones.includes(name)) return;
      const list = (s.milestones ??= []);
      if (!list.includes(name)) {
        list.push(name);
        list.sort();
      }
    },
    'construction/cancel'(s, { site }) {
      const b = s.bSite.indexOf(site);
      if (b >= 0) s.bSite[b] = -1;
    },
    /** Production's own building stands. A First site was marked to get it working: one that needs tools stays First until it has them. */
    'production/built'(s, { site, tools }) {
      if (!tools) endFirst(s, site);
      else if (s.sFirst?.includes(site))
        s.sFirstTools = [...(s.sFirstTools ?? []), site].sort((a, b) => a - b);
    },
    'production/equipped'(s, { site }) {
      if (s.sFirstTools?.includes(site)) endFirst(s, site);
    },
    'construction/finished'(s, { site }, ctx) {
      endFirst(s, site);
      const b = s.bSite.indexOf(site);
      if (b < 0) return;
      s.bSite[b] = -1;
      placeDepot(s, ctx, s.bCol[b]!, s.bRow[b]!, site, false, undefined, s.bType?.[b] ?? 0);
    },
    'territory/lost'(s, { col, row }, ctx) {
      const site = siteAt(s, col, row);
      // A torn-down building's pile stays for whoever can fetch it.
      if (s.sAlive[site] === 1) halt(s, ctx, site, true);
    },
    'territory/regained'(s, { col, row }, ctx) {
      halt(s, ctx, siteAt(s, col, row), false);
    },
    'territory/ruined'(s, { col, row }, ctx) {
      const d = liveDepots(s).find((x) => s.dCol[x] === col && s.dRow[x] === row);
      if (d !== undefined) removeDepot(s, ctx, d, true);
    },
    'land/taken'(s, { col, row }, ctx) {
      const d = liveDepots(s).find((x) => s.dCol[x] === col && s.dRow[x] === row);
      if (d !== undefined) removeDepot(s, ctx, d);
    },
    'world/footprint'(s, { col, row, occupied }, ctx) {
      footprintChanged(s, ctx, col, row, occupied);
    },
    'workforce/porters'(s, { site, porters }) {
      const d = s.dSite.indexOf(site);
      if (d >= 0 && s.dLevel[d]! >= 0 && isInt(porters)) s.dGranted[d] = Math.max(0, porters);
    },
    'workforce/lent'(s, { lent }) {
      const depot = (site: number) => (site < 0 ? -1 : s.dSite.indexOf(site));
      s.dLent = lent.map((l) => ({ to: depot(l.to), from: depot(l.from) })).filter((l) => l.to >= 0);
    },
    /** Commuters and migrants wear paths too. */
    'population/traffic'(s, { fromCol, fromRow, toCol, toRow, amount }, ctx) {
      if (!isInt(amount) || amount <= 0) return;
      const route = pf(ctx).route(profileOf(ctx), fromCol, fromRow, toCol, toRow);
      if (route) for (const tile of route) addWear(s, ctx, tile, amount);
    },
    /** Caravans wear trade routes in, like porters. */
    'trade/traffic'(s, { tiles, amount }, ctx) {
      if (!isInt(amount) || amount <= 0) return;
      for (const tile of tiles) if (isInt(tile) && tile >= 0) addWear(s, ctx, tile, amount);
    },
    'paths/changed'(s, { chunks }, ctx) {
      for (const chunk of chunks) markFieldsStale(s, ctx, chunk);
    },
    'time/dayStarted'(s, _payload, ctx) {
      averageTrips(s);
      wasteLoose(s, ctx);
      const muddy = ctx.config.mud.seasons.includes(ctx.service('time').date().seasonName);
      if (muddy === s.muddy) return;
      s.muddy = muddy;
      for (const chunk of [...s.wear.keys()].sort((a, b) => a - b)) {
        const w = s.wear.get(chunk)!;
        for (let i = 0; i < CHUNK_TILES; i++) if (w[i]! > 0) s.pending.add(chunkTile(s, ctx, chunk, i));
      }
      flushBands(s, ctx);
    },
  },

  hash(s, h) {
    // Only games with depot level milestones have any: others hash as before.
    if (s.milestones && s.milestones.length > 0) {
      h.u32(s.milestones.length);
      for (const m of s.milestones) h.string(m);
    }
    const ints = (list: readonly number[]) => {
      h.u32(list.length);
      for (const v of list) h.i32(v);
    };
    h.u32(s.goods.length);
    for (const g of s.goods) h.string(g);
    h.i32(s.hq);
    for (const list of [
      s.dLevel,
      s.dCol,
      s.dRow,
      s.dWanted,
      s.dGranted,
      s.dStaff,
      s.dPriority,
      s.dNetwork,
      s.dSite,
      s.dFieldStale,
      s.bSite,
      s.bCol,
      s.bRow,
      s.sCol,
      s.sRow,
      s.sAlive,
      s.sDepot,
      s.rSite,
      s.rGood,
      s.rOpen,
      s.pState,
      s.pDepot,
      s.pTile,
      s.pStep,
      s.pProgress,
      s.pGood,
      s.pDestKind,
      s.pDest,
      s.pSource,
      s.pFinal,
    ]) {
      ints(list);
    }
    for (const nested of [s.dStock, s.dIncoming, s.dInbound, s.sPile, s.sTaken]) {
      h.u32(nested.length);
      for (const row of nested) ints(row);
    }
    for (const path of s.pPath) h.bytes(path);
    if (s.pOnly) ints(s.pOnly);
    if (s.sStation) ints(s.sStation);
    // Only games with areas that relay to each other.
    if (s.dLocal) {
      h.string('dLocal');
      ints(s.dLocal);
    }
    // Only games with road works going on, or a torn-down building's goods on the ground.
    if (s.sOpen && s.sOpen.length > 0) {
      h.string('open');
      ints(s.sOpen);
    }
    // Only games with goods on the ground.
    if (s.sLoose && s.sLoose.length > 0) {
      h.string('loose');
      ints(s.sLoose.flatMap((x) => [x.site, x.days]));
    }
    // Only games where an upgrade ever cost goods.
    if (s.dUp) {
      h.string('dUp').u32(s.dUp.length);
      for (const row of s.dUp) ints(row);
    }
    // Only games with named networks hash names: others hash as before.
    const named = Object.keys(s.netNames ?? {}).sort((a, b) => Number(a) - Number(b));
    if (named.length > 0) {
      h.u32(named.length);
      for (const k of named) h.i32(Number(k)).string(s.netNames![k]!);
    }
    const networks = [...s.keep.keys()].sort((a, b) => a - b);
    h.u32(networks.length);
    for (const n of networks) {
      const lines = s.keep.get(n)!;
      const goods = [...lines.keys()].sort((a, b) => a - b);
      h.i32(n).u32(goods.length);
      for (const g of goods)
        h.u32(g)
          .i32(lines.get(g)!)
          .bool(s.available.get(n)?.has(g) ?? false);
    }
    const chunks = [...s.wear.keys()].sort((a, b) => a - b);
    h.u32(chunks.length);
    for (const c of chunks) h.u32(c).bytes(s.wear.get(c)!);
    ints([...s.pending].sort((a, b) => a - b));
    h.bool(s.muddy).u32(s.fieldCursor);
    // Only rules that aren't allow, and nothing at all without any: games
    // (and saves) from before store rules keep their hashes.
    const rules: number[] = [];
    s.dRule?.forEach((row, d) =>
      row?.forEach((r, g) => {
        if (r !== Rule.Allow) rules.push(d, g, r);
      }),
    );
    if (rules.length > 0) ints(rules);
    // Likewise only depot sites nobody found a way to.
    if (s.noWay && s.noWay.size > 0) {
      h.string('noWay');
      for (const k of [...s.noWay.keys()].sort((a, b) => a - b)) h.f64(k).i32(s.noWay.get(k)!);
    }
    // Likewise only stores being emptied because they got too full.
    if (s.dOver?.includes(1)) {
      h.string('over');
      ints(s.dOver.map((v, d) => (v === 1 ? d : -1)).filter((d) => d >= 0));
    }
    // Likewise only Mins that differ from the older rule (Min = Max, or 0 when
    // importing to Max), so games and saves from before Min / Max keep their hashes.
    const mins: number[] = [];
    for (const n of networks) {
      for (const [g, low] of [...(s.min?.get(n) ?? [])].sort((a, b) => a[0] - b[0])) {
        const max = s.keep.get(n)?.get(g);
        if (max === undefined) continue;
        if (low !== (s.available.get(n)?.has(g) ? 0 : max)) mins.push(n, g, low);
      }
    }
    if (mins.length > 0) {
      h.string('min');
      ints(mins);
    }
    // Likewise only lines that import nothing.
    const none = networks.flatMap((n) =>
      [...(s.noImport?.get(n) ?? [])].sort((a, b) => a - b).flatMap((g) => [n, g]),
    );
    if (none.length > 0) {
      h.string('no-import');
      ints(none);
    }
    if (s.drops && s.drops.length > 0) {
      h.string('drops');
      ints(s.drops);
    }
    // Only games where goods in store go bad.
    if (s.fresh) {
      h.string('fresh').i32(s.fresh.day);
      for (const list of [s.fresh.keeps, s.fresh.carried, s.fresh.drops]) ints(list);
      for (const batches of [s.fresh.stores, s.fresh.piles]) {
        h.u32(batches.length);
        for (const goods of batches) {
          h.u32(goods.length);
          for (const row of goods) ints(row);
        }
      }
    }
    // Only games with sites on lost land.
    if (s.sHalt && s.sHalt.length > 0) {
      h.string('halt');
      ints(s.sHalt);
    }
    // Only games where the player marked something First.
    if (s.sFirst || s.dUrgent || s.dLent || s.dLeft) {
      h.string('first');
      for (const list of [s.sFirst, s.dUrgent, s.dLent?.flatMap((l) => [l.to, l.from]), s.dLeft])
        ints(list ?? []);
    }
    if (s.sFirstTools && s.sFirstTools.length > 0) {
      h.string('first-tools');
      ints(s.sFirstTools);
    }
    if (s.sAhead && s.sAhead.length > 0) {
      h.string('ahead');
      ints(s.sAhead);
    }
    // Depot types only in games that have a typed depot, so the rest keep their hashes.
    if (s.dType || s.bType) {
      h.string('types');
      ints(s.dType ?? []);
      ints(s.bType ?? []);
    }
  },

  console: {
    depot: {
      help: 'Place a depot: a porter station and store; depots whose areas touch form a network. A type first (mountain-depot) places that kind of depot',
      usage: '[type] <col> <row> [rotation 0..5]',
      command: 'logistics/placeDepot',
      parse(args) {
        // A first word that isn't a number is the depot type.
        if (args[0] === undefined || /^-?\d+$/.test(args[0])) return placeArgs(args);
        return { type: args[0], ...placeArgs(args.slice(1)) };
      },
    },
    found: {
      help: 'Found the settlement: the headquarters, with the start stock and the first settlers',
      usage: '<col> <row> [rotation 0..5]',
      command: 'logistics/found',
      parse: placeArgs,
    },
    'remove-depot': {
      help: 'Remove a depot. Its stock and the goods its porters carry are lost',
      usage: '<depot>',
      command: 'logistics/removeDepot',
      parse: (args) => (maxArgs(args, 1), { depot: intArg(args, 0, 'depot') }),
    },
    'name-network': {
      help: 'Name a network (no name: its automatic name again)',
      usage: '<network> [name…]',
      command: 'logistics/nameNetwork',
      parse: (args) => ({ network: intArg(args, 0, 'network'), name: args.slice(1).join(' ') }),
    },
    porters: {
      help: "Set how many porters a depot wants (up to its level's slots)",
      usage: '<depot> <count>',
      command: 'logistics/setPorters',
      parse: (args) => (
        maxArgs(args, 2),
        { depot: intArg(args, 0, 'depot'), count: intArg(args, 1, 'count') }
      ),
    },
    first: {
      help: 'Mark the building or site on a tile First (on), or not (off): porters serve it right after food',
      usage: '<col> <row> <on|off>',
      command: 'logistics/setFirst',
      parse(args) {
        maxArgs(args, 3);
        if (args[2] !== 'on' && args[2] !== 'off') throw new Error('<on|off> must be on or off');
        return { col: intArg(args, 0, 'col'), row: intArg(args, 1, 'row'), on: args[2] === 'on' };
      },
    },
    'upgrade-depot': {
      help: 'Upgrade a depot to a larger area; porters bring the cost first if the level has one',
      usage: '<depot>',
      command: 'logistics/upgradeDepot',
      parse: (args) => (maxArgs(args, 1), { depot: intArg(args, 0, 'depot') }),
    },
    'cancel-upgrade-depot': {
      help: 'Stop a depot upgrade waiting for goods; what has come goes back into its stock',
      usage: '<depot>',
      command: 'logistics/cancelDepotUpgrade',
      parse: (args) => (maxArgs(args, 1), { depot: intArg(args, 0, 'depot') }),
    },
    priority: {
      help: 'Set a depot priority (-9..9): higher is served first',
      usage: '<depot> <priority>',
      command: 'logistics/setPriority',
      parse: (args) => (
        maxArgs(args, 2),
        { depot: intArg(args, 0, 'depot'), priority: intArg(args, 1, 'priority') }
      ),
    },
    line: {
      help: 'Set the stock line for a good. keep: other networks only get stock above it. make-up-to: workshops stop there. Trading posts import nothing, up to keep (a new line does) or up to make-up-to (a hub)',
      usage: '<good> <keep> <make-up-to> [network=0] [to-nothing|to-keep|to-make]',
      command: 'network/setLine',
      parse(args) {
        maxArgs(args, 5);
        const to = args[4];
        const importTo = to === undefined ? undefined : IMPORT_WORDS[to];
        if (to !== undefined && !importTo)
          throw new Error(`the last word must be to-nothing, to-keep or to-make, got "${to}"`);
        const min = intArg(args, 1, 'keep');
        const max = intArg(args, 2, 'make-up-to');
        if (min < 0 || max < 0) throw new Error('<keep> and <make-up-to> must be 0 or more');
        return {
          good: wordArg(args, 0, 'good'),
          min,
          max,
          network: intArg(args, 3, 'network', 0),
          ...(importTo ? { importTo } : {}),
        };
      },
    },
    store: {
      help: 'Whether porters may store a good at a depot. deny: nothing new comes in; clear: also carry away what is here. network: at every depot of its network',
      usage: '<depot> <good> <allow|deny|clear> [network]',
      command: 'logistics/setStoreRule',
      parse(args) {
        maxArgs(args, 4);
        const rule = args[2];
        if (!RULE_NAMES.includes(rule as RuleName))
          throw new Error(`<rule> must be allow, deny or clear, got "${rule ?? ''}"`);
        if (args[3] !== undefined && args[3] !== 'network')
          throw new Error(`the last word may only be "network", got "${args[3]}"`);
        return {
          depot: intArg(args, 0, 'depot'),
          good: wordArg(args, 1, 'good'),
          rule,
          ...(args[3] ? { network: true } : {}),
        };
      },
    },
    'add-stock': {
      help: "Add stock to a network's depots, as much as they have room for (a negative amount removes it from the first). A cheat",
      usage: '<good> <amount> [network=0]',
      command: 'network/addStock',
      parse: (args) => (
        maxArgs(args, 3),
        {
          good: wordArg(args, 0, 'good'),
          amount: intArg(args, 1, 'amount'),
          network: intArg(args, 2, 'network', 0),
        }
      ),
    },
  },

  queries: {
    'depot-levels': {
      help: 'Depot sizes, from level 0 up: area radius, storage, porter slots',
      usage: '[type=depot]',
      run(_s, args, ctx) {
        maxArgs(args, 1);
        const type = typeNumber(ctx, args[0]);
        if (type < 0) throw new Error(`No depot type "${args[0]}"`);
        return levelsOf(ctx, type).map((l) => ({ ...l }));
      },
    },
    'depot-types': {
      help: 'Every depot type (depot first) with its sizes from level 0 up; add-ons (warehouse, porter lodge) say so',
      run: (_s, args, ctx) => (
        maxArgs(args, 0),
        [{ type: 'depot', levels: ctx.config.depotLevels, addOn: false }, ...ctx.config.depotTypes].map(
          (t) => ({
            type: t.type,
            levels: t.levels.map((l) => ({ ...l })),
            addOn: t.addOn === true,
          }),
        )
      ),
    },
    'depot-reach': {
      help: "Tiles a new depot's area here would not serve (its porters can't walk there), as col, row pairs",
      usage: '<col> <row> [radius=new depot]',
      run(s, args, ctx) {
        maxArgs(args, 3);
        const col = intArg(args, 0, 'col');
        const row = intArg(args, 1, 'row');
        const radius = intArg(args, 2, 'radius', ctx.config.depotLevels[0]!.radius);
        if (radius < 0 || radius > maxRadius(ctx)) throw new Error(`<radius> must be 0..${maxRadius(ctx)}`);
        if (!ctx.service('world').layers.inBounds(col, row)) return [];
        return unservedIn(ctx, pf(ctx).field(profileOf(ctx), col, row, radius + maxRadius(ctx) + 1), radius);
      },
    },
    'closes-way': {
      help: 'Buildings porters could no longer walk to, or only by a longer way, if one stood here; and the way to it itself',
      usage: '<col> <row> <rotation 0..5> [radius of its area=0]',
      run(s, args, ctx): WayCheck {
        maxArgs(args, 4);
        const col = intArg(args, 0, 'col');
        const row = intArg(args, 1, 'row');
        const rotation = intArg(args, 2, 'rotation');
        const radius = intArg(args, 3, 'radius', 0);
        if (rotation < 0 || rotation > 5) throw new Error('<rotation> must be 0..5');
        if (radius < 0 || radius > maxRadius(ctx)) throw new Error(`<radius> must be 0..${maxRadius(ctx)}`);
        if (!ctx.service('world').layers.inBounds(col, row))
          return { closes: [], self: false, way: null, longer: [] };
        return checkWays(s, ctx, col, row, rotation, radius);
      },
    },
    way: {
      help: 'The way porters walk to a building or a depot: where from, steps on foot and straight, and its tiles as col, row pairs',
      usage: '<col> <row>',
      run(s, args, ctx) {
        maxArgs(args, 2);
        const site = siteAt(s, intArg(args, 0, 'col'), intArg(args, 1, 'row'));
        const way = site < 0 || s.sAlive[site] !== 1 ? null : wayTo(s, ctx, site);
        return way && { ...way, tiles: [...way.tiles].flatMap((t) => [tileCol(s, t), tileRow(s, t)]) };
      },
    },
    depots: {
      help: 'List depots: place, level, network, porters, stock',
      run: (s, args, ctx): DepotSnapshot[] => (maxArgs(args, 0), depotSnapshots(s, ctx)),
    },
    stock: {
      help: 'Stock (with goods on their way into depots), Keep (min) and Make up to (max) per good in a network',
      usage: '[network=0]',
      run(s, args, ctx) {
        maxArgs(args, 1);
        const network = intArg(args, 0, 'network', 0);
        const members = s.netDepots.get(network) ?? [];
        const lines = s.keep.get(network);
        const out: { good: string; stock: number; min: number; max: number }[] = [];
        for (let g = 0; g < s.goods.length; g++) {
          let stock = 0;
          for (const d of members) stock += val(s.dStock, d, g) + val(s.dIncoming, d, g);
          if (stock === 0 && !lines?.has(g)) continue;
          const line = lineOf(s, ctx, network, g);
          out.push({ good: s.goods[g]!, stock, min: line.min, max: line.max });
        }
        return out.sort((a, b) => (a.good < b.good ? -1 : a.good > b.good ? 1 : 0));
      },
    },
    networks: {
      help: 'List networks: depots, stock with goods on the way in, stock lines, open requests',
      run(s, args, ctx) {
        maxArgs(args, 0);
        return [...s.netDepots]
          .sort((a, b) => a[0] - b[0])
          .map(([network, depots]) => {
            const stock: Record<string, number> = {};
            const open: Record<string, number> = {};
            for (let g = 0; g < s.goods.length; g++) {
              let n = 0;
              for (const d of depots) n += val(s.dStock, d, g) + val(s.dIncoming, d, g);
              if (n > 0) stock[s.goods[g]!] = n;
              const o = s.openByNet.get(network * 4096 + g) ?? 0;
              if (o > 0) open[s.goods[g]!] = o;
            }
            const lines: Record<string, Omit<StockLine, 'good'>> = {};
            for (const g of [...(s.keep.get(network)?.keys() ?? [])].sort((a, b) => a - b)) {
              const { min, max, importTo } = lineOf(s, ctx, network, g);
              lines[s.goods[g]!] = { min, max, importTo };
            }
            return {
              network,
              depots,
              stock,
              lines,
              defaultLine: { min: ctx.config.defaultMin, max: ctx.config.defaultMax, importTo: 'nothing' },
              lineDefaults: Object.fromEntries(
                ctx.config.lineDefaults.map((k) => [k.good, { min: k.min, max: k.max, importTo: 'nothing' }]),
              ),
              openRequests: open,
            };
          });
      },
    },
    piles: {
      help: 'Doorstep piles waiting for porters: site, place, depot, good, units, units a porter is coming for',
      run(s, args) {
        maxArgs(args, 0);
        const out: {
          site: number;
          col: number;
          row: number;
          depot: number;
          good: string;
          units: number;
          taken: number;
        }[] = [];
        for (let site = 0; site < s.sCol.length; site++) {
          s.sPile[site]!.forEach((n, g) => {
            if (n > 0) {
              out.push({
                site,
                col: s.sCol[site]!,
                row: s.sRow[site]!,
                depot: s.sDepot[site]!,
                good: s.goods[g]!,
                units: n,
                taken: val(s.sTaken, site, g),
              });
            }
          });
        }
        return out;
      },
    },
    requests: {
      help: 'Open requests nobody is bringing yet, oldest first: site, place, depot, good, units',
      run(s, args) {
        maxArgs(args, 0);
        return s.rSite
          .map((site, i) => ({
            site,
            col: s.sCol[site]!,
            row: s.sRow[site]!,
            depot: s.sDepot[site]!,
            good: s.goods[s.rGood[i]!]!,
            units: s.rOpen[i]!,
          }))
          .filter((r) => r.units > 0);
      },
    },
    'site-waits': {
      help: 'What the building or site on a tile still waits for, and why: good, units, reason',
      usage: '<col> <row>',
      run(s, args) {
        maxArgs(args, 2);
        const [col, row] = [intArg(args, 0, 'col'), intArg(args, 1, 'row')];
        // A trading post far away is two sites on one tile: its depot and its doorstep.
        return s.sCol.flatMap((c, site) =>
          s.sAlive[site] && c === col && s.sRow[site] === row ? siteWaits(s, site) : [],
        );
      },
    },
    jobs: {
      help: 'Porters at work: depot, place, state, good, where to, steps left',
      usage: '[depot]',
      run(s, args) {
        maxArgs(args, 1);
        const only = args.length > 0 ? intArg(args, 0, 'depot') : -1;
        const names = ['idle', 'fetch', 'carry', 'home', 'collect'];
        const out = [];
        for (let p = 0; p < s.pState.length; p++) {
          const st = s.pState[p]!;
          if (st <= Porter.Idle || (only >= 0 && s.pDepot[p] !== only)) continue;
          out.push({
            porter: p,
            depot: s.pDepot[p]!,
            col: tileCol(s, s.pTile[p]!),
            row: tileRow(s, s.pTile[p]!),
            state: names[st]!,
            good: s.pGood[p]! >= 0 ? s.goods[s.pGood[p]!]! : null,
            to:
              s.pDestKind[p] === DEST_SITE
                ? `site ${s.pDest[p]}`
                : s.pDestKind[p] === DEST_DEPOT
                  ? `depot ${s.pDest[p]}`
                  : `depot ${s.pDepot[p]}`,
            from: st === Porter.Fetch ? s.pSource[p]! : null,
            relayFor: s.pFinal[p]! >= 0 ? s.pFinal[p]! : null,
            stepsLeft: s.pPath[p]!.length - s.pStep[p]!,
          });
        }
        return out;
      },
    },
    wear: {
      help: 'Path wear around a tile: raw wear and band per tile (band +4 = muddy)',
      usage: '<col> <row> [radius=0]',
      run(s, args, ctx) {
        maxArgs(args, 3);
        const col = intArg(args, 0, 'col');
        const row = intArg(args, 1, 'row');
        const radius = intArg(args, 2, 'radius', 0);
        if (radius < 0 || radius > 10) throw new Error('<radius> must be 0..10');
        const layers = ctx.service('world').layers;
        const out = [];
        for (let r = row - radius; r <= row + radius; r++) {
          for (let c = col - radius; c <= col + radius; c++) {
            if (!layers.inBounds(c, r)) continue;
            const wear = wearAt(s, ctx, c, r);
            const band = s.band.get(c, r);
            if (radius === 0 || wear > 0 || band > 0) out.push({ col: c, row: r, wear, band });
          }
        }
        return out;
      },
    },
    'network-stats': {
      help: 'Depots, networks, porters at work, piles, open requests and worn tiles',
      stat: true,
      run(s, args, ctx) {
        maxArgs(args, 0);
        const busy = s.pState.filter((st) => st > Porter.Idle).length;
        const staff = s.pState.filter((st) => st >= Porter.Idle).length;
        let pileUnits = 0;
        for (const row of s.sPile) pileUnits += sum(row);
        const bands = new Array<number>(ctx.config.wear.bands.length + 1).fill(0);
        const mudOffset = ctx.config.wear.bands.length + 1;
        for (const chunk of [...s.wear.keys()].sort((a, b) => a - b)) {
          const w = s.wear.get(chunk)!;
          for (let i = 0; i < CHUNK_TILES; i++) {
            if (w[i] === 0) continue;
            const t = chunkTile(s, ctx, chunk, i);
            const v = s.band.get(tileCol(s, t), tileRow(s, t));
            bands[v >= mudOffset ? v - mudOffset : v]!++;
          }
        }
        return {
          depots: liveDepots(s).length,
          networks: s.netDepots.size,
          porters: staff,
          busyPorters: busy,
          pileUnits,
          openRequests: s.rOpen.reduce((a, b) => a + b, 0),
          wornTilesByBand: bands,
          muddy: s.muddy,
        };
      },
    },
  },

  snapshot(s, ctx): LogisticsSnapshot {
    const depots = depotSnapshots(s, ctx);
    const walking: number[] = [];
    for (let p = 0; p < s.pState.length; p++) {
      const st = s.pState[p]!;
      if (st === Porter.Gone || st === Porter.Idle) continue;
      walking.push(
        tileCol(s, s.pTile[p]!),
        tileRow(s, s.pTile[p]!),
        st === Porter.Carry ? s.pGood[p]! : -1,
        p,
      );
    }
    const piles: number[] = [];
    for (let site = 0; site < s.sCol.length; site++) {
      s.sPile[site]!.forEach((n, g) => {
        if (n > 0) piles.push(s.sCol[site]!, s.sRow[site]!, g, n);
      });
    }
    const building: NonNullable<LogisticsSnapshot['building']> = [];
    for (let b = 0; b < s.bSite.length; b++) {
      if (s.bSite[b]! < 0) continue;
      const type = s.bType?.[b] ?? 0;
      building.push({
        col: s.bCol[b]!,
        row: s.bRow[b]!,
        radius: levelsOf(ctx, type)[0]!.radius,
        ...(type > 0 ? { type: typeName(ctx, type) } : {}),
      });
    }
    return {
      depots,
      building,
      porters: Int32Array.from(walking),
      goods: [...s.goods],
      keeps: Object.fromEntries((s.fresh?.keeps ?? []).flatMap((n, g) => (n > 0 ? [[s.goods[g]!, n]] : []))),
      piles: Int32Array.from(piles),
      cutOff: cutOffSites(s, ctx).flatMap((site) => [s.sCol[site]!, s.sRow[site]!]),
      unmanned: unmanned(s, ctx),
      upgradeNeeds: ctx.config.upgradeMilestones.map((_, level) => levelWaitsFor(s, ctx, level) ?? ''),
      first: {
        max: ctx.config.firstMax,
        sites: (s.sFirst ?? []).map((site) => ({
          col: s.sCol[site]!,
          row: s.sRow[site]!,
          depot: s.sDepot[site]!,
        })),
        lent: (s.dLent ?? []).map((l) => ({ ...l })),
        // While the lent porter is still there, the depot isn't empty yet.
        left: (s.dLeft ?? []).filter((d) => !wasLent(s, d)),
      },
    };
  },
});
