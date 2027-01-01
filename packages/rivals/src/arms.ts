import type { Goods, Party } from '@game/combat';
import type { Hasher } from '@game/sim';
import { hashWalk } from './demands';
import {
  add,
  soldiersOf,
  soldiersWanted,
  stands,
  stock,
  TOWER,
  wellFed,
  type Building,
  type Ctx,
  type Rules,
  type Town,
} from './town';
import { tileOf, type Walk } from './walk';

/** Their soldiers in one building. */
export interface Garrison extends Party {
  /** The building's tile (row * map width + col). */
  tile: number;
}

export const enum ArmyState {
  /** On the way to a place, or standing beside it to take it. */
  Out = 0,
  /** The place fell: they move in as soon as the ground is free. */
  In = 1,
  /** On the way home, with what they carry off. */
  Back = 2,
  /** Beaten, on the way home: nobody fights them any more. */
  Fleeing = 3,
  /** On the way to a tower of theirs that is under attack. */
  Relief = 4,
}

/** Their soldiers under way. */
export interface Army extends Party, Walk {
  id: number;
  state: ArmyState;
  /** The place they are after: its tile and what it is. A 'depot' they rob, anything else they take. */
  goal: number;
  place: string;
  /** Ticks they have held the ground beside it. */
  held: number;
  /** How many set out, and the player's soldiers who fell to them. */
  sent: number;
  killed: number;
  /** What they took along to eat, when they left, the tick it runs out, and the tick they have to turn back. */
  food: Goods[];
  left: number;
  until: number;
  turn: number;
  /** What they carry off, the weapons of the fallen included. */
  loot: Goods[];
}

/** The player's soldiers are after a tower of theirs, or their home. */
export interface Siege {
  /** The building's tile. */
  tile: number;
  /** Ticks the player's soldiers have held the ground beside it. */
  held: number;
  /** Who fell so far: theirs, and the player's. */
  dead: number;
  killed: number;
  /** 1 once help set out, from their home to a tower or from their towers to their home. */
  relief: 0 | 1;
  /** The people of the town who stand up for their home while the player's soldiers are there: nobody once those are beaten. Absent till then. */
  folk?: Party;
}

export interface War {
  /** 1 if the player attacked first. */
  byPlayer: 0 | 1;
  since: number;
  /** The last day anyone fought. */
  last: number;
  /** Places the player took from them in it (their tiles). */
  lost: number[];
}

/** Their soldiers, and what those are out for. */
export interface Arms {
  garrisons: Garrison[];
  armies: Army[];
  sieges: Siege[];
  nextId: number;
  /** The day the latest soldier was ready. */
  trained: number;
  war?: War;
  /** They attack nobody before this day. Absent once it has passed. */
  quiet?: number;
  /** The last day the player's soldiers killed anyone at a building of theirs. Absent until then. */
  slain?: number;
}

export const armsOf = (t: Town): Arms =>
  (t.arms ??= { garrisons: [], armies: [], sieges: [], nextId: 0, trained: 0 });

export const buildingAt = (t: Town, width: number, tile: number): Building | undefined =>
  t.buildings.find((b) => tileOf(width, b) === tile);

/** Those of a town that is no more who live by robbing now: its soldiers, and some of the others. */
export function outlawsOf(r: Rules, t: Town): number {
  const { outlawPer, leastOutlaws, mostOutlaws } = r.config.war;
  const men = soldiersOf(t);
  const n = men + Math.floor(Math.max(0, t.people - men) / outlawPer);
  return Math.min(mostOutlaws, t.people, Math.max(leastOutlaws, n));
}

/** Put soldiers in a building of theirs. */
export function moveIn(a: Arms, tile: number, hits: readonly number[]): void {
  if (hits.length === 0) return;
  const g = a.garrisons.find((x) => x.tile === tile);
  if (!g) a.garrisons.push({ tile, hits: [...hits] });
  else {
    g.hits.push(...hits);
    if (g.fight) g.fight.start += hits.length;
  }
}

/** Dawn: one more soldier while they want more and have the arms, or one fewer: the weapon goes back on the pile. */
function recruit(r: Rules, t: Town, day: number): void {
  const { weapon, trainDays } = r.config.soldiers;
  const have = soldiersOf(t);
  const most = soldiersWanted(r, t);
  if (have > most) {
    // Nobody is let go in the middle of a fight.
    const g = t.arms!.garrisons.findLast((x) => x.hits.length > 0 && !x.fight);
    if (!g) return;
    g.hits.pop();
    add(r, t, weapon, 1);
    return;
  }
  if (have === most || stock(r, t, weapon) === 0 || !wellFed(r, t, r.config.soldiers.foodAhead / 2)) return;
  const a = armsOf(t);
  if (day < a.trained + trainDays) return;
  add(r, t, weapon, -1);
  a.trained = day;
  moveIn(a, -1, [0]);
}

