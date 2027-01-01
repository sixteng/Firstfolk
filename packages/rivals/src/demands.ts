import type { Hasher } from '@game/sim';
import type { Offset } from '@game/world';
import { unmet, wanting } from './council';
import type { Goal } from './config';
import { add, held, lately, NEIGHBOUR, targetOf, type Ctx, type Rules, type Town } from './town';
import { advance, doorOf, follow, placeOf, tileOf, wayTo, type Walk } from './walk';

/**
 * What they ask of the player. Once a season they look at what they miss and
 * have no way to get, and if the player has it, a messenger walks to the
 * headquarters. The player pays or refuses within a season.
 */
export interface Demand {
  /** 'goods': so much of a good. 'stop': no work on `resource` across their border. */
  kind: 'goods' | 'stop';
  good: string;
  /** 0 for 'stop'. */
  amount: number;
  /** The map resource the player takes from their land, '' for 'goods'. */
  resource: string;
  /** The day by whose dawn they want their answer. 0 while the messenger is still on the way. */
  until: number;
}

/** How they stand with the player. */
export interface Dealings {
  /** The first day they may ask for something again. */
  next: number;
  /** Demands answered, paid or not, since the start or since they lost a war: each makes the next one bigger. */
  asked: number;
  /** What they had far too little of when they last looked, by a goal's first good. */
  short: string[];
  /** The good they asked for last. */
  last?: string;
  open?: Demand;
  /** The latest demand that was refused, for as long as they hold it against the player. */
  refused?: Demand;
  /** What the player stopped for them, until the day in `until`. */
  promise?: Demand;
  /** They don't trade with the player before this day. Absent while they do. */
  closed?: number;
  /** On the way to the headquarters, waiting there, or on the way back (`home`). */
  messenger?: Walk & { home: 0 | 1 };
}

/** What became of a demand, for the module to tell the player. */
export type DemandNews = (
  kind: 'demand' | 'met' | 'refused' | 'trading',
  about?: Demand,
  /** refused: they had stopped trading already, or where the player broke a promise. */
  how?: { again?: true; broken?: Offset },
) => void;

export const today = (ctx: Ctx): number => Math.floor(ctx.tick / ctx.service('time').ticksPerDay);
const season = (ctx: Ctx): number => ctx.service('time').daysPerSeason;
const year = (ctx: Ctx): number => ctx.service('time').daysPerYear;

export const dealingsOf = (t: Town): Dealings => (t.dealings ??= { next: 0, asked: 0, short: [] });

/** Whether they trade with the player at all. */
export const isClosed = (t: Town, ctx: Ctx): boolean => (t.dealings?.closed ?? 0) > today(ctx);

/** Units of a good the player has in store, over all networks. */
export const ownedBy = (ctx: Ctx, good: string): number =>
  ctx
    .service('storerooms')
    .storerooms()
    .reduce((n, r) => n + (r.held.find((h) => h.good === good)?.amount ?? 0), 0);

/** The network of the headquarters, which is the first store there is. -1 before it stands. */
function homeNetwork(ctx: Ctx): number {
  const [hq] = ctx.service('storerooms').storerooms();
  return hq ? ctx.service('network').networkOf(hq.site) : -1;
}

/** Units of a good in the stores the player pays from. */
export function payable(ctx: Ctx, good: string): number {
  const network = homeNetwork(ctx);
  if (network < 0) return 0;
  let n = 0;
  for (const r of ctx.service('storerooms').storerooms())
    if (ctx.service('network').networkOf(r.site) === network)
      n += r.held.find((h) => h.good === good)?.amount ?? 0;
  return n;
}

/** A workplace of the player's that works this resource on their land now. One that is switched off does not. */
export function worksOver(ctx: Ctx, resource: string): Offset | undefined {
  const land = ctx.service('land');
  const theirs = (col: number, row: number) => land.ownerAt(col, row) === NEIGHBOUR;
  return ctx
    .service('workplaces')
    .standing()
    .find((w) =>
      (w.works ?? []).some(
        (x) =>
          x.resource === resource &&
          (ctx.service('resources').reaches?.(resource, x.col, x.row, theirs) ?? false),
      ),
    );
}

