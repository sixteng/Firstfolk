import type { Hasher } from '@game/sim';
import type {} from '@game/time';
import type { Market, TradePartner } from './interfaces';
import {
  Caravan,
  goodId,
  houseTile,
  net,
  networkOf,
  route,
  unload,
  type Ctx,
  type TradeState,
} from './state';

/**
 * Trade with other people. The player orders so many loads of one good for
 * another, or agrees on so many each season. A load is an order of its trade
 * house like any other (`oTo` holds the deal instead of a house), so it takes
 * turns with trade between the player's own networks for the same caravans. The
 * caravan carries the payment there and what it bought home.
 */

/** What an agreement holds both sides to. A load is always all of `give` for all of `get`. */
export interface Terms {
  /** Loads each season. */
  loads: number;
  get: number;
  give: number;
  /** Loads handed over this season, and seasons that fell short so far. */
  done: number;
  missed: number;
  /** 1 = the season it was made in, which doesn't count yet: its loads count for the next one. */
  first: number;
}

/** One good for another, from one trade house. */
export interface Deal {
  id: number;
  /** The partner's id. */
  with: string;
  house: number;
  sell: string;
  pay: string;
  /** Loads still wanted, -1 = until stopped. Not used by an agreement. */
  left: number;
  terms?: Terms;
  /** There was no way: the tick to look for one again. 0 = there is one, as far as anybody knows. */
  again: number;
}

/** A caravan on its way to a partner or back from them. */
export interface Trip {
  caravan: number;
  /** The deal it left for: it may have ended since. */
  deal: number;
  with: string;
  sell: string;
  pay: string;
  get: number;
  give: number;
  promised: boolean;
  /** What changed hands. The rest of the payment comes home too. */
  got: number;
  took: number;
}

/**
 * Something to tell the player. home: a caravan is back (`got` 0 = with all of its payment).
 * missed: a season fell short. ended: an agreement is over.
 */
export interface AbroadNews {
  /** Counts up over the game. */
  seq: number;
  day: number;
  kind: 'home' | 'missed' | 'ended';
  with: string;
  sell: string;
  pay: string;
  /** home: what the caravan bought, and what for. */
  got: number;
  gave: number;
  /** ended: `broken` by the player, or the partner `lacked` the goods, is `gone`, or `closed` their door. */
  why?: 'broken' | 'lacked' | 'gone' | 'closed';
}

export interface Abroad {
  deals: Deal[];
  trips: Trip[];
  nextId: number;
  news: AbroadNews[];
  seq: number;
  /** Partners who make no new agreement before a tick. */
  sour: { with: string; until: number }[];
}

/**
 * What the next load of an order or agreement waits for:
 * - `keep`: `short` more units of its payment above the network's Keep;
 * - `carrier`: a porter to bring the payment, or a caravan to take it;
 * - `unwanted`: they want no more of the payment now;
 * - `unsold`: they have none of the good for sale now.
 */
export interface LoadWait {
  why: 'keep' | 'carrier' | 'unwanted' | 'unsold';
  short?: number;
}

interface Load {
  get: number;
  give: number;
}

/** What the player sees of a partner and what they trade with them. No amounts: nobody knows their stores. */
export interface PartnerSnapshot {
  id: string;
  sells: string[];
  wants: string[];
  /** One load of each good for sale against each good wanted. */
  rates: { sell: string; pay: string; get: number; give: number }[];
  /** The same by agreement, and the most loads a season they would promise. Empty while they make none. */
  terms: { sell: string; pay: string; get: number; give: number; most: number }[];
  /** They don't trade with the player at all for now: the rest is empty then. Left out while they do. */
  closed?: true;
  /** They make no new agreement for now. */
  sour: boolean;
  /** Most loads in one order. */
  mostLoads: number;
  orders: {
    id: number;
    house: number;
    sell: string;
    pay: string;
    left: number;
    onTheWay: number;
    noWay: boolean;
    /** Left out when no load is to leave, there is no way, or they don't trade at all. */
    wait?: LoadWait;
  }[];
  agreements: ({
    id: number;
    house: number;
    sell: string;
    pay: string;
    onTheWay: number;
    noWay: boolean;
    wait?: LoadWait;
  } & Omit<Terms, 'first'>)[];
}

