import {
  fightOn,
  lastBlow,
  pile,
  type EnemyGroup,
  type FightHost,
  type FightRules,
  type Goods,
  type Party,
} from '@game/combat';
import type { Offset } from '@game/world';
import { armsOf, ArmyState, buildingAt, moveIn, type Army, type Siege, type War } from './arms';
import { apart, depositsNear } from './council';
import { chainOf, dealingsOf, reopen, sendBack, today, type Demand, type DemandNews } from './demands';
import {
  add,
  food,
  HOME,
  NEIGHBOUR,
  soldiersOf,
  stock,
  TOWER,
  wantOf,
  type Building,
  type Ctx,
  type Rules,
  type Town,
} from './town';
import { advance, doorOf, follow, placeOf, there, ticksOf, tileOf, wayTo } from './walk';

/** The land layer's value for the player's land. */
const PLAYER = 1;
/** Trade stays shut for as long as a war lasts. */
const NEVER = 1_000_000_000;
/** Ticks an army waits for the ground of a fallen place to be free. */
const PATIENCE = 40;
/** The player's soldiers who fight one defender of a home at once. */
const ABREAST = 3;

/** What a war does to the rest of the module. */
export interface WarHost {
  width: number;
  /** lost, robbed, held, left-off: an army of theirs. won, stood: a building of theirs the player went for. */
  tell(kind: WarNewsKind, at: Offset, more: WarNews): void;
  dealt: DemandNews;
  /** A finished tower of theirs on a free tile. Null if none fits there. */
  putUp(at: Offset): Building | null;
  takeDown(b: Building): void;
  /** Their home fell to these soldiers of the player's: the town is no more. */
  fall(ids: readonly number[], news: WarNews): void;
}

export type WarNewsKind = 'lost' | 'robbed' | 'held' | 'left-off' | 'won' | 'stood';

export interface WarNews {
  /** What stands or stood there: 'guard-tower', 'watchtower', 'trading-post' or 'depot', or 'hq' for their home. */
  place: string;
  /** Who fell: the neighbours' soldiers and the player's. */
  dead: number;
  killed: number;
  /** lost, robbed: what they carried off. held, won: what the player's soldiers got. */
  goods?: Goods[];
}

/** A place of the player's that can change hands. */
interface Place extends Offset {
  type: string;
  radius: number;
}

/** The player's towers and trading posts beyond the headquarters' land. */
function placesOf(ctx: Ctx): Place[] {
  const land = ctx.service('land');
  const stores = ctx.service('storerooms').storerooms();
  const same = (a: Offset) => (b: Offset) => a.col === b.col && a.row === b.row;
  const hq = stores[0];
  const claims = land.claims();
  const home = hq && claims.find(same(hq));
  const towers = land.towers();
  return claims
    .filter((c) => c !== home && (!home || apart(c, home) > home.radius))
    .map((c) => ({
      ...c,
      type: towers.some(same(c)) ? 'guard-tower' : stores.some(same(c)) ? 'trading-post' : 'watchtower',
    }));
}

/** Units of what they asked for that a place would give them: on its shelves, or in its ground. */
function gives(r: Rules, ctx: Ctx, place: Place, demand: Demand): number {
  const resources =
    demand.kind === 'stop' ? [demand.resource] : chainOf(r, [demand.good]).flatMap((x) => x.resources);
  const kinds = r.config.seeks.filter((x) => resources.includes(x.resource)).map((x) => x.deposit);
  const land = ctx.service('land');
  let n = 0;
  if (kinds.length > 0)
    for (const d of depositsNear(ctx, place, place.radius))
      if (kinds.includes(d.kind) && land.ownerAt(d.col, d.row) === PLAYER) n += d.amount;
  if (demand.kind === 'stop' && kinds.length === 0)
    n += ctx.service('resources').tiles?.(demand.resource, place.col, place.row) ?? 0;
  if (place.type === 'trading-post')
    n += shelf(ctx, place)?.held.find((h) => h.good === demand.good)?.amount ?? 0;
  return n;
}