/** The good itself and everything it is made from, nearest first, each with the resource it is dug or grown from. */
export function chainOf(r: Rules, goods: readonly string[]): { good: string; resources: string[] }[] {
  const out: { good: string; resources: string[] }[] = [];
  const queue = [...goods];
  while (queue.length > 0) {
    const good = queue.shift()!;
    if (out.some((x) => x.good === good)) continue;
    const recipes = (r.makers.get(good) ?? []).flatMap((m) =>
      m.recipes.filter((x) => x.outputs.some((o) => o.good === good)),
    );
    out.push({ good, resources: [...new Set(recipes.map((x) => x.resource).filter((x) => x !== ''))] });
    for (const recipe of recipes) for (const slot of recipe.inputs) for (const a of slot) queue.push(a.good);
  }
  return out;
}

/** What they would ask for next: more every time, but never more than a share of what the player has. */
function amountFor(r: Rules, d: Dealings, owned: number): number {
  const { demandLeast, demandGrowth, demandMost, demandShare } = r.config;
  let n = demandLeast;
  const most = Math.max(demandMost, Math.floor((owned * demandShare) / 100));
  for (let k = 0; k < d.asked && n < most; k++) n = Math.ceil((n * demandGrowth) / 100);
  // Somebody who keeps little in store is asked for what there is.
  return Math.min(n, most, owned);
}

/** How much of what they aim for they have of a good, in percent. */
function shareOf(r: Rules, t: Town, good: string): number {
  const goal = r.goalOf.get(good);
  const target = goal ? targetOf(r, t, goal) : 0;
  return target > 0 ? Math.floor((held(r, t, goal!) * 100) / target) : 100;
}

/**
 * What they ask for now, or null: they have what they need, a way to get it, or
 * the player has none of it. First what they have less than half enough of, or
 * need to make that. If the player has nothing of the kind, whatever they are
 * shortest of, but not the same good twice in a row. Not so if the player sells
 * them enough of something they lack: whoever helps is left in peace.
 */
function choose(r: Rules, t: Town, ctx: Ctx, long: readonly string[]): Demand | null {
  const d = dealingsOf(t);
  const trade = lately(r, t, ctx);
  const base = { amount: 0, resource: '', until: 0 };
  const boughtFor = (goal: Goal) => trade.reduce((n, x) => n + (goal.goods.includes(x.good) ? x.got : 0), 0);
  // As much sold as they would have asked for before the sale. A few units are no shield.
  const covered = (good: string, bought: number) =>
    bought >= Math.max(r.config.demandLeast, amountFor(r, d, ownedBy(ctx, good) + bought));
  const missed = unmet(r, t, ctx, long);
  let helped = false;
  for (const { goal, missing } of missed) {
    // Whoever sells them as much as they would ask for has nothing to give.
    const bought = boughtFor(goal);
    const chain = chainOf(r, goal.goods);
    for (const resource of chain.find((x) => x.good === missing)?.resources ?? [])
      if (bought < amountFor(r, d, Infinity) && worksOver(ctx, resource))
        return { ...base, kind: 'stop', good: missing, resource };
    // What they want itself first, then what they lack to make it.
    for (const good of [...goal.goods, missing, ...chain.map((x) => x.good)]) {
      if (r.goalOf.get(good)?.between && good !== missing) continue;
      if (covered(good, bought)) {
        helped ||= goal.goods.includes(good);
        continue;
      }
      const owned = ownedBy(ctx, good);
      if (owned < r.config.demandLeast || shareOf(r, t, good) >= 50) continue;
      return { ...base, kind: 'goods', good, amount: amountFor(r, d, owned) };
    }
  }
  if (missed.length === 0 || helped) return null;
  // The player has none of that: then whatever else they could do with more of.
  let best = 100;
  let next: Demand | null = null;
  for (const goal of r.config.goals) {
    if (goal.between) continue;
    const share = shareOf(r, t, goal.goods[0]!);
    if (share >= best) continue;
    for (const good of goal.goods) {
      const owned = ownedBy(ctx, good);
      if (good === d.last || owned < r.config.demandLeast) continue;
      if (covered(good, boughtFor(goal))) continue;
      best = share;
      next = { ...base, kind: 'goods', good, amount: amountFor(r, d, owned) };
      break;
    }
  }
  return next;
}