const NEWS_KEPT = 8;

/** Who there is to trade with: handed in by their modules, so not part of the state. */
const partners = new WeakMap<TradeState, TradePartner[]>();
export function addPartner(s: TradeState, p: TradePartner): void {
  partners.set(s, [...(partners.get(s) ?? []), p]);
}
const partnerOf = (s: TradeState, id: string) => partners.get(s)?.find((p) => p.id === id);
const marketOf = (s: TradeState, id: string): Market | null => {
  const p = partnerOf(s, id);
  return p?.door() && !p.closed() ? p.market() : null;
};

const abroadOf = (s: TradeState): Abroad =>
  (s.abroad ??= { deals: [], trips: [], nextId: 1, news: [], seq: 0, sour: [] });

/** What `oTo` holds for a deal's load: never a house, and never -1. */
const orderTo = (deal: Deal) => -1 - deal.id;
export const dealOfOrder = (s: TradeState, to: number): Deal | undefined =>
  s.abroad?.deals.find((d) => orderTo(d) === to);
export const tripOf = (s: TradeState, caravan: number): Trip | undefined =>
  s.abroad?.trips.find((t) => t.caravan === caravan);

function tell(s: TradeState, ctx: Ctx, news: Omit<AbroadNews, 'seq' | 'day'>): void {
  const a = abroadOf(s);
  a.news.push({ seq: ++a.seq, day: Math.floor(ctx.tick / ctx.service('time').ticksPerDay), ...news });
  if (a.news.length > NEWS_KEPT) a.news.shift();
}

// --- Prices -------------------------------------------------------------------

/** The most of a good at a price in percent of its value, with at most `mostGive` to pay. Rounded their way. */
export function loadFor(
  value: { sell: number; pay: number },
  percent: number,
  mostGet: number,
  mostGive: number,
): Load | null {
  const cost = value.sell * percent;
  const worth = value.pay * 100;
  const get = Math.min(mostGet, Math.floor((mostGive * worth) / cost));
  return get < 1 ? null : { get, give: Math.ceil((get * cost) / worth) };
}

const isOut = (s: TradeState, t: Trip) => s.cState[t.caravan] === Caravan.Out;
const underway = (s: TradeState, deal: Deal): number =>
  s.abroad!.trips.reduce((n, t) => (t.deal === deal.id && isOut(s, t) ? n + 1 : n), 0);

/** Loads of a deal that still have to leave. */
const toGo = (s: TradeState, d: Deal): number =>
  d.terms ? d.terms.loads - d.terms.done - underway(s, d) : d.left < 0 ? Infinity : d.left - underway(s, d);

/** Units of a good that caravans under way and this season's promises already take (or bring). */
function spoken(s: TradeState, partner: string, good: string, way: 'sell' | 'pay'): number {
  const { trips = [], deals = [] } = s.abroad ?? {};
  let units = 0;
  for (const t of trips)
    if (t.with === partner && t[way] === good && isOut(s, t)) units += way === 'sell' ? t.get : t.give;
  for (const d of deals)
    if (d.terms && d.with === partner && d[way] === good)
      units += Math.max(0, toGo(s, d)) * (way === 'sell' ? d.terms.get : d.terms.give);
  return units;
}

/** What the partner still has for sale and still wants, next to what is spoken for. Null: no deal now. */
function openFor(s: TradeState, m: Market, d: { with: string; sell: string; pay: string }) {
  const sell = m.sells.find((x) => x.good === d.sell);
  const pay = m.wants.find((x) => x.good === d.pay);
  if (!sell || !pay) return null;
  const free = sell.amount - spoken(s, d.with, d.sell, 'sell');
  if (free < 1 || pay.amount - spoken(s, d.with, d.pay, 'pay') < 1) return null;
  return { free, percent: pay.percent, value: { sell: sell.value, pay: pay.value } };
}