const shelf = (ctx: Ctx, at: Offset) =>
  ctx
    .service('storerooms')
    .storerooms()
    .find((x) => x.col === at.col && x.row === at.row);

interface Aim {
  at: Offset;
  place: string;
  path: Int32Array;
  ticks: number;
  /** Days of food for the way there and back. */
  days: number;
}

/** Where they go with `n` soldiers, or null: there is nothing to win, too many to beat, or it is too far. */
function aim(r: Rules, t: Town, ctx: Ctx, width: number, war: War | undefined, n: number): Aim | null {
  const { war: rules } = r.config;
  const home = t.buildings[0]!;
  const from = tileOf(width, doorOf(ctx, home));
  const { ticksPerDay } = ctx.service('time');
  const demand = t.dealings?.refused;
  const guards = (at: Offset) => ctx.service('soldiers').guards(at.col, at.row);
  let options: { at: Offset; place: string; worth: number }[];
  if (war?.byPlayer) {
    // They want back what was theirs, else whatever is nearest.
    options = placesOf(ctx).map((at) => ({
      at,
      place: at.type,
      worth: (war.lost.includes(tileOf(width, at)) ? 100_000 : 10_000) - apart(at, home),
    }));
  } else {
    if (!demand) return null;
    options = placesOf(ctx)
      .map((at) => ({ at, place: at.type, worth: gives(r, ctx, at, demand) }))
      .filter((x) => x.worth >= rules.worthLeast);
    // No place gives it: they fetch it from a store.
    if (options.length === 0)
      options = ctx
        .service('storerooms')
        .storerooms()
        .map((at) => ({
          at,
          place: 'depot',
          worth: at.held.find((h) => h.good === demand.good)?.amount ?? 0,
        }))
        .filter((x) => x.worth > 0);
  }
  const ranked = options
    .map((x) => ({ ...x, guards: guards(x.at) }))
    .filter((x) => n > x.guards)
    .sort(
      (a, b) =>
        b.worth * (1 + a.guards) - a.worth * (1 + b.guards) || a.at.row - b.at.row || a.at.col - b.at.col,
    );
  for (const { at, place } of ranked.slice(0, 3)) {
    const path = wayTo(ctx, width, from, doorOf(ctx, at));
    if (!path) continue;
    const ticks = ticksOf(ctx, width, from, path);
    const days = Math.max(
      rules.foodDays,
      Math.ceil((2 * ticks + rules.holdTicks + ticksPerDay / 2) / ticksPerDay),
    );
    if (days <= rules.mostDays) return { at, place, path, ticks, days };
  }
  return null;
}

/** Healthy soldiers out of their buildings, those at home first. */
function callUp(t: Town, width: number, n: number): number[] {
  const a = t.arms!;
  const home = tileOf(width, t.buildings[0]!);
  const order = [
    ...a.garrisons.filter((g) => g.tile === home),
    ...a.garrisons.filter((g) => g.tile !== home).reverse(),
  ];
  const out: number[] = [];
  for (const g of order)
    while (out.length < n && !g.fight && g.hits.includes(0)) {
      g.hits.splice(g.hits.indexOf(0), 1);
      out.push(0);
    }
  a.garrisons = a.garrisons.filter((g) => g.hits.length > 0);
  return out;
}

/** Food out of their pile for people who set out, most of what there is most of. */
function provisions(r: Rules, t: Town, units: number): Goods[] {
  const out: Goods[] = [];
  for (let k = 0; k < units; k++) {
    const dish = [...r.config.food].sort((a, b) => stock(r, t, b) - stock(r, t, a))[0];
    if (!dish || stock(r, t, dish) === 0) break;
    add(r, t, dish, -1);
    pile(out, dish, 1);
  }
  return out;
}

function setOut(
  r: Rules,
  t: Town,
  ctx: Ctx,
  width: number,
  hits: number[],
  state: ArmyState,
  goal: number,
  place: string,
  path: Int32Array,
  ticks: number,
  days: number,
): Army {
  const a = armsOf(t);
  const until = ctx.tick + days * ctx.service('time').ticksPerDay;
  const army: Army = {
    id: a.nextId++,
    state,
    goal,
    place,
    held: 0,
    hits,
    sent: hits.length,
    killed: 0,
    food: provisions(r, t, rations(r, hits.length, days)),
    left: ctx.tick,
    until,
    turn: until - ticks,
    loot: [],
    tile: tileOf(width, doorOf(ctx, t.buildings[0]!)),
    path,
    step: 0,
    progress: 0,
  };
  a.armies.push(army);
  return army;
}

