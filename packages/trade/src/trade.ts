import { defineModule, intArg, isInt, maxArgs, placeArgs, rotationOf, wordArg } from '@game/sim';
import { offsetSteps } from '@game/world';
import {
  addPartner,
  agree,
  barter,
  breakOff,
  cameHome,
  dealOfOrder,
  dropHouse,
  handOver,
  hashAbroad,
  newSeason,
  noWay,
  partnerSnapshots,
  planAbroad,
  readyLoad,
  setOut,
  tripOf,
  wayTo,
  type Above,
  type AbroadNews,
  type PartnerSnapshot,
} from './abroad';
import { checkConfig, TRADE_DEFAULTS, type TradeConfig } from './config';
import {
  dropParty,
  foundingInfo,
  handsLeft,
  hashParties,
  partySnapshots,
  recall,
  reroute,
  sendParty,
  surveyPost,
  takeForParty,
  tickParties,
  type FoundingInfo,
  type PartySnapshot,
} from './founding';
import type { StockLine } from './interfaces';
import './interfaces';
import {
  add,
  advance,
  allowed,
  Caravan,
  crosses,
  dist,
  goodId,
  hasLinks,
  houseTile,
  linked,
  liveHouses,
  net,
  networkOf,
  pf,
  profileOf,
  route,
  tileCol,
  tileRow,
  unload,
  val,
  workforce,
  type Ctx,
  type TradeState,
  type Walk,
} from './state';

// --- Counting goods (the anti ping-pong rules) --------------------------------

/**
 * Units on their way into network `n`: ordered and still being gathered,
 * on a caravan heading there (or bringing it home from other people), or left on
 * one of its trade houses' doorsteps.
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
  for (const t of s.abroad?.trips ?? []) {
    if (t.sell !== s.goods[g] || networkOf(s, ctx, s.cHouse[t.caravan]!) !== n) continue;
    units += s.cState[t.caravan] === Caravan.Out ? t.get : t.got;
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

/** How far a line imports: its Keep (min), its Make up to (max) for a hub, or not at all. */
const importTarget = ({ importTo, min, max }: StockLine) =>
  importTo === 'nothing' ? 0 : importTo === 'make' ? max : min;

/**
 * Units a network can export that has `stock` units nobody else was promised
 * and the stock line `line`, to an importer whose own line for the good is
 * `importer` and that holds `position` units (stock plus inbound).
 *
 * Only stock above the supplier's Keep (min) leaves, whatever its Make up to
 * (max) says, so a supplier that imports to Keep never orders the goods back.
 * The one pair that could pass goods back and forth is two hubs (both import
 * to Make up to) whose stock sits between the two numbers: they only even out
 * their fill (stock / max).
 */
function exportable(line: StockLine, stock: number, importer: StockLine, position: number): number {
  const above = stock - line.min;
  if (line.importTo !== 'make' || importer.importTo !== 'make' || line.max === 0) return above;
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
            const stock = net(ctx).stock(m, line.good) - outgoing(s, ctx, m, g);
            spare.set(m, exportable(stockLines.line(m, line.good), stock, line, target - deficit));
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
        // An order still here takes more first, up to a caravan's load.
        const open = s.oFrom.findIndex(
          (f, o) =>
            f === from && s.oTo[o] === to && s.oGood[o] === g && !s.oCancelled[o] && s.oAmount[o]! < capacity,
        );
        const amount = Math.min(deficit, spare.get(m)!, open < 0 ? capacity : capacity - s.oAmount[open]!);
        if (open >= 0) s.oAmount[open]! += amount;
        else {
          s.oFrom.push(from);
          s.oTo.push(to);
          s.oGood.push(g);
          s.oAmount.push(amount);
          s.oGathered.push(0);
          s.oCancelled.push(0);
          s.oReady?.push(-1);
        }
        net(ctx).request(s.hSite[from]!, line.good, amount);
        spare.set(m, spare.get(m)! - amount);
        deficit -= amount;
      }
    }
  }
}