/** A caravan's full load of a deal at today's price; null while there is no such deal to be had. */
function fullLoad(s: TradeState, ctx: Ctx, d: Deal, m: Market): Load | null {
  if (d.terms) return d.terms;
  const { capacity } = ctx.config.caravan;
  const open = openFor(s, m, d);
  return open && loadFor(open.value, open.percent, capacity, capacity);
}

/**
 * What leaves now with `gathered` units of payment: a full load, or, after
 * waiting long enough, what there is. Null: it waits on. The price is today's.
 */
export function readyLoad(s: TradeState, ctx: Ctx, d: Deal, gathered: number, waited: boolean): Load | null {
  if (d.terms) return gathered >= d.terms.give ? d.terms : null;
  const m = marketOf(s, d.with);
  const full = m && fullLoad(s, ctx, d, m);
  if (!full) return null;
  const open = openFor(s, m, d)!;
  const { capacity } = ctx.config.caravan;
  const now = loadFor(open.value, open.percent, Math.min(capacity, open.free), Math.min(capacity, gathered));
  return now && (now.get >= full.get || waited) ? now : null;
}

// --- Loads, from the order to the caravan's return ------------------------------

const orderOf = (s: TradeState, d: Deal): number => s.oTo.indexOf(orderTo(d));

/** A deal's open load is off: its payment goes back to the network. */
export type DropOrder = (o: number) => void;

function endDeal(s: TradeState, d: Deal, drop: DropOrder): void {
  const o = orderOf(s, d);
  if (o >= 0) drop(o);
  s.abroad!.deals = s.abroad!.deals.filter((x) => x !== d);
}

function endAgreement(s: TradeState, ctx: Ctx, d: Deal, why: AbroadNews['why'], drop: DropOrder): void {
  endDeal(s, d, drop);
  tell(s, ctx, { kind: 'ended', with: d.with, sell: d.sell, pay: d.pay, got: 0, gave: 0, why });
  if (why !== 'broken') return;
  const { ticksPerDay, daysPerYear } = ctx.service('time');
  const { sour } = s.abroad!;
  s.abroad!.sour = [
    ...sour.filter((x) => x.with !== d.with),
    { with: d.with, until: ctx.tick + daysPerYear * ticksPerDay },
  ];
}

/** Units of a good a network has above its Keep and what it has promised. */
export type Above = (network: number, good: string) => number;

/** Order the payment for the next load of each deal: one at a time, and only from stock above Keep. */
export function planAbroad(s: TradeState, ctx: Ctx, above: Above, drop: DropOrder): void {
  for (const d of [...(s.abroad?.deals ?? [])]) {
    const m = marketOf(s, d.with);
    if (!m) {
      const there = partnerOf(s, d.with)?.door();
      if (d.terms) endAgreement(s, ctx, d, there ? 'closed' : 'gone', drop);
      else if (!there) endDeal(s, d, drop);
      // The order stands until the player stops it: it goes on once they trade again.
      else if (orderOf(s, d) >= 0) drop(orderOf(s, d));
      continue;
    }
    const n = networkOf(s, ctx, d.house);
    if (n < 0) continue;
    let o = orderOf(s, d);
    const load = fullLoad(s, ctx, d, m);
    if (!load) {
      if (o >= 0) drop(o);
      continue;
    }
    if (o < 0 && (toGo(s, d) < 1 || ctx.tick < d.again)) continue;
    const more = Math.min(load.give - (o < 0 ? 0 : s.oAmount[o]!), above(n, d.pay));
    if (more <= 0) continue;
    if (o < 0) {
      if (!wayTo(s, ctx, d)) {
        noWay(ctx, d);
        continue;
      }
      d.again = 0;
      o = s.oFrom.length;
      s.oFrom.push(d.house);
      s.oTo.push(orderTo(d));
      s.oGood.push(goodId(s, d.pay));
      s.oAmount.push(0);
      s.oGathered.push(0);
      s.oCancelled.push(0);
      s.oReady?.push(-1);
    }
    s.oAmount[o]! += more;
    net(ctx).request(s.hSite[d.house]!, d.pay, more);
  }
}