/** Units of food so many soldiers eat in so many days outside. */
const rations = (r: Rules, n: number, days: number): number =>
  Math.ceil((n * days * r.config.war.eatPercent) / 100);

/** Dawn: a war runs its course, and they look whether they can win one. */
export function warAtDawn(r: Rules, t: Town, ctx: Ctx, host: WarHost): void {
  const a = t.arms;
  if (!a) return;
  const { war: rules, soldiers } = r.config;
  const day = today(ctx);
  const { war } = a;
  if (war?.byPlayer && day - war.last >= rules.overDays) {
    endWar(t, ctx, host, war.lost.length > 0 ? 'lost' : 'over');
    return;
  }
  if (a.armies.some((x) => x.state === ArmyState.Out || x.state === ArmyState.In) || a.sieges.length > 0)
    return;
  const date = ctx.service('time').date();
  const due =
    war?.byPlayer ||
    (t.dealings?.refused &&
      !t.dealings.open &&
      a.quiet === undefined &&
      date.year + 1 >= rules.fromYear &&
      date.day === 0);
  if (!due || t.hungry > 0) return;
  const healthy = a.garrisons.reduce((n, g) => n + g.hits.filter((h) => h === 0).length, 0);
  const all = a.garrisons.reduce((n, g) => n + g.hits.length, 0);
  const n = Math.min(healthy, all - soldiers.atHome);
  if (n < 2) return;
  const to = aim(r, t, ctx, host.width, war, n);
  // Nobody starves the town for a war.
  if (!to || (food(r, t) - rations(r, n, to.days)) * r.config.mealDays < t.people * 4) return;
  a.war ??= { byPlayer: 0, since: day, last: day, lost: [] };
  setOut(
    r,
    t,
    ctx,
    host.width,
    callUp(t, host.width, n),
    ArmyState.Out,
    tileOf(host.width, to.at),
    to.place,
    to.path,
    to.ticks,
    to.days,
  );
}

/**
 * It is over. Trade opens again: at once, or after a season where they got what
 * they came for (`won`). Whoever brought it on by a refusal has a while without
 * another, whoever attacked them has not.
 */
function endWar(t: Town, ctx: Ctx, host: WarHost, how: 'lost' | 'won' | 'over'): void {
  const a = t.arms!;
  const d = dealingsOf(t);
  if (a.war && !a.war.byPlayer) a.quiet = today(ctx) + ctx.config.war.quietDays;
  delete a.war;
  if (how === 'lost') d.asked = 0;
  delete d.refused;
  const season = today(ctx) + ctx.service('time').daysPerSeason;
  d.next = Math.max(d.next, season);
  if (how === 'won') d.closed = season;
  else reopen(t, ctx, host.dealt);
  // The player's soldiers are still at one of their towers: then the next war has begun.
  if (a.sieges.length > 0) declare(t, ctx, host);
}

/** The player attacked: trade and any truce end at once. */
function declare(t: Town, ctx: Ctx, host: WarHost): void {
  const a = armsOf(t);
  const d = dealingsOf(t);
  const day = today(ctx);
  a.war = { byPlayer: 1, since: day, last: day, lost: a.war?.lost ?? [] };
  delete a.quiet;
  delete d.promise;
  d.closed = NEVER;
  if (!d.open) return;
  delete d.open;
  sendBack(t, ctx, host.width);
}