/** Why a good that a network is short of, or that another one wants from it, doesn't move. */
export interface TradeWait {
  good: string;
  /** in: this network is short. out: `other` is short and would take it from here. */
  way: 'in' | 'out';
  /**
   * no-post: this network has no trading post. no-partner: its links allow none
   * that trades. none: no partner holds any. kept: the supplier has nothing
   * above its Keep. even: both are hubs, filled alike. no-way: no road there.
   */
  why: 'no-post' | 'no-partner' | 'none' | 'kept' | 'even' | 'no-way';
  /** Units the short network still misses. */
  short: number;
  /** The other network, -1 when it isn't about one. For `in`, the partner that comes closest. */
  other: number;
  /** The supplier's Keep and stock, and units of it promised to others already (0s without a supplier). */
  keep: number;
  stock: number;
  promised: number;
}

/** Everything a network waits for by trade or holds back from it, by the same rules as `plan`. */
export function tradeWaits(s: TradeState, ctx: Ctx, network: number): TradeWait[] {
  const housesOf = new Map<number, number[]>();
  for (const h of liveHouses(s)) {
    const n = networkOf(s, ctx, h);
    if (n >= 0) housesOf.set(n, [...(housesOf.get(n) ?? []), h]);
  }
  const others = [...housesOf.keys()].filter((n) => n !== network).sort((a, b) => a - b);
  if (others.length === 0) return [];
  const stockLines = ctx.service('stockLines');
  const mine = housesOf.get(network) ?? [];
  const pairs = (to: number, from: number) =>
    (housesOf.get(to) ?? []).flatMap((x) =>
      housesOf
        .get(from)!
        .filter((y) => allowed(s, x, y))
        .map((y) => [y, x] as const),
    );
  /** A good's number here, -1 while trade never moved it. A query must not hand out new ones. */
  const known = (good: string) => s.goodIndex.get(good) ?? -1;
  const missing = (n: number, line: StockLine) => {
    const g = known(line.good);
    return importTarget(line) - net(ctx).stock(n, line.good) - (g < 0 ? 0 : inbound(s, ctx, n, g));
  };
  /** What a supplier has to give, and why nothing if so. */
  const supply = (from: number, line: StockLine, short: number) => {
    const g = known(line.good);
    const theirs = stockLines.line(from, line.good);
    const stock = net(ctx).stock(from, line.good);
    const promised = g < 0 ? 0 : outgoing(s, ctx, from, g);
    const free = exportable(theirs, stock - promised, line, importTarget(line) - short);
    return { other: from, keep: theirs.min, stock, promised, free, above: stock - promised - theirs.min };
  };
  type Supply = ReturnType<typeof supply>;
  const reason = ({ stock, above }: Supply) => (stock <= 0 ? 'none' : above > 0 ? 'even' : 'kept');
  const row = ({ other, keep, stock, promised }: Supply) => ({ other, keep, stock, promised });
  const nobody = { other: -1, keep: 0, stock: 0, promised: 0 };

  const out: TradeWait[] = [];
  for (const line of stockLines.lines(network)) {
    const short = missing(network, line);
    if (short <= 0) continue;
    const wait = { good: line.good, way: 'in', short } as const;
    if (mine.length === 0) {
      out.push({ ...wait, ...nobody, why: 'no-post' });
      continue;
    }
    const partners = others.filter((m) => pairs(network, m).length > 0).map((m) => supply(m, line, short));
    if (partners.length === 0) {
      out.push({ ...wait, ...nobody, why: 'no-partner' });
      continue;
    }
    const giving = partners.filter((p) => p.free > 0);
    if (giving.length > 0) {
      // It is ordered at the next planning, unless no road leads there.
      const open = giving.some((p) =>
        pairs(network, p.other).some(([y, x]) => route(s, ctx, houseTile(s, y), houseTile(s, x))),
      );
      if (!open) out.push({ ...wait, ...row(giving[0]!), why: 'no-way' });
      continue;
    }
    const holding = partners.filter((p) => p.stock > 0);
    if (holding.length === 0) out.push({ ...wait, ...nobody, why: 'none' });
    else {
      const best = holding.reduce((a, b) => (b.above > a.above ? b : a));
      out.push({ ...wait, ...row(best), why: reason(best) });
    }
  }
  if (mine.length === 0) return out;
  for (const m of others) {
    if (pairs(m, network).length === 0) continue;
    for (const line of stockLines.lines(m)) {
      const short = missing(m, line);
      if (short <= 0) continue;
      const own = supply(network, line, short);
      if (own.free > 0 || own.stock <= 0) continue;
      out.push({ good: line.good, way: 'out', short, ...row(own), other: m, why: reason(own) });
    }
  }
  return out;
}