/**
 * Dawn, while nobody is at their towers: who stands where. Some stay at home,
 * a place they took from somebody gets its holders, every other tower one, and
 * the rest is at home. In peace the towers come first.
 */
function station(r: Rules, t: Town, width: number): void {
  const a = t.arms!;
  const all = a.garrisons.flatMap((g) => g.hits).sort((x, y) => x - y);
  if (a.sieges.length > 0) {
    // New ones stay at home till it is over.
    const fresh = a.garrisons.find((g) => g.tile === -1);
    a.garrisons = a.garrisons.filter((g) => g !== fresh);
    if (fresh) moveIn(a, tileOf(width, t.buildings[0]!), fresh.hits);
    return;
  }
  a.garrisons = [];
  const towers = t.buildings.filter((b) => b.type === TOWER && stands(b) && b.lost === undefined);
  const angry = all.length > towers.length;
  const post = (b: Building, n: number) => moveIn(a, tileOf(width, b), all.splice(0, n));
  const home = t.buildings[0]!;
  if (angry) post(home, r.config.soldiers.atHome);
  for (const b of towers) if (b.won) post(b, r.config.soldiers.holders);
  for (const b of towers) if (!b.won) post(b, 1);
  post(home, all.length);
}

/** Dawn, after they ate: people may have left, and soldiers are made and sent to their places. */
export function muster(r: Rules, t: Town, width: number, day: number): void {
  if (!t.arms && (stock(r, t, r.config.soldiers.weapon) === 0 || soldiersWanted(r, t) === 0)) return;
  const a = armsOf(t);
  if (a.quiet !== undefined && a.quiet <= day) delete a.quiet;
  recruit(r, t, day);
  station(r, t, width);
}

/** Wounds heal in a building, on a full stomach, one in every `healTicks`. */
export function heal(r: Rules, t: Town, ctx: Ctx): void {
  if (!t.arms || t.hungry > 0 || ctx.tick % r.config.soldiers.healTicks !== 0) return;
  for (const g of t.arms.garrisons) if (!g.fight) g.hits = g.hits.map((h) => Math.max(0, h - 1));
}

/** Soldiers in a building, for the player to see. */
export const inside = (t: Town, width: number, b: Building): Garrison | undefined =>
  t.arms?.garrisons.find((g) => g.tile === tileOf(width, b));

/** Whether a tower may be torn down for want of guards: one with soldiers in it needs none. */
export const unheld = (t: Town, width: number, b: Building): boolean =>
  b.type === TOWER && !inside(t, width, b);

export function hashArms(a: Arms, h: Hasher): void {
  const goods = (list: readonly Goods[]) => {
    h.u32(list.length);
    for (const g of list) h.string(g.good).i32(g.amount);
  };
  const party = (p: Party) => {
    h.u32(p.hits.length);
    for (const n of p.hits) h.i32(n);
    const f = p.fight;
    h.u32(f ? 1 : 0);
    if (!f) return;
    h.i32(f.left).i32(f.start).i32(f.fallen);
    goods(f.worn ?? []);
  };
  h.string('arms')
    .i32(a.nextId)
    .i32(a.trained)
    .i32(a.quiet ?? -1);
  // Towns nobody attacked hash as they did before this was kept.
  if (a.slain !== undefined) h.string('slain').i32(a.slain);
  h.u32(a.garrisons.length);
  for (const g of a.garrisons) {
    h.i32(g.tile);
    party(g);
  }
  h.u32(a.armies.length);
  for (const x of a.armies) {
    for (const n of [x.id, x.state, x.goal, x.held, x.sent, x.killed, x.left, x.until, x.turn]) h.i32(n);
    h.string(x.place);
    hashWalk(h, x);
    party(x);
    goods(x.food);
    goods(x.loot);
  }
  h.u32(a.sieges.length);
  for (const x of a.sieges) {
    for (const n of [x.tile, x.held, x.dead, x.killed, x.relief]) h.i32(n);
    // Sieges of towers hash as they did before homes could fall.
    if (!x.folk) continue;
    h.string('folk');
    party(x.folk);
  }
  h.u32(a.war ? 1 : 0);
  if (!a.war) return;
  h.i32(a.war.byPlayer).i32(a.war.since).i32(a.war.last).u32(a.war.lost.length);
  for (const n of a.war.lost) h.i32(n);
}