/** The player sends soldiers against a tower of theirs or their home. False if it can't be attacked or nobody gets there. */
export function attack(t: Town, ctx: Ctx, host: WarHost, ids: readonly number[], at: Offset): boolean {
  const b = t.buildings.find((x) => x.col === at.col && x.row === at.row);
  if (!b || (b.type !== TOWER && b.type !== HOME) || b.toBuild > 0) return false;
  const door = doorOf(ctx, b);
  if (ctx.service('soldiers').order(ids, door.col, door.row) === 0) return false;
  const a = armsOf(t);
  const tile = tileOf(host.width, b);
  if (!a.sieges.some((x) => x.tile === tile)) a.sieges.push({ tile, held: 0, dead: 0, killed: 0, relief: 0 });
  // A war they began goes on as it is.
  if (!a.war) declare(t, ctx, host);
  return true;
}

// --- Every tick -----------------------------------------------------------------

function strengthOf(r: Rules, t: Town, ctx: Ctx, at: Offset, army?: Army): number {
  const { strengthHome, strengthAway, strengthHungry } = r.config.soldiers;
  if (army ? ctx.tick >= army.until : t.hungry > 0) return strengthHungry;
  return ctx.service('land').ownerAt(at.col, at.row) === NEIGHBOUR ? strengthHome : strengthAway;
}

const hostOf = (t: Town, ctx: Ctx, fell: (dead: number) => void): FightHost => ({
  roll: (n) => ctx.rng.nextInt(n),
  hit: (id) => ctx.service('soldiers').hit(id),
  fell(dead) {
    t.people -= dead;
    fell(dead);
  },
});

const fightRules = (r: Rules, strength: number) => ({ ...r.config.soldiers, strength });

/** A round against the player's soldiers beside a tile. */
function fight(
  r: Rules,
  t: Town,
  ctx: Ctx,
  party: Party,
  at: Offset,
  army: Army | undefined,
  fell: (dead: number) => void,
  rules: Partial<FightRules> = {},
  foes = ctx.service('soldiers').fighters(at.col, at.row, true),
): 'none' | 'on' | 'beaten' {
  if (foes.length === 0) return 'none';
  if (t.arms!.war) t.arms!.war.last = today(ctx);
  const all = { ...fightRules(r, strengthOf(r, t, ctx, at, army)), ...rules };
  return fightOn(party, foes, all, hostOf(t, ctx, fell));
}

/** What the player's fallen had goes to whoever won. */
function spoils(r: Rules, to: Goods[], party: Party): void {
  const f = party.fight;
  if (!f) return;
  pile(to, r.config.soldiers.weapon, f.fallen);
  for (const { good, amount } of f.worn ?? []) pile(to, good, amount);
}

/** Send an army home. */
function turnHome(t: Town, ctx: Ctx, width: number, x: Army, state = ArmyState.Back): void {
  const home = doorOf(ctx, t.buildings[0]!);
  x.state = state;
  follow(x, wayTo(ctx, width, x.tile, home) ?? Int32Array.of(tileOf(width, home)));
}

/** They are where they stay: what they carry and did not eat goes on the pile. */
function unload(r: Rules, t: Town, ctx: Ctx, x: Army): void {
  for (const { good, amount } of x.loot) add(r, t, good, amount);
  const { ticksPerDay } = ctx.service('time');
  let eaten = Math.ceil(((ctx.tick - x.left) * x.sent * r.config.war.eatPercent) / (100 * ticksPerDay));
  for (const { good, amount } of x.food) {
    const gone = Math.min(eaten, amount);
    eaten -= gone;
    add(r, t, good, amount - gone);
  }
  t.arms!.armies = t.arms!.armies.filter((y) => y !== x);
}

/** Whether what they came for still stands. A watchtower without soldiers holds no land any more, but falls all the same. */
const stillThere = (ctx: Ctx, x: Army, at: Offset): boolean =>
  x.place === 'depot' || x.place === 'trading-post'
    ? shelf(ctx, at) !== undefined
    : ctx.service('world').doorOf(at.col, at.row) !== null;

