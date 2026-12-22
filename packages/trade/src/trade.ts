import type { PathfindingService } from '@game/pathfinding';
// Type-only: these interfaces are declared by production, their first consumer.
import type { NetworkService, WorkforceService } from '@game/production';
import { defineModule, intArg, isInt, maxArgs, placeArgs, rotationOf, type ModuleContext } from '@game/sim';
import { hexDistance, offsetSteps, offsetToAxial } from '@game/world';
import { checkConfig, TRADE_DEFAULTS, type TradeConfig } from './config';
import type { StockLine } from './interfaces';
import './interfaces';

/** Caravan states. */
export const enum Caravan {
  Gone = -1,
  /** At its trade house, waiting for a load. */
  Idle = 0,
  /** Carrying a load to another trade house. */
  Out = 1,
  /** Walking home, usually empty. */
  Back = 2,
}

/**
 * All trade state, as parallel arrays indexed by id. Nested arrays are per
 * good, by index into `goods`.
 *
 * How goods move: an importer's stock line falls short of its import target
 * (Min, or Max for a hub), so it orders goods from a trade house in a network
 * with stock above its Min. That supplier asks its own network
 * for the goods (porters bring them to its doorstep), then one of its caravans
 * walks them to the importer's trade house and leaves them on the doorstep,
 * where the importer's porters take them into its network.
 */
export interface TradeState {
  width: number;
  goods: string[];

  /** Trade houses being built: their site and tile; -1 once finished or removed. */
  bSite: number[];
  bCol: number[];
  bRow: number[];

  // Trade houses. hAlive 0 = removed.
  hCol: number[];
  hRow: number[];
  /** The house's site in the logistics network. */
  hSite: number[];
  hAlive: number[];
  /** Higher priority importers are served first. */
  hPriority: number[];
  /** Caravans the player wants. */
  hWanted: number[];
  /** Drivers the workforce gave: one per caravan. */
  hDrivers: number[];
  /** Units left on the doorstep for the network (imports, returns) that porters haven't picked up yet. */
  hPile: number[][];

  /** Trade links between houses, a < b. */
  lA: number[];
  lB: number[];

  // Orders the supplier is gathering, oldest first. Removed once a caravan loads them.
  oFrom: number[];
  oTo: number[];
  oGood: number[];
  oAmount: number[];
  /** Units porters have delivered to the supplier's doorstep for this order. */
  oGathered: number[];
  /** 1 = the importer is gone: what arrives goes back to the supplier's network. */
  oCancelled: number[];

  // Caravans.
  cHouse: number[];
  cState: number[];
  /** Tile index (row * width + col). */
  cTile: number[];
  cPath: Int32Array[];
  cStep: number[];
  cProgress: number[];
  /** Good carried, -1 = none. */
  cGood: number[];
  cAmount: number[];
  /** House an Out caravan is heading to. */
  cTarget: number[];

  // Derived, not hashed.
  goodIndex: Map<string, number>;
  /** Tiles caravans stepped on this tick, for wear. */
  steps: number[];
}

type Ctx = ModuleContext<TradeConfig>;

const val = (a: number[][], i: number, g: number): number => a[i]?.[g] ?? 0;
function add(a: number[][], i: number, g: number, d: number): void {
  const row = a[i]!;
  while (row.length <= g) row.push(0);
  row[g]! += d;
}

function goodId(s: TradeState, good: string): number {
  let g = s.goodIndex.get(good);
  if (g === undefined) {
    g = s.goods.length;
    s.goods.push(good);
    s.goodIndex.set(good, g);
  }
  return g;
}

const net = (ctx: Ctx): NetworkService => ctx.service('network');
const workforce = (ctx: Ctx): WorkforceService => ctx.service('workforce');
const pf = (ctx: Ctx): PathfindingService => ctx.service('pathfinding');
const profileOf = (ctx: Ctx) => pf(ctx).profile(ctx.config.caravan.profile);
const tileCol = (s: TradeState, t: number) => t % s.width;
const tileRow = (s: TradeState, t: number) => (t - (t % s.width)) / s.width;
const houseTile = (s: TradeState, h: number) => s.hRow[h]! * s.width + s.hCol[h]!;
const dist = (s: TradeState, a: number, b: number) =>
  hexDistance(offsetToAxial(s.hCol[a]!, s.hRow[a]!), offsetToAxial(s.hCol[b]!, s.hRow[b]!));