/** A messenger sets out with a demand. False if there is no way to the headquarters. */
function send(t: Town, ctx: Ctx, width: number, demand: Demand): boolean {
  const [hq] = ctx.service('storerooms').storerooms();
  if (!hq) return false;
  const tile = tileOf(width, doorOf(ctx, t.buildings[0]!));
  const path = wayTo(ctx, width, tile, doorOf(ctx, hq));
  if (!path) return false;
  const d = dealingsOf(t);
  d.open = demand;
  d.last = demand.good;
  d.messenger = { tile, path, step: 0, progress: 0, home: 0 };
  return true;
}

export function sendBack(t: Town, ctx: Ctx, width: number): void {
  const m = t.dealings?.messenger;
  if (!m) return;
  const home = doorOf(ctx, t.buildings[0]!);
  m.home = 1;
  follow(m, wayTo(ctx, width, m.tile, home) ?? Int32Array.of(tileOf(width, home)));
}

/** They got what they asked for: they ask for nothing for a while, and are done being angry. */
function meet(t: Town, ctx: Ctx, demand: Demand, tell: DemandNews): void {
  const d = dealingsOf(t);
  const peace = today(ctx) + ctx.config.peaceSeasons * season(ctx);
  d.asked++;
  d.next = peace;
  delete d.open;
  delete d.refused;
  if (demand.kind === 'stop') d.promise = { ...demand, until: peace };
  tell('met', demand);
  reopen(t, ctx, tell);
}

/** They trade with the player again. */
export function reopen(t: Town, ctx: Ctx, tell: DemandNews): void {
  const d = t.dealings;
  if (d?.closed === undefined) return;
  delete d.closed;
  tell('trading');
}

/** The player won't: that ends all trade today, and they hold it against them for a year. */
function refuse(t: Town, ctx: Ctx, demand: Demand, tell: DemandNews, broken?: Offset): void {
  const d = dealingsOf(t);
  const until = today(ctx) + year(ctx);
  const again = isClosed(t, ctx);
  d.asked++;
  d.refused = { ...demand, until };
  d.closed = until;
  d.next = today(ctx) + season(ctx);
  delete d.open;
  delete d.promise;
  tell('refused', demand, { ...(again ? { again } : {}), ...(broken ? { broken } : {}) });
}

/** The player's answer. Goods go at once from the stores of the headquarters' network, the whole amount or nothing. */
export function answer(
  r: Rules,
  t: Town,
  ctx: Ctx,
  width: number,
  pay: boolean,
  tell: DemandNews,
): Demand | null {
  const d = t.dealings;
  // Where a refusal isn't final, it can still be made good while they hold it against the player.
  const late = !d?.open && !r.config.refusalIsFinal ? d?.refused : undefined;
  const demand = d?.open?.until ? d.open : late;
  if (!demand) return null;
  if (!pay) {
    if (late) return null;
    refuse(t, ctx, demand, tell);
    sendBack(t, ctx, width);
    return null;
  }
  if (demand.kind !== 'goods' || payable(ctx, demand.good) < demand.amount) return null;
  const got = ctx.service('network').take?.(homeNetwork(ctx), demand.good, demand.amount) ?? 0;
  add(r, t, demand.good, got);
  const site = ctx.service('storerooms').storerooms()[0]!.site;
  ctx.emit('trade/arrived', { fromSite: site, toSite: -1, good: demand.good, amount: got });
  meet(t, ctx, demand, tell);
  sendBack(t, ctx, width);
  return demand;
}