/** Nobody looks for a way again before tomorrow: a search that finds none is slow. */
export function noWay(ctx: Ctx, d: Deal): void {
  d.again = ctx.tick + ctx.service('time').ticksPerDay;
}

/** The way from a deal's trade house to the partner's door. */
export function wayTo(s: TradeState, ctx: Ctx, d: Deal): Int32Array | null {
  const door = partnerOf(s, d.with)?.door();
  return door ? route(s, ctx, houseTile(s, d.house), door.row * s.width + door.col) : null;
}

export function setOut(s: TradeState, d: Deal, caravan: number, load: Load): void {
  s.abroad!.trips.push({
    caravan,
    deal: d.id,
    with: d.with,
    sell: d.sell,
    pay: d.pay,
    get: load.get,
    give: load.give,
    promised: d.terms !== undefined,
    got: 0,
    took: 0,
  });
}

/** A caravan is at the partner's door: they give what they still can and take that much of the payment. */
export function handOver(s: TradeState, ctx: Ctx, t: Trip, drop: DropOrder): void {
  const p = partnerOf(s, t.with);
  const open = p !== undefined && p.door() !== null && !p.closed();
  if (open) {
    t.got = p.trade(t);
    t.took = Math.ceil((t.give * t.got) / t.get);
  }
  if (t.took > 0) {
    const fromSite = s.hSite[s.cHouse[t.caravan]!]!;
    ctx.emit('trade/arrived', { fromSite, toSite: -1, good: t.pay, amount: t.took });
  }
  const bought = t.got > 0;
  s.cGood[t.caravan] = goodId(s, bought ? t.sell : t.pay);
  s.cAmount[t.caravan] = bought ? t.got : t.give;
  const d = s.abroad!.deals.find((x) => x.id === t.deal);
  if (!d || !open) return;
  if (d.terms) {
    if (t.got < t.get) endAgreement(s, ctx, d, 'lacked', drop);
    else d.terms.done++;
  } else if (bought && d.left > 0 && --d.left === 0) endDeal(s, d, drop);
}

/** A caravan is home again. What it carries is unloaded like any other's; the rest of its payment here. */
export function cameHome(s: TradeState, ctx: Ctx, t: Trip): void {
  const house = s.cHouse[t.caravan]!;
  s.abroad!.trips = s.abroad!.trips.filter((x) => x !== t);
  if (t.got > 0) {
    unload(s, ctx, house, goodId(s, t.pay), t.give - t.took);
    ctx.emit('trade/arrived', { fromSite: -1, toSite: s.hSite[house]!, good: t.sell, amount: t.got });
  }
  tell(s, ctx, { kind: 'home', with: t.with, sell: t.sell, pay: t.pay, got: t.got, gave: t.took });
}

/** A trade house is gone, with its caravans: its deals are over, and an agreement is broken. */
export function dropHouse(s: TradeState, ctx: Ctx, house: number, drop: DropOrder): void {
  if (!s.abroad) return;
  s.abroad.trips = s.abroad.trips.filter((t) => s.cHouse[t.caravan] !== house);
  for (const d of s.abroad.deals.filter((x) => x.house === house))
    if (d.terms) endAgreement(s, ctx, d, 'broken', drop);
    else endDeal(s, d, drop);
}

/** A season begins: was the last one kept? */
export function newSeason(s: TradeState, ctx: Ctx, drop: DropOrder): void {
  for (const d of [...(s.abroad?.deals ?? [])]) {
    const t = d.terms;
    if (!t) continue;
    if (t.first) {
      t.first = 0;
      continue;
    }
    const short = t.done < t.loads;
    t.done = 0;
    if (!short) continue;
    if (++t.missed >= ctx.config.abroad.misses) endAgreement(s, ctx, d, 'broken', drop);
    else tell(s, ctx, { kind: 'missed', with: d.with, sell: d.sell, pay: d.pay, got: 0, gave: 0 });
  }
}

// --- The player's orders ----------------------------------------------------------