function liveHouses(s: TradeState): number[] {
  const out: number[] = [];
  for (let h = 0; h < s.hAlive.length; h++) if (s.hAlive[h]) out.push(h);
  return out;
}

const networkOf = (s: TradeState, ctx: Ctx, h: number) =>
  s.hAlive[h] ? net(ctx).networkOf(s.hSite[h]!) : -1;

function linked(s: TradeState, a: number, b: number): boolean {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  for (let i = 0; i < s.lA.length; i++) if (s.lA[i] === lo && s.lB[i] === hi) return true;
  return false;
}
const hasLinks = (s: TradeState, h: number) => s.lA.includes(h) || s.lB.includes(h);

/** Two trade houses may trade if they are linked, or if neither has any links yet. */
const allowed = (s: TradeState, a: number, b: number) =>
  linked(s, a, b) || (!hasLinks(s, a) && !hasLinks(s, b));

/** Route for a caravan between two tiles, or null if there is no way. */
function route(s: TradeState, ctx: Ctx, from: number, to: number): Int32Array | null {
  return pf(ctx).route(profileOf(ctx), tileCol(s, from), tileRow(s, from), tileCol(s, to), tileRow(s, to));
}

/** Leave units on a house's doorstep for its network's porters. */
function unload(s: TradeState, ctx: Ctx, h: number, g: number, amount: number): void {
  if (amount <= 0 || !s.hAlive[h]) return;
  net(ctx).offer(s.hSite[h]!, s.goods[g]!, amount);
  add(s.hPile, h, g, amount);
}

// --- Counting goods (the anti ping-pong rules) --------------------------------

/**
 * Units on their way into network `n`: ordered and still being gathered,
 * on a caravan heading there, or left on one of its trade houses' doorsteps.
 * They count toward the import target, so an importer never over-orders.
 */
function inbound(s: TradeState, ctx: Ctx, n: number, g: number): number {
  let units = 0;
  for (let o = 0; o < s.oFrom.length; o++) {
    if (s.oGood[o] === g && !s.oCancelled[o] && networkOf(s, ctx, s.oTo[o]!) === n) units += s.oAmount[o]!;
  }
  for (let c = 0; c < s.cState.length; c++) {
    if (s.cState[c] === Caravan.Out && s.cGood[c] === g && networkOf(s, ctx, s.cTarget[c]!) === n)
      units += s.cAmount[c]!;
  }
  for (let h = 0; h < s.hAlive.length; h++) {
    if (val(s.hPile, h, g) > 0 && networkOf(s, ctx, h) === n) units += val(s.hPile, h, g);
  }
  return units;
}

/** Units a network has promised to export but that are still in its stock. */
function outgoing(s: TradeState, ctx: Ctx, n: number, g: number): number {
  let units = 0;
  for (let o = 0; o < s.oFrom.length; o++) {
    if (s.oGood[o] === g && networkOf(s, ctx, s.oFrom[o]!) === n) units += s.oAmount[o]! - s.oGathered[o]!;
  }
  return units;
}

/** How far a line imports: its Min, or its Max for a hub. */
const importTarget = (line: StockLine) => (line.toMax ? line.max : line.min);

/**
 * Units network `m` can export to an importer whose own line for the good is
 * `importer` and that holds `position` units (stock plus inbound).
 *
 * Only stock above the supplier's Min leaves, so a supplier never falls below
 * its own import target and never orders the goods back. The one pair that
 * could pass goods back and forth is two hubs (both import to Max) whose
 * stock sits between Min and Max: they only even out their fill (stock / Max).
 */
function exportable(
  s: TradeState,
  ctx: Ctx,
  m: number,
  g: number,
  importer: StockLine,
  position: number,
): number {
  const good = s.goods[g]!;
  const line = ctx.service('stockLines').line(m, good);
  const stock = net(ctx).stock(m, good) - outgoing(s, ctx, m, g);
  const above = stock - line.min;
  if (!line.toMax || !importer.toMax || line.max === 0) return above;
  const total = line.max + importer.max;
  return Math.min(above, Math.floor((stock * importer.max - position * line.max) / total));
}

// --- Planning ------------------------------------------------------------------