/** Dawn: a demand runs out, a grudge is forgotten, and on the first day of a season they look at what they miss. */
export function demandsAtDawn(r: Rules, t: Town, ctx: Ctx, width: number, tell: DemandNews): void {
  const day = today(ctx);
  const d = dealingsOf(t);
  // A war settles what was refused, however long it takes.
  if (t.arms?.war) return;
  if (d.refused && d.refused.until <= day) delete d.refused;
  if (d.promise && d.promise.until <= day) delete d.promise;
  if (d.closed !== undefined && d.closed <= day) reopen(t, ctx, tell);
  if (d.open?.until && d.open.until <= day) {
    const { open } = d;
    if (open.kind === 'stop' && !worksOver(ctx, open.resource)) meet(t, ctx, open, tell);
    else refuse(t, ctx, open, tell);
    sendBack(t, ctx, width);
  }
  if (ctx.service('time').date().day !== 0) return;
  const now = wanting(r, t);
  const long = now.filter((g) => d.short.includes(g));
  d.short = now;
  if (d.open || d.messenger || day < d.next || day < t.since + season(ctx)) return;
  const demand = choose(r, t, ctx, long);
  if (demand) send(t, ctx, width, demand);
}

/** Ticks between two looks at whether the player keeps a promise. */
const WATCH = 30;

/** A tick: the messenger walks, and what was stopped has to stay stopped. */
export function tickDemands(t: Town, ctx: Ctx, width: number, tell: DemandNews): void {
  const d = t.dealings;
  if (!d) return;
  if (d.promise && ctx.tick % WATCH === 0) {
    const at = worksOver(ctx, d.promise.resource);
    if (at) refuse(t, ctx, d.promise, tell, at);
  }
  const m = d.messenger;
  if (!m || !advance(ctx, width, m)) return;
  if (m.home) delete d.messenger;
  else if (d.open && !d.open.until) {
    d.open.until = today(ctx) + season(ctx);
    tell('demand', d.open);
  }
}

/** What the player sees of it: what is asked and until when, not how they take it. */
export interface DemandSnapshot {
  kind: Demand['kind'];
  good: string;
  amount: number;
  /** 'stop': the kinds of workplace meant. */
  buildings: string[];
  daysLeft: number;
  /** Units there are to pay with, in the network of the headquarters. */
  have: number;
}

export function demandSnapshot(r: Rules, t: Town, ctx: Ctx): DemandSnapshot | undefined {
  const d = t.dealings;
  const demand = d?.open?.until ? d.open : r.config.refusalIsFinal || d?.open ? undefined : d?.refused;
  if (!demand) return undefined;
  const { kind, good, amount, resource } = demand;
  const buildings = [...r.crafts.values()]
    .filter((c) => resource !== '' && c.recipes.some((x) => x.resource === resource))
    .map((c) => c.building);
  return {
    kind,
    good,
    amount,
    buildings,
    daysLeft: demand.until - today(ctx),
    have: kind === 'goods' ? payable(ctx, good) : 0,
  };
}

export const messengerAt = (t: Town, width: number): Offset | undefined =>
  t.dealings?.messenger && placeOf(width, t.dealings.messenger.tile);

export function hashWalk(h: Hasher, w: Walk): void {
  h.i32(w.tile).i32(w.step).i32(w.progress).bytes(w.path);
}

export function hashDealings(d: Dealings, h: Hasher): void {
  h.string('dealings')
    .i32(d.next)
    .i32(d.asked)
    .i32(d.closed ?? -1)
    .u32(d.short.length);
  for (const good of d.short) h.string(good);
  if (d.last !== undefined) h.string(d.last);
  for (const x of [d.open, d.refused, d.promise]) {
    h.u32(x ? 1 : 0);
    if (x) h.string(x.kind).string(x.good).string(x.resource).i32(x.amount).i32(x.until);
  }
  h.u32(d.messenger ? 1 : 0);
  if (d.messenger) {
    h.i32(d.messenger.home);
    hashWalk(h, d.messenger);
  }
}