/** Their hands filled from a store: what they came for, then what they miss most. */
function plunder(r: Rules, t: Town, ctx: Ctx, x: Army, at: Offset, all: boolean): void {
  const store = shelf(ctx, at);
  if (!store) return;
  const asked = t.dealings?.refused?.good;
  const heaps = store.held
    .filter((h) => r.index.has(h.good))
    .map((h) => ({ ...h, want: h.good === asked ? Infinity : wantOf(r, t, h.good) }))
    .filter((h) => all || h.want > 0)
    .sort((a, b) => b.want - a.want || b.amount - a.amount || (a.good < b.good ? -1 : 1));
  let room = x.hits.length * r.config.soldiers.carry - x.loot.reduce((n, g) => n + g.amount, 0);
  for (const { good, amount } of heaps) {
    if (room <= 0) break;
    for (const b of ctx.service('storerooms').rob(store.site, good, Math.min(room, amount))) {
      pile(x.loot, good, b.amount);
      room -= b.amount;
    }
  }
}

/** An army that came for something lost: what it carried is the player's soldiers', or lies where it fell. */
function beaten(r: Rules, t: Town, ctx: Ctx, host: WarHost, x: Army, at: Offset): void {
  const heap = x.loot;
  spoils(r, heap, x);
  const soldiers = ctx.service('soldiers');
  const taken = soldiers.take(
    soldiers.fighters(at.col, at.row, true).map((f) => f.id),
    heap,
  );
  const left = heap
    .map((g) => ({ ...g, amount: g.amount - (taken.find((k) => k.good === g.good)?.amount ?? 0) }))
    .filter((g) => g.amount > 0);
  if (left.length > 0) ctx.service('storerooms').leave(at.col, at.row, left, r.config.war.dropDays);
  x.loot = [];
  delete x.fight;
  const wasOut = x.state === ArmyState.Out || x.state === ArmyState.Back;
  if (wasOut) {
    host.tell('held', at, {
      place: x.state === ArmyState.Out ? x.place : '',
      dead: x.sent - x.hits.length,
      killed: x.killed,
      ...(taken.length > 0 ? { goods: taken } : {}),
    });
  }
  const over = x.state === ArmyState.Out && !t.arms!.war?.byPlayer;
  if (x.hits.length === 0) t.arms!.armies = t.arms!.armies.filter((y) => y !== x);
  else turnHome(t, ctx, host.width, x, ArmyState.Fleeing);
  if (over) endWar(t, ctx, host, 'lost');
}

/** They got what they came for. */
function got(t: Town, ctx: Ctx, host: WarHost): void {
  if (t.arms!.war) endWar(t, ctx, host, 'won');
}

/** Nothing came of it, and nobody was beaten: they may come again. */
function giveUp(t: Town, ctx: Ctx, host: WarHost, x: Army): void {
  const a = t.arms!;
  if (x.killed > 0 || x.hits.length < x.sent)
    host.tell('left-off', placeOf(host.width, x.goal), {
      place: x.place,
      dead: x.sent - x.hits.length,
      killed: x.killed,
    });
  if (a.war && !a.war.byPlayer) delete a.war;
  turnHome(t, ctx, host.width, x);
}

/** An army beside the place it came for. */
function atGoal(r: Rules, t: Town, ctx: Ctx, host: WarHost, x: Army): void {
  const { holdTicks, robTicks } = r.config.war;
  const at = placeOf(host.width, x.goal);
  const { place } = x;
  if (!stillThere(ctx, x, at)) {
    giveUp(t, ctx, host, x);
    return;
  }
  if (++x.held < (place === 'depot' ? robTicks : holdTicks)) return;
  const news = { dead: x.sent - x.hits.length, killed: x.killed };
  plunder(r, t, ctx, x, at, place !== 'depot');
  const goods = x.loot.length > 0 ? { goods: x.loot.map((g) => ({ ...g })) } : {};
  if (place === 'depot') {
    host.tell('robbed', at, { place, ...news, ...goods });
    turnHome(t, ctx, host.width, x);
    got(t, ctx, host);
    return;
  }
  host.tell('lost', at, { place, ...news, ...goods });
  ctx.emit('land/taken', at);
  x.state = ArmyState.In;
  x.held = 0;
}