/** Hire or release caravan drivers so each house has the caravans it wants. */
function staff(s: TradeState, ctx: Ctx): void {
  for (const h of liveHouses(s)) {
    // Outside every network (on lost land, say) it needs nobody.
    const wanted = networkOf(s, ctx, h) >= 0 ? s.hWanted[h]! : 0;
    if (s.hDrivers[h]! < wanted) {
      const given = workforce(ctx).claim(s.hSite[h]!, wanted - s.hDrivers[h]!);
      for (let i = 0; i < given; i++) hire(s, h);
    }
    for (let c = 0; c < s.cState.length && s.hDrivers[h]! > wanted; c++) {
      if (s.cHouse[c] !== h || s.cState[c] !== Caravan.Idle) continue;
      s.cState[c] = Caravan.Gone;
      s.hDrivers[h]!--;
      workforce(ctx).release(s.hSite[h]!, 1);
    }
  }
}

function hire(s: TradeState, h: number): void {
  let c = s.cState.indexOf(Caravan.Gone);
  if (c < 0) {
    c = s.cState.length;
    s.cHouse.push(0);
    s.cState.push(0);
    s.cTile.push(0);
    s.cPath.push(new Int32Array(0));
    s.cStep.push(0);
    s.cProgress.push(0);
    s.cGood.push(-1);
    s.cAmount.push(0);
    s.cTarget.push(-1);
  }
  s.cHouse[c] = h;
  s.cState[c] = Caravan.Idle;
  s.cTile[c] = houseTile(s, h);
  s.cPath[c] = new Int32Array(0);
  s.cStep[c] = 0;
  s.cProgress[c] = 0;
  s.cGood[c] = -1;
  s.cAmount[c] = 0;
  s.cTarget[c] = -1;
  s.hDrivers[h]!++;
}

/**
 * Pull, not push: for each network with a trade house, in priority order, every
 * stock line short of its import target orders goods from the nearest allowed trade
 * house whose network has some to spare.
 */
function plan(s: TradeState, ctx: Ctx): void {
  const houses = liveHouses(s);
  const byNet = new Map<number, number[]>();
  for (const h of houses) {
    const n = networkOf(s, ctx, h);
    if (n < 0) continue;
    if (!byNet.has(n)) byNet.set(n, []);
    byNet.get(n)!.push(h);
  }
  const best = (list: number[]) => Math.max(...list.map((h) => s.hPriority[h]!));
  const importers = [...byNet].sort((a, b) => best(b[1]) - best(a[1]) || a[0] - b[0]);
  const stockLines = ctx.service('stockLines');
  const capacity = ctx.config.caravan.capacity;

  for (const [n, own] of importers) {
    for (const line of stockLines.lines(n)) {
      const g = goodId(s, line.good);
      const target = importTarget(line);
      let deficit = target - net(ctx).stock(n, line.good) - inbound(s, ctx, n, g);
      const spare = new Map<number, number>();
      /** Supplier and importer houses with no way between them, this round. */
      const blocked = new Set<number>();
      while (deficit > 0) {
        let from = -1;
        let to = -1;
        let bestDist = Infinity;
        for (const y of houses) {
          const m = networkOf(s, ctx, y);
          if (m < 0 || m === n) continue;
          if (!spare.has(m)) {
            const position = target - deficit;
            spare.set(m, exportable(s, ctx, m, g, line, position));
          }
          if (spare.get(m)! <= 0) continue;
          for (const x of own) {
            const k = dist(s, x, y);
            if (k >= bestDist || !allowed(s, x, y) || blocked.has(y * 65536 + x)) continue;
            bestDist = k;
            from = y;
            to = x;
          }
        }
        if (from < 0) break;
        if (!route(s, ctx, houseTile(s, from), houseTile(s, to))) {
          blocked.add(from * 65536 + to);
          continue;
        }
        const m = networkOf(s, ctx, from);
        const amount = Math.min(deficit, spare.get(m)!, capacity);
        s.oFrom.push(from);
        s.oTo.push(to);
        s.oGood.push(g);
        s.oAmount.push(amount);
        s.oGathered.push(0);
        s.oCancelled.push(0);
        net(ctx).request(s.hSite[from]!, line.good, amount);
        spare.set(m, spare.get(m)! - amount);
        deficit -= amount;
      }
    }
  }
}

function removeOrder(s: TradeState, o: number): void {
  for (const list of [s.oFrom, s.oTo, s.oGood, s.oAmount, s.oGathered, s.oCancelled]) list.splice(o, 1);
}