/** The goods and partner of an order, if they are for sale and wanted now. */
function dealFrom(s: TradeState, sell: unknown, pay: unknown) {
  if (typeof sell !== 'string' || typeof pay !== 'string') return null;
  for (const p of partners.get(s) ?? []) {
    const m = marketOf(s, p.id);
    if (m?.sells.some((x) => x.good === sell) && m.wants.some((x) => x.good === pay))
      return { partner: p.id, market: m };
  }
  return null;
}

/** So many loads from now on, -1 = until stopped, 0 = no more. */
export function barter(
  s: TradeState,
  ctx: Ctx,
  house: number,
  sell: unknown,
  pay: unknown,
  loads: number,
  drop: DropOrder,
): void {
  const left = Math.max(-1, Math.min(ctx.config.abroad.mostLoads, loads));
  const had = s.abroad?.deals.find((d) => !d.terms && d.house === house && d.sell === sell && d.pay === pay);
  if (had) {
    // Those on their way are part of the number.
    had.left = left;
    if (left === 0) endDeal(s, had, drop);
    else if (toGo(s, had) < 1 && orderOf(s, had) >= 0) drop(orderOf(s, had));
    return;
  }
  const found = left === 0 ? null : dealFrom(s, sell, pay);
  if (!found) return;
  const a = abroadOf(s);
  a.deals.push({
    id: a.nextId++,
    with: found.partner,
    house,
    sell: sell as string,
    pay: pay as string,
    left,
    again: 0,
  });
}

const isSour = (s: TradeState, ctx: Ctx, partner: string) =>
  s.abroad?.sour.some((x) => x.with === partner && ctx.tick < x.until) ?? false;

/** One load by agreement, and the most of them a season they would promise now. */
function offeredTerms(s: TradeState, ctx: Ctx, partner: string, m: Market, sell: string, pay: string) {
  const open = openFor(s, m, { with: partner, sell, pay });
  if (!open || s.abroad?.deals.some((d) => d.terms && d.with === partner && d.sell === sell && d.pay === pay))
    return null;
  const { capacity } = ctx.config.caravan;
  // Never under what the goods are worth: nobody gives more than they get.
  const percent = Math.max(100, open.percent - ctx.config.abroad.betterBy);
  const load = loadFor(open.value, percent, capacity, capacity);
  const most = load ? Math.min(ctx.config.abroad.mostLoads, Math.floor(open.free / load.get)) : 0;
  return load && most > 0 ? { ...load, most } : null;
}

export function agree(
  s: TradeState,
  ctx: Ctx,
  house: number,
  sell: unknown,
  pay: unknown,
  loads: number,
): void {
  const found = dealFrom(s, sell, pay);
  if (!found || loads < 1 || isSour(s, ctx, found.partner)) return;
  const [good, price] = [sell as string, pay as string];
  const offer = offeredTerms(s, ctx, found.partner, found.market, good, price);
  if (!offer || loads > offer.most) return;
  const a = abroadOf(s);
  const terms: Terms = { loads, get: offer.get, give: offer.give, done: 0, missed: 0, first: 1 };
  a.deals.push({
    id: a.nextId++,
    with: found.partner,
    house,
    sell: good,
    pay: price,
    left: 0,
    terms,
    again: 0,
  });
}

/** The player goes back on their word. */
export function breakOff(s: TradeState, ctx: Ctx, id: unknown, drop: DropOrder): void {
  const d = s.abroad?.deals.find((x) => x.terms && x.id === id);
  if (d) endAgreement(s, ctx, d, 'broken', drop);
}

// --- Views ----------------------------------------------------------------------------