/** The place has fallen and is being cleared: they move in, and the rest go home. */
function takeOver(r: Rules, t: Town, ctx: Ctx, host: WarHost, x: Army): void {
  const at = placeOf(host.width, x.goal);
  const b = host.putUp(at);
  if (!b && ++x.held < PATIENCE) return;
  if (b) {
    b.won = 1;
    moveIn(t.arms!, x.goal, x.hits.splice(0, r.config.soldiers.holders));
  }
  if (x.hits.length === 0) unload(r, t, ctx, x);
  else turnHome(t, ctx, host.width, x);
  got(t, ctx, host);
}

function tickArmy(r: Rules, t: Town, ctx: Ctx, host: WarHost, x: Army): void {
  const { width } = host;
  const at = placeOf(width, x.tile);
  if (x.state === ArmyState.In) {
    takeOver(r, t, ctx, host, x);
    return;
  }
  // Nobody fights his way in alone: those who come home to help stand with the others.
  if (x.state === ArmyState.Relief && x.goal === tileOf(width, t.buildings[0]!)) {
    const attacked = t.arms!.sieges.some((y) => y.tile === x.goal);
    if (attacked && apart(at, doorOf(ctx, t.buildings[0]!)) <= 1) {
      moveIn(t.arms!, x.goal, x.hits);
      unload(r, t, ctx, x);
      return;
    }
  }
  if (x.state !== ArmyState.Fleeing) {
    const fallen = x.fight?.fallen ?? 0;
    // Those who come to help a tower count for the fight there.
    const siege = x.state === ArmyState.Relief && t.arms!.sieges.find((y) => y.tile === x.goal);
    const how = fight(r, t, ctx, x, at, x, (dead) => siege && slay(t, ctx, siege, dead));
    if (how !== 'none') (siege || x).killed += (x.fight?.fallen ?? 0) - fallen;
    if (how === 'beaten') beaten(r, t, ctx, host, x, at);
    if (how !== 'none') return;
    spoils(r, x.loot, x);
    delete x.fight;
  }
  if (x.state === ArmyState.Out && ctx.tick >= x.turn) {
    giveUp(t, ctx, host, x);
    return;
  }
  if (x.state === ArmyState.Relief && !t.arms!.sieges.some((s) => s.tile === x.goal))
    turnHome(t, ctx, width, x);
  if (!there(x) && !advance(ctx, width, x)) return;
  switch (x.state) {
    case ArmyState.Out:
      atGoal(r, t, ctx, host, x);
      return;
    case ArmyState.Relief:
      moveIn(t.arms!, x.goal, x.hits);
      unload(r, t, ctx, x);
      return;
    default:
      moveIn(t.arms!, tileOf(width, t.buildings[0]!), x.hits);
      unload(r, t, ctx, x);
  }
}

/** Help for a building that is attacked: from their home for a tower, from every tower for their home. */
function relieve(r: Rules, t: Town, ctx: Ctx, width: number, x: Siege, door: Offset): void {
  if (x.relief) return;
  x.relief = 1;
  const a = t.arms!;
  const home = tileOf(width, t.buildings[0]!);
  const send = (from: number, n: number, call: () => number[]) => {
    if (n < 1) return;
    const path = wayTo(ctx, width, from, door);
    if (!path) return;
    const ticks = ticksOf(ctx, width, from, path);
    const days = r.config.war.foodDays;
    const out = setOut(r, t, ctx, width, call(), ArmyState.Relief, x.tile, TOWER, path, ticks, days);
    out.tile = from;
  };
  if (x.tile !== home) {
    const hits = a.garrisons.find((y) => y.tile === home)?.hits ?? [];
    const n = Math.min(hits.length - r.config.soldiers.atHome, hits.filter((h) => h === 0).length);
    send(tileOf(width, doorOf(ctx, t.buildings[0]!)), n, () => callUp(t, width, n));
    return;
  }
  for (const g of a.garrisons.filter((y) => y.tile !== home && !y.fight)) {
    const b = buildingAt(t, width, g.tile);
    if (!b) continue;
    const fit = g.hits.filter((h) => h === 0);
    send(tileOf(width, doorOf(ctx, b)), fit.length, () => {
      g.hits = g.hits.filter((h) => h !== 0);
      return fit;
    });
  }
  a.garrisons = a.garrisons.filter((g) => g.hits.length > 0);
}