/** Orders that are fully gathered leave with the first idle caravan of their house. */
function dispatch(s: TradeState, ctx: Ctx): void {
  for (let o = 0; o < s.oFrom.length;) {
    if (s.oGathered[o]! < s.oAmount[o]!) {
      o++;
      continue;
    }
    if (s.oCancelled[o]) {
      removeOrder(s, o);
      continue;
    }
    const from = s.oFrom[o]!;
    let c = -1;
    for (let i = 0; i < s.cState.length; i++) {
      if (s.cHouse[i] === from && s.cState[i] === Caravan.Idle) {
        c = i;
        break;
      }
    }
    if (c < 0) {
      o++;
      continue;
    }
    const to = s.oTo[o]!;
    const path = route(s, ctx, houseTile(s, from), houseTile(s, to));
    if (!path) {
      // The way was cut since the order: the goods go back to the supplier's network.
      unload(s, ctx, from, s.oGood[o]!, s.oAmount[o]!);
    } else {
      s.cState[c] = Caravan.Out;
      s.cGood[c] = s.oGood[o]!;
      s.cAmount[c] = s.oAmount[o]!;
      s.cTarget[c] = to;
      s.cPath[c] = path;
      s.cStep[c] = 0;
      s.cProgress[c] = 0;
    }
    removeOrder(s, o);
  }
}

function sendHome(s: TradeState, ctx: Ctx, c: number): void {
  s.cState[c] = Caravan.Back;
  s.cTarget[c] = -1;
  const home = houseTile(s, s.cHouse[c]!);
  // No way home: walk straight in (as porters do), slowly.
  s.cPath[c] = route(s, ctx, s.cTile[c]!, home) ?? Int32Array.of(home);
  s.cStep[c] = 0;
  s.cProgress[c] = 0;
}

function arrive(s: TradeState, ctx: Ctx, c: number): void {
  if (s.cState[c] === Caravan.Out) {
    const to = s.cTarget[c]!;
    if (s.hAlive[to]) {
      unload(s, ctx, to, s.cGood[c]!, s.cAmount[c]!);
      ctx.emit('trade/arrived', {
        fromSite: s.hSite[s.cHouse[c]!]!,
        toSite: s.hSite[to]!,
        good: s.goods[s.cGood[c]!]!,
        amount: s.cAmount[c]!,
      });
      s.cGood[c] = -1;
      s.cAmount[c] = 0;
    }
    sendHome(s, ctx, c);
    return;
  }
  // Home. Anything still carried (its buyer was gone) goes to this network.
  if (s.cAmount[c]! > 0) unload(s, ctx, s.cHouse[c]!, s.cGood[c]!, s.cAmount[c]!);
  s.cState[c] = Caravan.Idle;
  s.cGood[c] = -1;
  s.cAmount[c] = 0;
  s.cPath[c] = new Int32Array(0);
  s.cStep[c] = 0;
  s.cProgress[c] = 0;
}

function move(s: TradeState, ctx: Ctx): void {
  const pathfinding = pf(ctx);
  const profile = profileOf(ctx);
  const { speed } = ctx.config.caravan;
  for (let c = 0; c < s.cState.length; c++) {
    const st = s.cState[c]!;
    if (st !== Caravan.Out && st !== Caravan.Back) continue;
    s.cProgress[c]! += speed;
    const path = s.cPath[c]!;
    while (s.cStep[c]! < path.length) {
      const cur = s.cTile[c]!;
      const next = path[s.cStep[c]!]!;
      let cost = pathfinding.stepCost(
        profile,
        tileCol(s, cur),
        tileRow(s, cur),
        tileCol(s, next),
        tileRow(s, next),
      );
      if (cost === 0) cost = 1000;
      if (s.cProgress[c]! < cost) break;
      s.cProgress[c]! -= cost;
      s.cTile[c] = next;
      s.cStep[c]!++;
      s.steps.push(next);
    }
    if (s.cStep[c]! >= path.length) {
      s.cProgress[c] = 0;
      arrive(s, ctx, c);
    }
  }
}

/** A building went up on a tile: caravans whose way led across it or its walls find a new one. */
function footprintChanged(s: TradeState, ctx: Ctx, col: number, row: number): void {
  const blocked = new Set<number>([row * s.width + col]);
  for (const [dc, dr] of offsetSteps(row)) blocked.add((row + dr) * s.width + col + dc);
  for (let c = 0; c < s.cState.length; c++) {
    const st = s.cState[c]!;
    if (st !== Caravan.Out && st !== Caravan.Back) continue;
    const path = s.cPath[c]!;
    const end = path.length - 1;
    let crosses = blocked.has(s.cTile[c]!);
    for (let k = s.cStep[c]!; k < end && !crosses; k++) crosses = blocked.has(path[k]!);
    if (!crosses || end < 0) continue;
    const way = route(s, ctx, s.cTile[c]!, path[end]!);
    if (way) {
      s.cPath[c] = way;
      s.cStep[c] = 0;
    }
  }
}