/** Why the next load of a deal has not left. Undefined: there is none to leave, or no way. */
function waitOf(s: TradeState, ctx: Ctx, d: Deal, m: Market, above: Above): LoadWait | undefined {
  if (toGo(s, d) < 1 || d.again > 0) return undefined;
  const load = fullLoad(s, ctx, d, m);
  if (!load) {
    const sold = m.sells.some((x) => x.good === d.sell && x.amount > spoken(s, d.with, d.sell, 'sell'));
    return { why: sold ? 'unwanted' : 'unsold' };
  }
  const o = orderOf(s, d);
  const since = o < 0 ? -1 : (s.oReady?.[o] ?? -1);
  const waited = since >= 0 && ctx.tick - since >= ctx.config.caravan.waitTicks;
  if (o >= 0 && s.oGathered[o]! > 0 && readyLoad(s, ctx, d, s.oGathered[o]!, waited))
    return { why: 'carrier' };
  const n = networkOf(s, ctx, d.house);
  const spare = n < 0 ? 0 : Math.max(0, above(n, d.pay));
  const short = load.give - (o < 0 ? 0 : s.oAmount[o]!) - spare;
  return short > 0 ? { why: 'keep', short } : { why: 'carrier' };
}

export function partnerSnapshots(s: TradeState, ctx: Ctx, above: Above): PartnerSnapshot[] {
  const out: PartnerSnapshot[] = [];
  for (const { id } of partners.get(s) ?? []) {
    const p = partnerOf(s, id)!;
    if (!p.door()) continue;
    const closed = p.closed();
    const m: Market = closed ? { sells: [], wants: [] } : p.market();
    const { capacity } = ctx.config.caravan;
    const sour = isSour(s, ctx, id);
    const open = (list: Market['sells'], way: 'sell' | 'pay') =>
      list.filter((x) => x.amount > spoken(s, id, x.good, way)).map((x) => x.good);
    const rates: PartnerSnapshot['rates'] = [];
    const terms: PartnerSnapshot['terms'] = [];
    for (const { good: sell } of m.sells)
      for (const { good: pay } of m.wants) {
        const now = openFor(s, m, { with: id, sell, pay });
        const load = now && loadFor(now.value, now.percent, capacity, capacity);
        if (load) rates.push({ sell, pay, ...load });
        const offer = sour ? null : offeredTerms(s, ctx, id, m, sell, pay);
        if (offer) terms.push({ sell, pay, ...offer });
      }
    const mine = (s.abroad?.deals ?? []).filter((d) => d.with === id);
    const common = (d: Deal) => {
      const wait = closed ? undefined : waitOf(s, ctx, d, m, above);
      return {
        id: d.id,
        house: d.house,
        sell: d.sell,
        pay: d.pay,
        onTheWay: underway(s, d),
        noWay: d.again > 0,
        ...(wait ? { wait } : {}),
      };
    };
    out.push({
      id,
      sells: open(m.sells, 'sell'),
      wants: open(m.wants, 'pay'),
      rates,
      terms,
      ...(closed ? { closed } : {}),
      sour,
      mostLoads: ctx.config.abroad.mostLoads,
      orders: mine.filter((d) => !d.terms).map((d) => ({ ...common(d), left: d.left })),
      agreements: mine.flatMap((d) => {
        if (!d.terms) return [];
        const { loads, get, give, done, missed } = d.terms;
        return [{ ...common(d), loads, get, give, done, missed }];
      }),
    });
  }
  return out;
}

export function hashAbroad(s: TradeState, h: Hasher): void {
  // Only games that ever dealt with somebody: the others hash as before anybody could.
  const a = s.abroad;
  if (!a) return;
  h.string('abroad').u32(a.nextId).u32(a.seq);
  h.u32(a.deals.length);
  for (const d of a.deals) {
    h.string(d.with).string(d.sell).string(d.pay);
    for (const v of [d.id, d.house, d.left, d.again]) h.i32(v);
    const t = d.terms;
    h.u32(t ? 1 : 0);
    if (t) for (const v of [t.loads, t.get, t.give, t.done, t.missed, t.first]) h.i32(v);
  }
  h.u32(a.trips.length);
  for (const t of a.trips) {
    h.string(t.with).string(t.sell).string(t.pay);
    for (const v of [t.caravan, t.deal, t.get, t.give, t.promised ? 1 : 0, t.got, t.took]) h.i32(v);
  }
  h.u32(a.sour.length);
  for (const x of a.sour) h.string(x.with).i32(x.until);
}