function removeOrder(s: TradeState, o: number): void {
  for (const list of [s.oFrom, s.oTo, s.oGood, s.oAmount, s.oGathered, s.oCancelled, s.oReady])
    list?.splice(o, 1);
}

/** Since when an order has had something ready to go, noted as it first does; -1 while it has nothing. */
function readySince(s: TradeState, ctx: Ctx, o: number): number {
  if (s.oGathered[o] === 0) return -1;
  const ready = (s.oReady ??= s.oFrom.map(() => -1));
  if (ready[o] === -1) ready[o] = ctx.tick;
  return ready[o]!;
}

/** An order is off at once: what lies ready goes back, and what comes in later follows (see 'network/delivered'). */
function dropOrder(s: TradeState, ctx: Ctx, o: number): void {
  const from = s.oFrom[o]!;
  unload(s, ctx, from, s.oGood[o]!, s.oGathered[o]!);
  net(ctx).withdraw?.(s.hSite[from]!, s.goods[s.oGood[o]!]!, s.oAmount[o]! - s.oGathered[o]!);
  removeOrder(s, o);
}

/** `dropOrder` for the deals with other people. */
const dropping = (s: TradeState, ctx: Ctx) => (o: number) => dropOrder(s, ctx, o);

/** What a network could pay other people with. */
const aboveKeep =
  (s: TradeState, ctx: Ctx): Above =>
  (n, good) => {
    const g = s.goodIndex.get(good);
    const promised = g === undefined ? 0 : outgoing(s, ctx, n, g);
    return net(ctx).stock(n, good) - promised - ctx.service('stockLines').line(n, good).min;
  };

/** The importer is gone: what lies ready goes back to the supplier's network, what is still on its way follows. */
function cancelOrder(s: TradeState, ctx: Ctx, o: number): void {
  if (s.oCancelled[o]) return;
  s.oCancelled[o] = 1;
  unload(s, ctx, s.oFrom[o]!, s.oGood[o]!, s.oGathered[o]!);
}

/**
 * Orders leave with the first idle caravan of their house once they fill it,
 * or once they have waited long enough, with what is there. The rest of such
 * an order stays, and grows on.
 */