// --- Houses ------------------------------------------------------------------------

function placeHouse(
  s: TradeState,
  ctx: Ctx,
  col: number,
  row: number,
  built = -1,
  rotation?: number,
): number {
  const world = ctx.service('world');
  if (!world.layers.inBounds(col, row)) return -1;
  let site = built;
  if (site < 0) {
    for (const h of liveHouses(s)) if (s.hCol[h] === col && s.hRow[h] === row) return -1;
    const p = profileOf(ctx);
    // Walkers must reach it from some side (its door comes later, from World).
    const walkable = offsetSteps(row).some(
      ([dc, dr]) => pf(ctx).stepCost(p, col + dc, row + dr, col, row) > 0,
    );
    if (!walkable) return -1;
    site = net(ctx).addSite(col, row, rotation);
    // A trade house belongs to a network: it must stand in a depot's area.
    if (net(ctx).networkOf(site) < 0) {
      net(ctx).removeSite(site);
      return -1;
    }
    if (ctx.config.constructHouses) {
      // A construction site first: it becomes a trade house once 'construction/finished' says so.
      s.bSite.push(site);
      s.bCol.push(col);
      s.bRow.push(row);
      ctx.emit('construction/start', { site, kind: 'trade-house', col, row });
      return -1;
    }
  }
  const h = s.hAlive.length;
  s.hCol.push(col);
  s.hRow.push(row);
  s.hSite.push(site);
  s.hAlive.push(1);
  s.hPriority.push(0);
  s.hWanted.push(ctx.config.caravansPerHouse);
  s.hDrivers.push(0);
  s.hPile.push([]);
  return h;
}

/** The trade house goes. A ruin leaves goods gathered for its orders on the ground. */
function removeHouse(s: TradeState, ctx: Ctx, h: number, ruin = false): void {
  if (!s.hAlive[h]) return;
  // Its caravans and what they carry are lost; caravans heading here turn back.
  for (let c = 0; c < s.cState.length; c++) {
    if (s.cState[c] === Caravan.Gone) continue;
    if (s.cHouse[c] === h) s.cState[c] = Caravan.Gone;
    else if (s.cState[c] === Caravan.Out && s.cTarget[c] === h) sendHome(s, ctx, c);
  }
  workforce(ctx).release(s.hSite[h]!, s.hDrivers[h]!);
  s.hDrivers[h] = 0;
  for (let o = s.oFrom.length - 1; o >= 0; o--) {
    if (s.oFrom[o] === h) {
      if (ruin) unload(s, ctx, h, s.oGood[o]!, s.oGathered[o]!);
      removeOrder(s, o);
    } else if (s.oTo[o] === h) s.oCancelled[o] = 1;
  }
  for (let i = s.lA.length - 1; i >= 0; i--) {
    if (s.lA[i] === h || s.lB[i] === h) {
      s.lA.splice(i, 1);
      s.lB.splice(i, 1);
    }
  }
  if (ruin) ctx.emit('construction/demolished', { site: s.hSite[h]!, kind: 'trade-house' });
  else net(ctx).removeSite(s.hSite[h]!);
  s.hAlive[h] = 0;
  s.hPile[h] = [];
}

// --- Commands, queries, snapshot -----------------------------------------------------

const obj = (d: unknown): Record<string, unknown> | null =>
  typeof d === 'object' && d !== null ? (d as Record<string, unknown>) : null;
const houseArg = (s: TradeState, d: unknown, key = 'house'): number => {
  const id = obj(d)?.[key];
  return isInt(id) && id >= 0 && id < s.hAlive.length && s.hAlive[id] ? id : -1;
};

export interface TradeHouseSnapshot {
  id: number;
  col: number;
  row: number;
  network: number;
  priority: number;
  caravans: number;
  wanted: number;
  /** Houses this one is linked to. */
  links: number[];
}

export interface TradeSnapshot {
  houses: TradeHouseSnapshot[];
  /** Trade houses being built: col, row. */
  building?: { col: number; row: number }[];
  goods: string[];
  /** Travelling caravans: col, row, good index (-1 = empty), caravan id, per caravan. */
  caravans: Int32Array;
}