/** The people who stand up for their home, with what they have at hand. */
function rally(r: Rules, t: Town): Party {
  const n = Math.floor(Math.max(0, t.people - soldiersOf(t)) / r.config.war.folkPer);
  return { hits: new Array<number>(n).fill(0) };
}

const folkStrength = (r: Rules, t: Town): number =>
  t.hungry > 0
    ? Math.min(r.config.war.folkStrength, r.config.soldiers.strengthHungry)
    : r.config.war.folkStrength;

/** Whoever holds a building of theirs that is attacked: its soldiers, and the people of the town for their home. */
const holdersOf = (t: Town, x: Siege): Party[] => [
  ...t.arms!.garrisons.filter((g) => g.tile === x.tile && g.hits.length > 0),
  ...(x.folk?.hits.length ? [x.folk] : []),
];

/** Some of theirs fell to the player's soldiers at a building of theirs. */
function slay(t: Town, ctx: Ctx, x: Siege, dead: number): void {
  x.dead += dead;
  if (dead > 0) t.arms!.slain = today(ctx);
}

/** A round for some who hold a building of theirs. */
function defend(
  r: Rules,
  t: Town,
  ctx: Ctx,
  host: WarHost,
  x: Siege,
  party: Party,
  door: Offset,
  foes: { id: number; strength: number }[],
): void {
  const a = t.arms!;
  const { width } = host;
  const fallen = party.fight?.fallen ?? 0;
  // Soldiers have nowhere to run from their home.
  const rules =
    party === x.folk
      ? { strength: folkStrength(r, t) }
      : x.tile === tileOf(width, t.buildings[0]!)
        ? { fleePercent: 100 }
        : {};
  const how = fight(r, t, ctx, party, door, undefined, (dead) => slay(t, ctx, x, dead), rules, foes);
  x.killed += (party.fight?.fallen ?? 0) - fallen;
  if (how !== 'beaten') return;
  // The weapons of the player's fallen are the winners'.
  const heap: Goods[] = [];
  spoils(r, heap, party);
  if (heap.length > 0) ctx.service('storerooms').leave(door.col, door.row, heap, r.config.war.dropDays);
  if (party === x.folk) {
    x.folk = { hits: [] };
    return;
  }
  a.garrisons = a.garrisons.filter((y) => y !== party);
  if (party.hits.length === 0) return;
  const { hits } = party;
  const out = setOut(r, t, ctx, width, hits, ArmyState.Fleeing, x.tile, TOWER, new Int32Array(0), 0, 0);
  out.tile = tileOf(width, door);
  turnHome(t, ctx, width, out, ArmyState.Fleeing);
}