function dispatch(s: TradeState, ctx: Ctx): void {
  const { capacity, waitTicks } = ctx.config.caravan;
  for (let o = 0; o < s.oFrom.length;) {
    if (s.oCancelled[o]) {
      if (s.oGathered[o]! < s.oAmount[o]!) o++;
      else removeOrder(s, o);
      continue;
    }
    const since = readySince(s, ctx, o);
    const load = s.oGathered[o]!;
    const waited = ctx.tick - since >= waitTicks;
    // A load for other people: the payment goes, once it buys what a caravan can carry home.
    const deal = dealOfOrder(s, s.oTo[o]!);
    const bargain = deal && since >= 0 ? readyLoad(s, ctx, deal, load, waited) : null;
    if (since < 0 || (deal ? !bargain : load < capacity && !waited)) {
      o++;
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
    const path = deal ? wayTo(s, ctx, deal) : route(s, ctx, houseTile(s, from), houseTile(s, to));
    if (!path) {
      // The way was cut since the order: the goods go back to the supplier's network.
      if (deal) noWay(ctx, deal);
      dropOrder(s, ctx, o);
    } else {
      s.cState[c] = Caravan.Out;
      s.cGood[c] = s.oGood[o]!;
      s.cAmount[c] = bargain ? bargain.give : load;
      s.cTarget[c] = deal ? -1 : to;
      s.cPath[c] = path;
      s.cStep[c] = 0;
      s.cProgress[c] = 0;
      if (deal && bargain) {
        setOut(s, deal, c, bargain);
        // What the price of today doesn't take stays here.
        s.oGathered[o]! -= bargain.give;
        s.oAmount[o]! -= bargain.give;
        dropOrder(s, ctx, o);
      } else if (load >= s.oAmount[o]!) removeOrder(s, o);
      else {
        s.oAmount[o]! -= load;
        s.oGathered[o] = 0;
        s.oReady![o] = -1;
        o++;
      }
    }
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
  const trip = tripOf(s, c);
  if (s.cState[c] === Caravan.Out) {
    if (trip) {
      handOver(s, ctx, trip, dropping(s, ctx));
      sendHome(s, ctx, c);
      return;
    }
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
  // Home. Anything still carried (its buyer was gone, or it was bought from other people) goes to this network.
  if (trip) cameHome(s, ctx, trip);
  if (s.cAmount[c]! > 0) unload(s, ctx, s.cHouse[c]!, s.cGood[c]!, s.cAmount[c]!);
  s.cState[c] = Caravan.Idle;
  s.cGood[c] = -1;
  s.cAmount[c] = 0;
  s.cPath[c] = new Int32Array(0);
  s.cStep[c] = 0;
  s.cProgress[c] = 0;
}

/** A caravan's walk, as `advance` takes it. */
const walkOf = (s: TradeState, c: number): Walk => ({
  tile: s.cTile[c]!,
  path: s.cPath[c]!,
  step: s.cStep[c]!,
  progress: s.cProgress[c]!,
});

function move(s: TradeState, ctx: Ctx): void {
  for (let c = 0; c < s.cState.length; c++) {
    const st = s.cState[c]!;
    if (st !== Caravan.Out && st !== Caravan.Back) continue;
    const w = walkOf(s, c);
    const there = advance(s, ctx, w);
    s.cTile[c] = w.tile;
    s.cStep[c] = w.step;
    s.cProgress[c] = w.progress;
    if (there) arrive(s, ctx, c);
  }
}

/** A building went up on a tile: caravans whose way led across it or its walls find a new one. */
function footprintChanged(s: TradeState, ctx: Ctx, col: number, row: number): void {
  const blocked = new Set<number>([row * s.width + col]);
  for (const [dc, dr] of offsetSteps(row)) blocked.add((row + dr) * s.width + col + dc);
  for (let c = 0; c < s.cState.length; c++) {
    const st = s.cState[c]!;
    if (st !== Caravan.Out && st !== Caravan.Back) continue;
    const w = walkOf(s, c);
    if (!crosses(w, blocked)) continue;
    const way = route(s, ctx, w.tile, w.path[w.path.length - 1]!);
    if (way) {
      s.cPath[c] = way;
      s.cStep[c] = 0;
    }
  }
  reroute(s, ctx, blocked);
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
  return openHouse(s, ctx, col, row, site, ctx.config.caravansPerHouse);
}

/** A finished trade house at `site`. */
function openHouse(
  s: TradeState,
  ctx: Ctx,
  col: number,
  row: number,
  site: number,
  caravans: number,
): number {
  const h = s.hAlive.length;
  s.hCol.push(col);
  s.hRow.push(row);
  s.hSite.push(site);
  s.hAlive.push(1);
  s.hPriority.push(0);
  s.hWanted.push(Math.min(caravans, ctx.config.maxCaravans));
  s.hDrivers.push(0);
  s.hPile.push([]);
  return h;
}

/** The trade house goes. A ruin leaves goods gathered for its orders on the ground. */
function removeHouse(s: TradeState, ctx: Ctx, h: number, ruin = false): void {
  if (!s.hAlive[h]) return;
  dropHouse(s, ctx, h, (o) => (ruin ? dropOrder(s, ctx, o) : removeOrder(s, o)));
  // Its caravans and what they carry are lost; caravans heading here turn back.
  for (let c = 0; c < s.cState.length; c++) {
    if (s.cState[c] === Caravan.Gone) continue;
    if (s.cHouse[c] === h) s.cState[c] = Caravan.Gone;
    else if (s.cState[c] === Caravan.Out && s.cTarget[c] === h) sendHome(s, ctx, c);
  }
  dropParty(s, ctx, h);
  workforce(ctx).release(s.hSite[h]!, s.hDrivers[h]!);
  s.hDrivers[h] = 0;
  for (let o = s.oFrom.length - 1; o >= 0; o--) {
    if (s.oFrom[o] === h) {
      if (ruin) unload(s, ctx, h, s.oGood[o]!, s.oGathered[o]!);
      removeOrder(s, o);
    } else if (s.oTo[o] === h) cancelOrder(s, ctx, o);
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
  /** The most caravans it may want. */
  maxCaravans: number;
  /** Houses this one is linked to. */
  links: number[];
  /** The trading post a founding party set up: it is a depot too, and comes down with it. */
  post?: boolean;
}

export interface TradeSnapshot {
  houses: TradeHouseSnapshot[];
  /** Founding parties that are getting ready, travelling or building. Left out when there are none. */
  parties?: PartySnapshot[];
  /** What a founding party takes along and founds. Left out where no parties are sent. */
  founding?: FoundingInfo;
  /** Trade houses being built: col, row. */
  building?: { col: number; row: number }[];
  /** Other people to trade with, and what is agreed with them. Left out where there are none. */
  partners?: PartnerSnapshot[];
  /** The latest news of that trade, oldest first. */
  news?: AbroadNews[];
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
      maxCaravans: ctx.config.maxCaravans,
      links: links.sort((a, b) => a - b),
      ...(isPost(s, h) ? { post: true } : {}),
    };
  });
}

const isPost = (s: TradeState, h: number) => s.posts?.some((p) => p.house === h) ?? false;

const dealArgs = (args: readonly string[]) => (
  maxArgs(args, 4),
  {
    house: intArg(args, 0, 'house'),
    sell: wordArg(args, 1, 'good for sale'),
    pay: wordArg(args, 2, 'good wanted'),
    loads: intArg(args, 3, 'loads'),
  }
);

const STATE_NAMES = ['idle', 'out', 'back'];

export const tradeModule = defineModule<TradeState, TradeConfig>({
  id: 'trade',
  needs: ['time', 'world', 'pathfinding', 'network', 'stockLines', 'outposts', 'workforce'],
  provides: ['partners'],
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

  provide: (s) => ({ partners: { add: (p) => addPartner(s, p) } }),

  tick(s, ctx) {
    if (ctx.tick % ctx.config.planEvery === 0) {
      staff(s, ctx);
      plan(s, ctx);
      planAbroad(s, ctx, aboveKeep(s, ctx), dropping(s, ctx));
    }
    dispatch(s, ctx);
    move(s, ctx);
    tickParties(s, ctx, (p, site, doorstep) => {
      const h = openHouse(s, ctx, p.col, p.row, doorstep, ctx.config.founding.caravans);
      (s.posts ??= []).push({ house: h, site });
      // A home that trades only with its links gets one to its new post.
      if (s.hAlive[p.house] && hasLinks(s, p.house)) {
        s.lA.push(p.house);
        s.lB.push(h);
      }
    });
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
      // A trading post comes down as the depot it is.
      if (h >= 0 && !isPost(s, h)) removeHouse(s, ctx, h);
    },
    /** { house, col, row, rotation? }: send a party from a trade house to found a trading post on that tile. */
    'trade/found'(s, d, ctx) {
      const o = obj(d);
      const h = houseArg(s, d);
      if (h < 0 || !o || !isInt(o['col']) || !isInt(o['row'])) return;
      const rotation = rotationOf(o);
      if (rotation !== null) sendParty(s, ctx, h, o['col'], o['row'], rotation);
    },
    /** { house }: its party unpacks, or turns back if it has left. Not once the post stands. */
    'trade/recall'(s, d, ctx) {
      const h = houseArg(s, d);
      if (h >= 0) recall(s, ctx, h);
    },
    /** { house, sell, pay, loads }: so many loads of `sell` from other people for `pay`. -1 = until stopped, 0 = no more. */
    'trade/barter'(s, d, ctx) {
      const h = houseArg(s, d);
      const o = obj(d);
      if (h >= 0 && o && isInt(o['loads']))
        barter(s, ctx, h, o['sell'], o['pay'], o['loads'], dropping(s, ctx));
    },
    /** { house, sell, pay, loads }: promise so many loads each season, at a better price. */
    'trade/agree'(s, d, ctx) {
      const h = houseArg(s, d);
      const o = obj(d);
      if (h >= 0 && o && isInt(o['loads'])) agree(s, ctx, h, o['sell'], o['pay'], o['loads']);
    },
    /** { id }: go back on an agreement. */
    'trade/breakOff'(s, d, ctx) {
      breakOff(s, ctx, obj(d)?.['id'], dropping(s, ctx));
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
    'time/dayStarted'(s, _day, ctx) {
      if (s.abroad && ctx.service('time').date().day === 0) newSeason(s, ctx, dropping(s, ctx));
    },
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
      for (const h of liveHouses(s))
        if (s.hCol[h] === col && s.hRow[h] === row && !isPost(s, h)) removeHouse(s, ctx, h, true);
    },
    /** A trading post's depot is gone: its trade house goes too. */
    'network/depotRemoved'(s, { site }, ctx) {
      const post = s.posts?.find((p) => p.site === site);
      if (!post) return;
      s.posts = s.posts!.filter((p) => p !== post);
      removeHouse(s, ctx, post.house);
    },
    'workforce/leave'(s, { site, count }) {
      handsLeft(s, s.hSite.indexOf(site), count);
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
        else if (takeForParty(s, ctx, h, good)) continue;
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
    // Only games with an order that has goods ready: the others hash as before orders waited to fill up.
    if (s.oReady?.some((t) => t >= 0)) {
      h.string('ready');
      ints(s.oReady);
    }
    hashParties(s, h);
    hashAbroad(s, h);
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
    'found-post': {
      help: 'Send a party from a trade house to found a trading post far away: a depot, trade house and homes with a network of its own',
      usage: '<house> <col> <row> [rotation 0..5]',
      command: 'trade/found',
      parse: (args) => ({ house: intArg(args, 0, 'house'), ...placeArgs(args.slice(1)) }),
    },
    'recall-party': {
      help: "Call a trade house's founding party back, with all it carries",
      usage: '<house>',
      command: 'trade/recall',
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
    barter: {
      help: 'Order loads of a good from other people for one of yours, by caravan (see `partners`): -1 = until stopped, 0 = no more',
      usage: '<house> <good for sale> <good wanted> <loads>',
      command: 'trade/barter',
      parse: dealArgs,
    },
    agree: {
      help: 'Promise other people so many loads each season, at a better price (see `partners`)',
      usage: '<house> <good for sale> <good wanted> <loads>',
      command: 'trade/agree',
      parse: dealArgs,
    },
    'break-agreement': {
      help: 'Go back on an agreement: they make no new one for a year',
      usage: '<agreement>',
      command: 'trade/breakOff',
      parse: (args) => (maxArgs(args, 1), { id: intArg(args, 0, 'agreement') }),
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
    partners: {
      help: 'Other people to trade with: what they sell and want, what a load costs, your orders and agreements',
      run: (s, args, ctx) => (maxArgs(args, 0), partnerSnapshots(s, ctx, aboveKeep(s, ctx))),
    },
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
    'founding-parties': {
      help: 'Founding parties: from which trade house, to where, what they still wait for',
      run: (s, args, ctx) => (maxArgs(args, 0), partySnapshots(s, ctx)),
    },
    'can-found': {
      help: 'Whether a party from a trade house could found a trading post on a tile, and the way there in tiles and ticks',
      usage: '<house> <col> <row>',
      run(s, args, ctx) {
        maxArgs(args, 3);
        const house = houseArg(s, { house: intArg(args, 0, 'house') });
        if (house < 0) throw new Error(`No trade house ${args[0]}`);
        const col = intArg(args, 1, 'col');
        const row = intArg(args, 2, 'row');
        const { reason, tiles, ticks } = surveyPost(s, ctx, house, col, row);
        return { ok: reason === null, reason, tiles, ticks };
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
      help: 'Per stock line of a network: Keep (min), Make up to (max), import target, stock, goods on the way in, promised exports, spare above Keep',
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
              importTo: line.importTo,
              stock,
              inbound: incoming,
              promised,
              spare: Math.max(0, stock - promised - line.min),
            };
          });
      },
    },
    'trade-waits': {
      help: "Goods that don't move between a network and the others, and why: what it is short of, and what it holds back from others",
      usage: '[network=0]',
      run: (s, args, ctx) => (maxArgs(args, 1), tradeWaits(s, ctx, intArg(args, 0, 'network', 0))),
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
    const founding = foundingInfo(ctx);
    const partners = partnerSnapshots(s, ctx, aboveKeep(s, ctx));
    return {
      houses: houseSnapshots(s, ctx),
      ...(s.parties ? { parties: partySnapshots(s, ctx) } : {}),
      ...(founding ? { founding } : {}),
      building,
      ...(partners.length > 0 ? { partners } : {}),
      ...(s.abroad ? { news: s.abroad.news.map((n) => ({ ...n })) } : {}),
      goods: [...s.goods],
      caravans: Int32Array.from(caravans),
    };
  },
});