function houseSnapshots(s: TradeState, ctx: Ctx): TradeHouseSnapshot[] {
  return liveHouses(s).map((h) => {
    const links: number[] = [];
    for (let i = 0; i < s.lA.length; i++) {
      if (s.lA[i] === h) links.push(s.lB[i]!);
      if (s.lB[i] === h) links.push(s.lA[i]!);
    }
    return {
      id: h,
      col: s.hCol[h]!,
      row: s.hRow[h]!,
      network: networkOf(s, ctx, h),
      priority: s.hPriority[h]!,
      caravans: s.hDrivers[h]!,
      wanted: s.hWanted[h]!,
      links: links.sort((a, b) => a - b),
    };
  });
}

const STATE_NAMES = ['idle', 'out', 'back'];

export const tradeModule = defineModule<TradeState, TradeConfig>({
  id: 'trade',
  needs: ['world', 'pathfinding', 'network', 'stockLines', 'workforce'],
  defaults: TRADE_DEFAULTS,

  init(ctx) {
    checkConfig(ctx.config);
    profileOf(ctx); // fail early on an unknown profile
    return {
      width: ctx.service('world').layers.widthTiles,
      goods: [],
      bSite: [],
      bCol: [],
      bRow: [],
      hCol: [],
      hRow: [],
      hSite: [],
      hAlive: [],
      hPriority: [],
      hWanted: [],
      hDrivers: [],
      hPile: [],
      lA: [],
      lB: [],
      oFrom: [],
      oTo: [],
      oGood: [],
      oAmount: [],
      oGathered: [],
      oCancelled: [],
      cHouse: [],
      cState: [],
      cTile: [],
      cPath: [],
      cStep: [],
      cProgress: [],
      cGood: [],
      cAmount: [],
      cTarget: [],
      goodIndex: new Map(),
      steps: [],
    };
  },

  tick(s, ctx) {
    if (ctx.tick % ctx.config.planEvery === 0) {
      staff(s, ctx);
      plan(s, ctx);
    }
    dispatch(s, ctx);
    move(s, ctx);
    if (s.steps.length > 0 && ctx.config.caravan.wearSteps > 0) {
      ctx.emit('trade/traffic', { tiles: s.steps, amount: ctx.config.caravan.wearSteps });
    }
    s.steps = [];
  },

  commands: {
    /** { col, row }: a trade house, inside a depot's area. */
    'trade/placeHouse'(s, d, ctx) {
      const o = obj(d);
      if (!o || !isInt(o['col']) || !isInt(o['row'])) return;
      const rotation = rotationOf(o);
      if (rotation === null) return;
      // The world's build rules: dry, flat-enough ground, a free tile inside a depot area.
      if (ctx.service('world').permitBuild(o['col'], o['row'], 'building', 'trade-house', rotation))
        placeHouse(s, ctx, o['col'], o['row'], -1, rotation);
    },
    /** { house } */
    'trade/removeHouse'(s, d, ctx) {
      const h = houseArg(s, d);
      if (h >= 0) removeHouse(s, ctx, h);
    },
    /** { house, count }: caravans wanted, up to maxCaravans. */
    'trade/setCaravans'(s, d, ctx) {
      const h = houseArg(s, d);
      const count = obj(d)?.['count'];
      if (h >= 0 && isInt(count)) s.hWanted[h] = Math.max(0, Math.min(count, ctx.config.maxCaravans));
    },
    /** { house, priority }: higher priority importers are served first. */
    'trade/setPriority'(s, d) {
      const h = houseArg(s, d);
      const priority = obj(d)?.['priority'];
      if (h >= 0 && isInt(priority)) s.hPriority[h] = Math.max(-9, Math.min(9, priority));
    },
    /** { a, b }: allow two trade houses to trade. A linked house trades only with its links. */
    'trade/link'(s, d) {
      const a = houseArg(s, d, 'a');
      const b = houseArg(s, d, 'b');
      if (a < 0 || b < 0 || a === b || linked(s, a, b)) return;
      s.lA.push(Math.min(a, b));
      s.lB.push(Math.max(a, b));
    },
    /** { a, b } */
    'trade/unlink'(s, d) {
      const a = houseArg(s, d, 'a');
      const b = houseArg(s, d, 'b');
      for (let i = 0; i < s.lA.length; i++) {
        if (s.lA[i] === Math.min(a, b) && s.lB[i] === Math.max(a, b)) {
          s.lA.splice(i, 1);
          s.lB.splice(i, 1);
          return;
        }
      }
    },
  },

  on: {
    'construction/cancel'(s, { site }) {
      const b = s.bSite.indexOf(site);
      if (b >= 0) s.bSite[b] = -1;
    },
    'construction/finished'(s, { site }, ctx) {
      const b = s.bSite.indexOf(site);
      if (b < 0) return;
      s.bSite[b] = -1;
      placeHouse(s, ctx, s.bCol[b]!, s.bRow[b]!, site);
    },
    'territory/ruined'(s, { col, row }, ctx) {
      for (const h of liveHouses(s)) if (s.hCol[h] === col && s.hRow[h] === row) removeHouse(s, ctx, h, true);
    },
    'world/footprint'(s, { col, row, occupied }, ctx) {
      if (occupied) footprintChanged(s, ctx, col, row);
    },
    /** Goods for an order reached the supplier's doorstep. */
    'network/delivered'(s, { site, good, amount }, ctx) {
      const h = s.hSite.indexOf(site);
      if (h < 0 || !s.hAlive[h]) return;
      const g = goodId(s, good);
      for (let left = amount; left > 0; left--) {
        let o = 0;
        while (
          o < s.oFrom.length &&
          !(s.oFrom[o] === h && s.oGood[o] === g && s.oGathered[o]! < s.oAmount[o]!)
        )
          o++;
        if (o < s.oFrom.length) s.oGathered[o]!++;
        // Nobody wants it any more: back to the network.
        if (o >= s.oFrom.length || s.oCancelled[o]) unload(s, ctx, h, g, 1);
      }
    },
    'network/pickedUp'(s, { site, good, amount }) {
      const h = s.hSite.indexOf(site);
      if (h < 0 || !s.hAlive[h]) return;
      const g = goodId(s, good);
      add(s.hPile, h, g, -Math.min(amount, val(s.hPile, h, g)));
    },
  },

  hash(s, h) {
    const ints = (list: readonly number[]) => {
      h.u32(list.length);
      for (const v of list) h.i32(v);
    };
    h.u32(s.goods.length);
    for (const g of s.goods) h.string(g);
    for (const list of [
      s.bSite,
      s.bCol,
      s.bRow,
      s.hCol,
      s.hRow,
      s.hSite,
      s.hAlive,
      s.hPriority,
      s.hWanted,
      s.hDrivers,
      s.lA,
      s.lB,
      s.oFrom,
      s.oTo,
      s.oGood,
      s.oAmount,
      s.oGathered,
      s.oCancelled,
      s.cHouse,
      s.cState,
      s.cTile,
      s.cStep,
      s.cProgress,
      s.cGood,
      s.cAmount,
      s.cTarget,
    ]) {
      ints(list);
    }
    h.u32(s.hPile.length);
    for (const row of s.hPile) ints(row);
    for (const path of s.cPath) h.bytes(path);
  },

  console: {
    'trade-house': {
      help: "Place a trade house in a depot's area: by caravan, it imports what the network's stock lines lack",
      usage: '<col> <row> [rotation 0..5]',
      command: 'trade/placeHouse',
      parse: placeArgs,
    },
    'remove-trade-house': {
      help: 'Remove a trade house. Its caravans and what they carry are lost',
      usage: '<house>',
      command: 'trade/removeHouse',
      parse: (args) => (maxArgs(args, 1), { house: intArg(args, 0, 'house') }),
    },
    caravans: {
      help: 'Set how many caravans a trade house runs (each needs a driver)',
      usage: '<house> <count>',
      command: 'trade/setCaravans',
      parse: (args) => (
        maxArgs(args, 2),
        { house: intArg(args, 0, 'house'), count: intArg(args, 1, 'count') }
      ),
    },
    'trade-priority': {
      help: 'Set a trade house priority (-9..9): higher priority importers get goods first',
      usage: '<house> <priority>',
      command: 'trade/setPriority',
      parse: (args) => (
        maxArgs(args, 2),
        { house: intArg(args, 0, 'house'), priority: intArg(args, 1, 'priority') }
      ),
    },
    'trade-link': {
      help: 'Link two trade houses. A house with links trades only with them; with none, with any unlinked house',
      usage: '<house> <house>',
      command: 'trade/link',
      parse: (args) => (maxArgs(args, 2), { a: intArg(args, 0, 'house'), b: intArg(args, 1, 'house') }),
    },
    'trade-unlink': {
      help: 'Remove the link between two trade houses',
      usage: '<house> <house>',
      command: 'trade/unlink',
      parse: (args) => (maxArgs(args, 2), { a: intArg(args, 0, 'house'), b: intArg(args, 1, 'house') }),
    },
  },

  queries: {
    'trade-houses': {
      help: 'List trade houses: place, network, priority, caravans, links, goods left on the doorstep',
      run(s, args, ctx) {
        maxArgs(args, 0);
        return houseSnapshots(s, ctx).map((house) => {
          const doorstep: Record<string, number> = {};
          s.hPile[house.id]!.forEach((n, g) => {
            if (n > 0) doorstep[s.goods[g]!] = n;
          });
          return { ...house, doorstep };
        });
      },
    },
    'trade-orders': {
      help: 'Orders being gathered at supplier trade houses, oldest first',
      run(s, args) {
        maxArgs(args, 0);
        return s.oFrom.map((from, o) => ({
          from,
          to: s.oTo[o]!,
          good: s.goods[s.oGood[o]!]!,
          amount: s.oAmount[o]!,
          gathered: s.oGathered[o]!,
          cancelled: s.oCancelled[o] === 1,
        }));
      },
    },
    'trade-caravans': {
      help: 'Caravans: house, place, state, load, where to, steps left',
      run(s, args) {
        maxArgs(args, 0);
        const out = [];
        for (let c = 0; c < s.cState.length; c++) {
          const st = s.cState[c]!;
          if (st === Caravan.Gone) continue;
          out.push({
            caravan: c,
            house: s.cHouse[c]!,
            col: tileCol(s, s.cTile[c]!),
            row: tileRow(s, s.cTile[c]!),
            state: STATE_NAMES[st]!,
            good: s.cGood[c]! >= 0 ? s.goods[s.cGood[c]!]! : null,
            amount: s.cAmount[c]!,
            to: st === Caravan.Out ? s.cTarget[c]! : null,
            stepsLeft: s.cPath[c]!.length - s.cStep[c]!,
          });
        }
        return out;
      },
    },
    'trade-balance': {
      help: 'Per stock line of a network: Min, Max, import target, stock, goods on the way in, promised exports, spare above Min',
      usage: '[network=0]',
      run(s, args, ctx) {
        maxArgs(args, 1);
        const n = intArg(args, 0, 'network', 0);
        return ctx
          .service('stockLines')
          .lines(n)
          .map((line) => {
            const g = s.goodIndex.get(line.good) ?? -1;
            const incoming = g < 0 ? 0 : inbound(s, ctx, n, g);
            const promised = g < 0 ? 0 : outgoing(s, ctx, n, g);
            const stock = net(ctx).stock(n, line.good);
            return {
              good: line.good,
              min: line.min,
              max: line.max,
              importTo: line.toMax ? 'max' : 'min',
              stock,
              inbound: incoming,
              promised,
              spare: Math.max(0, stock - promised - line.min),
            };
          });
      },
    },
    'trade-stats': {
      help: 'Trade houses, caravans, orders and units on the road',
      stat: true,
      run(s, args) {
        maxArgs(args, 0);
        let onRoad = 0;
        let travelling = 0;
        for (let c = 0; c < s.cState.length; c++) {
          if (s.cState[c] === Caravan.Out || s.cState[c] === Caravan.Back) travelling++;
          if (s.cState[c] === Caravan.Out) onRoad += s.cAmount[c]!;
        }
        return {
          tradeHouses: liveHouses(s).length,
          caravans: s.cState.filter((st) => st >= Caravan.Idle).length,
          travelling,
          orders: s.oFrom.length,
          unitsOnRoad: onRoad,
        };
      },
    },
  },

  snapshot(s, ctx): TradeSnapshot {
    const caravans: number[] = [];
    for (let c = 0; c < s.cState.length; c++) {
      const st = s.cState[c]!;
      if (st !== Caravan.Out && st !== Caravan.Back) continue;
      caravans.push(tileCol(s, s.cTile[c]!), tileRow(s, s.cTile[c]!), s.cGood[c]!, c);
    }
    const building: { col: number; row: number }[] = [];
    for (let b = 0; b < s.bSite.length; b++)
      if (s.bSite[b]! >= 0) building.push({ col: s.bCol[b]!, row: s.bRow[b]! });
    return {
      houses: houseSnapshots(s, ctx),
      building,
      goods: [...s.goods],
      caravans: Int32Array.from(caravans),
    };
  },
});