/** The player's soldiers at (or on their way to) a tower of theirs or their home. True once their home fell. */
function tickSiege(r: Rules, t: Town, ctx: Ctx, host: WarHost, x: Siege): boolean {
  const a = t.arms!;
  const { width } = host;
  const drop = () => (a.sieges = a.sieges.filter((y) => y !== x));
  const b = buildingAt(t, width, x.tile);
  if (!b) {
    drop();
    return false;
  }
  const isHome = b.type === HOME;
  const soldiers = ctx.service('soldiers');
  const door = doorOf(ctx, b);
  const g = a.garrisons.find((y) => y.tile === x.tile);
  const foes = soldiers.fighters(door.col, door.row, true);
  if (foes.length === 0) {
    x.held = 0;
    const heap: Goods[] = [];
    for (const p of [g, x.folk]) if (p) spoils(r, heap, p);
    for (const { good, amount } of heap) add(r, t, good, amount);
    delete g?.fight;
    // The people go back to work.
    delete x.folk;
    if (soldiers.sentTo(door.col, door.row) > 0) return false;
    drop();
    if (x.dead + x.killed > 0) host.tell('stood', b, { place: b.type, dead: x.dead, killed: x.killed });
    return false;
  }
  relieve(r, t, ctx, width, x, door);
  if (isHome) x.folk ??= rally(r, t);
  const holders = holdersOf(t, x);
  if (holders.length > 0) {
    if (isHome) x.held = 0;
    const all = holders.reduce((n, p) => n + p.hits.length, 0);
    let from = 0;
    let before = 0;
    for (const party of holders) {
      // Soldiers and people fight side by side: as many of the player's soldiers go for each as they make up of all.
      before += party.hits.length;
      const to = Math.max(from + 1, Math.round((foes.length * before) / all));
      // Only so many get at one of them at once: a guard who comes home alone doesn't face, and wound, all of them.
      const mine = isHome
        ? foes.slice(from, Math.min(to, from + ABREAST * party.hits.length))
        : foes.slice(from, to);
      from = to;
      if (mine.length > 0) defend(r, t, ctx, host, x, party, door, mine);
    }
    return false;
  }
  // Somebody who came to help is beside them.
  if (a.armies.some((y) => y.fight && apart(placeOf(width, y.tile), door) <= 1)) {
    if (isHome) x.held = 0;
    return false;
  }
  const { holdTicks, homeTicks } = r.config.war;
  if (++x.held < (isHome ? homeTicks : holdTicks)) return false;
  const ids = foes.map((f) => f.id);
  const news = { place: b.type, dead: x.dead, killed: x.killed };
  drop();
  if (isHome) {
    host.fall(ids, news);
    return true;
  }
  const at = { col: b.col, row: b.row };
  host.takeDown(b);
  soldiers.seize(ids, at.col, at.row);
  if (a.war) {
    a.war.lost.push(x.tile);
    a.war.last = today(ctx);
  }
  host.tell('won', at, news);
  return false;
}

/** Tell the player's soldiers where theirs are. Those who run are let go. */
function show(t: Town, ctx: Ctx, width: number): void {
  const a = t.arms!;
  const groups: EnemyGroup[] = [];
  for (const x of a.armies) {
    if (x.state === ArmyState.Fleeing) continue;
    const raiding = x.state !== ArmyState.Relief;
    groups.push({
      tile: x.tile,
      raiding,
      ...(x.fight || there(x) ? {} : { way: { path: x.path, step: x.step, speed: ctx.config.walkSpeed } }),
      ...(x.state === ArmyState.Out && there(x) && x.place !== 'depot' ? { besieges: x.goal } : {}),
    });
  }
  for (const x of a.sieges) {
    const b = buildingAt(t, width, x.tile);
    if (b && holdersOf(t, x).length > 0) groups.push({ tile: tileOf(width, doorOf(ctx, b)), raiding: false });
  }
  ctx.service('soldiers').othersAt(groups);
}

export function tickWar(r: Rules, t: Town, ctx: Ctx, host: WarHost): void {
  const a = t.arms;
  if (!a) return;
  for (const x of [...a.armies]) tickArmy(r, t, ctx, host, x);
  for (const x of [...a.sieges]) if (tickSiege(r, t, ctx, host, x)) return;
  show(t, ctx, host.width);
}

/** A soldier of the player's walks away from some of theirs: one of those lands a last blow. */
export function parting(
  r: Rules,
  t: Town,
  ctx: Ctx,
  width: number,
  left: { id: number; strength: number } & Offset,
): void {
  const a = t.arms;
  if (!a) return;
  const beside = (at: Offset) => apart(at, left) <= 1;
  const army = a.armies.find((x) => x.state !== ArmyState.Fleeing && beside(placeOf(width, x.tile)));
  const siege = a.sieges.find((x) => {
    const b = buildingAt(t, width, x.tile);
    return b && beside(doorOf(ctx, b)) && holdersOf(t, x).length > 0;
  });
  const party = army ?? (siege && holdersOf(t, siege)[0]);
  if (!party) return;
  const strength = party === siege?.folk ? folkStrength(r, t) : strengthOf(r, t, ctx, left, army);
  if (
    !lastBlow(
      party,
      left,
      fightRules(r, strength),
      hostOf(t, ctx, () => {}),
    )
  )
    return;
  if (army) army.killed++;
  else siege!.killed++;
}

/** They are gone, and their soldiers with them. */
export function disperse(ctx: Ctx): void {
  ctx.service('soldiers').othersAt([]);
}
