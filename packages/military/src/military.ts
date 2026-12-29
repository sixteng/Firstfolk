// Type-only: these services are declared by their provider or first consumer.
import type { EnemyGroup, SoldiersService } from '@game/combat';
import type { PathfindingService } from '@game/pathfinding';
import type { NetworkService, WorkforceService } from '@game/production';
import type { MilestoneService } from '@game/roads';
import {
  defineModule,
  intArg,
  isInt,
  isObj,
  maxArgs,
  placeArgs,
  rotationOf,
  wordArg,
  type Hasher,
  type ModuleContext,
} from '@game/sim';
import type { LandService } from '@game/territory';
import { hexDistance, neighbor, offsetToAxial } from '@game/world';

/** Building types, for build rules and `production.siteCosts`. */
export type PostType = 'barracks' | 'watchtower';

/** Who of a building's soldiers goes out by themselves when raiders come near, as the player set it. */
export const STANCES = ['all', 'healthy', 'none'] as const;
export type Stance = (typeof STANCES)[number];

/** Every number is data (mods/base/mod.json `military`). */
export interface MilitaryConfig {
  /** Once this milestone is reached, the milestone "military" is: weaponsmith, barracks and watchtower open with it. */
  after: string;
  /** The good a settler needs to become a soldier. */
  weapon: string;
  /** The good a soldier wears, one each, if their barracks or watchtower gets hold of one. '' = none in this game. */
  armour: string;
  /** Wounds more it takes until a soldier in armour dies. */
  armourWounds: number;
  /** Training, in ticks. A barracks trains one recruit at a time. */
  trainTicks: number;
  /** Soldiers a barracks has beds for. */
  barracksBeds: number;
  /** A watchtower with this many soldiers claims the land within `towerRadius` tiles. */
  towerRadius: number;
  towerHold: number;
  /** Soldiers a new watchtower asks for, and the most it takes. */
  towerWanted: number;
  towerMax: number;
  /** Feature switch: soldiers eat where they are stationed, and desert when they get nothing. */
  meals: boolean;
  /** What they eat, first choice first, and the soldier-ticks one unit lasts (keep it at `production.mealTicks`). */
  food: string[];
  mealTicks: number;
  /** Outside a building they are hungry this many times as fast, and each takes up to `pack` units along. */
  fieldHunger: number;
  pack: number;
  /** Units of food a barracks or watchtower keeps per soldier. */
  larder: number;
  /** After this many hungry dawns in a row one soldier deserts, and one more each dawn. */
  desertDays: number;
  /** Out on an order they turn back after this many hungry dawns. */
  turnBackDays: number;
  /** Soldiers in a building, or standing where they were sent, go for raiders within this many tiles by themselves. */
  sight: number;
  /** Strength in percent: on own land, on any other, and hungry anywhere. */
  strengthHome: number;
  strengthAway: number;
  strengthHungry: number;
  /** A soldier dies at this many wounds. One heals in `healTicks` in a building with food. */
  wounds: number;
  healTicks: number;
  /** Units of won goods one soldier carries home. */
  carry: number;
  /** How soldiers walk: a travel profile, and the cost they cover per tick. */
  profile: string;
  speed: number;
  /** A placed building is a construction site first ('construction/start'). */
  construct: boolean;
  /** Buildings look for recruits and soldiers this often, in ticks. */
  planEvery: number;
}

export const MILITARY_DEFAULTS: MilitaryConfig = {
  after: '',
  weapon: 'weapons',
  armour: '',
  armourWounds: 1,
  trainTicks: 1800,
  barracksBeds: 6,
  towerRadius: 15,
  towerHold: 2,
  towerWanted: 2,
  towerMax: 4,
  meals: false,
  food: ['bread', 'fish', 'meat', 'preserved-food'],
  mealTicks: 4800,
  fieldHunger: 4,
  pack: 2,
  larder: 2,
  desertDays: 3,
  turnBackDays: 2,
  sight: 12,
  strengthHome: 100,
  strengthAway: 80,
  strengthHungry: 50,
  wounds: 3,
  healTicks: 1200,
  carry: 8,
  profile: 'porter',
  speed: 10,
  construct: false,
  planEvery: 20,
};

/** A barracks or watchtower. Ids are indices and never reused. */
interface Post {
  type: PostType;
  /** Its site in the network, -1 once it is gone. */
  site: number;
  col: number;
  row: number;
  /** 0 while it is a construction site. */
  built: number;
  /** 1 while it stands on lost land: a barracks trains nobody there. */
  lost: number;
  /** Soldiers the player wants here: a watchtower's garrison, or those a barracks keeps ready. */
  wanted: number;
  /** Who goes out to raiders, as an index into STANCES. Absent for the first: everyone. */
  stance?: number;
  /** Units of food here, those asked for and not yet here, and the good asked for last. */
  food: number;
  foodAsked: number;
  foodOrder: string;
  /** Barracks: weapons here, asked for, and whether someone is in training for how many more ticks. */
  weapons: number;
  weaponAsked: number;
  recruit: number;
  trainLeft: number;
  /** Armour here that nobody has put on yet, and asked for. Absent while none. */
  armour?: number;
  armourAsked?: number;
  /** 1 once a soldier found no way to or from here: tried again next dawn, as looking is slow. */
  noWay: number;
  /** Soldiers who have deserted from here. Only for what the snapshot shows, so not in the hash. Absent while none have. */
  deserted?: number;
  /** Only in saves from when a building's soldiers ate as one (see `upgrade`): soldier-ticks of food, and hungry dawns. */
  fedTicks?: number;
  hungryDays?: number;
}

/** Why a soldier is outside. */
export const enum Duty {
  /** On the way to their post. */
  Post = 0,
  /** Sent to a tile. On the way they fight nobody; once there they stand guard. */
  Order = 1,
  /** Sent after the raiders, wherever those go. */
  Attack = 2,
  /** Out of their building by themselves to fight raiders nearby, then back in. */
  Sortie = 3,
}
const DUTY_NAMES = ['posting', 'ordered', 'attacking', 'defending'] as const;

/** One soldier. */
export interface Soldier {
  id: number;
  /** The post they are stationed at or walking to. */
  post: number;
  /** 1 if they brought clothes, for when they are a settler again. */
  clothed: number;
  /** Ticks until they need their next unit of food (faster outside); 0 = hungry. */
  fed: number;
  /** Dawns in a row they were hungry. */
  hungryDays: number;
  /** Wounds, and ticks spent healing the latest. */
  hits: number;
  heal: number;
  /** 1 once they wear armour, for good. Absent without. */
  armour?: 1;
  /** Goods they won, on the way home with them. Absent when none. */
  haul?: { good: string; amount: number }[];
  /** 1 while they keep inside on orders: until they are whole and no raiders are out, or sent somewhere. */
  rest?: 1;
  /** Outside: absent while they are at their post. */
  walk?: {
    duty: Duty;
    /** Order: the tile they were sent to, and 1 once they got there. */
    goal: number;
    there: number;
    /** The tile they are on (row * map width + col), the way ahead, the steps taken and progress to the next. */
    tile: number;
    path: Int32Array;
    step: number;
    progress: number;
    /** Units of food they carry along. */
    food: number;
  };
}

export interface MilitaryState {
  width: number;
  posts: Post[];
  /** In id order. */
  soldiers: Soldier[];
  nextId: number;
  /** Where raiders are (row * map width + col), and whether they are out to rob or at their camp. Absent when none are about. */
  enemy?: EnemyGroup;
  /** The tile of their camp while someone there would defend it. Absent otherwise. */
  camp?: number;
  /** Everyone else the soldiers fight now (see `SoldiersService.othersAt`). Absent while there is nobody. */
  others?: EnemyGroup[];
}

type Ctx = ModuleContext<MilitaryConfig>;

const net = (ctx: Ctx): NetworkService => ctx.service('network');
const workforce = (ctx: Ctx): WorkforceService => ctx.service('workforce');
const land = (ctx: Ctx): LandService => ctx.service('land');
const pf = (ctx: Ctx): PathfindingService => ctx.service('pathfinding');
const milestones = (ctx: Ctx): MilestoneService => ctx.service('milestones');

const isType = (v: unknown): v is PostType => v === 'barracks' || v === 'watchtower';
const stands = (p: Post): boolean => p.site >= 0 && p.built === 1;
const here = (s: MilitaryState, post: number): Soldier[] =>
  s.soldiers.filter((x) => x.post === post && !x.walk);
/** Those stationed at a post, on their way there included. */
const assigned = (s: MilitaryState, post: number): number => s.soldiers.filter((x) => x.post === post).length;
const stanceOf = (p: Post): Stance => STANCES[p.stance ?? 0]!;
/** Of those in a building, who is kept there when raiders come: by its setting, or resting on orders. */
const staysIn = (x: Soldier, stance: Stance): boolean =>
  !!x.rest || stance === 'none' || (stance === 'healthy' && x.hits > 0);
/** Those soldiers go after by themselves or on orders, the raiders first. The others only fight who comes to them. */
const hunted = (s: MilitaryState): EnemyGroup[] => [
  ...(s.enemy ? [s.enemy] : []),
  ...(s.others ?? []).filter((g) => g.raiding),
];
/** Raiders are out on a raid, or other people on their way to do harm. */
const raided = (s: MilitaryState): boolean => hunted(s).some((g) => g.raiding);
const isHungry = (ctx: Ctx, x: Soldier): boolean => ctx.config.meals && x.fed <= 0;
/** Someone goes hungry at a post. */
const hungry = (s: MilitaryState, ctx: Ctx, post: number): boolean =>
  here(s, post).some((x) => isHungry(ctx, x));
/** Soldiers who hold a post: those in it, and those just out of the door to defend it. */
const holders = (s: MilitaryState, post: number): number =>
  s.soldiers.filter((x) => x.post === post && (!x.walk || x.walk.duty === Duty.Sortie)).length;
const tileOf = (s: MilitaryState, at: { col: number; row: number }): number => at.row * s.width + at.col;
const at = (s: MilitaryState, tile: number): { col: number; row: number } => ({
  col: tile % s.width,
  row: Math.floor(tile / s.width),
});
/** The tile a soldier is on. */
const whereIs = (s: MilitaryState, x: Soldier): number => x.walk?.tile ?? tileOf(s, s.posts[x.post]!);
const apart = (a: { col: number; row: number }, b: { col: number; row: number }): number =>
  hexDistance(offsetToAxial(a.col, a.row), offsetToAxial(b.col, b.row));

/** Beds free at a post, those on their way counted as there. */
function room(s: MilitaryState, ctx: Ctx, post: number): number {
  const p = s.posts[post]!;
  if (!stands(p)) return 0;
  const { barracksBeds, towerMax } = ctx.config;
  return (p.type === 'barracks' ? barracksBeds - p.recruit : towerMax) - assigned(s, post);
}

// --- Walking -----------------------------------------------------------------

function wayTo(s: MilitaryState, ctx: Ctx, from: number, to: number): Int32Array | null {
  const [a, b] = [at(s, from), at(s, to)];
  return pf(ctx).route(pf(ctx).profile(ctx.config.profile), a.col, a.row, b.col, b.row);
}

/** How far beside a tile nobody can stand on an order looks for ground: past the middle of the largest building. */
const BESIDE = 4;

/** Whether a soldier could step onto a tile from beside it. */
function open(ctx: Ctx, to: { col: number; row: number }): boolean {
  const profile = pf(ctx).profile(ctx.config.profile);
  const { layers } = ctx.service('world');
  for (let dir = 0; dir < 6; dir++) {
    const from = neighbor(to.col, to.row, dir);
    if (!layers.inBounds(from.col, from.row)) continue;
    if (pf(ctx).stepCost(profile, from.col, from.row, to.col, to.row) > 0) return true;
  }
  return false;
}

/** The tile an order sends soldiers to: the one asked for, or the nearest open one beside a building there. */
function standAt(s: MilitaryState, ctx: Ctx, to: { col: number; row: number }): number {
  if (open(ctx, to)) return tileOf(s, to);
  const { layers } = ctx.service('world');
  const near: { col: number; row: number }[] = [];
  for (let row = to.row - BESIDE; row <= to.row + BESIDE; row++)
    for (let col = to.col - BESIDE; col <= to.col + BESIDE; col++)
      if (layers.inBounds(col, row) && apart({ col, row }, to) <= BESIDE) near.push({ col, row });
  near.sort((a, b) => apart(a, to) - apart(b, to) || tileOf(s, a) - tileOf(s, b));
  return tileOf(s, near.find((t) => open(ctx, t)) ?? to);
}

/** Put a soldier outside on a way, with food for the road from the post they leave. */
function setOut(
  s: MilitaryState,
  x: Soldier,
  duty: Duty,
  goal: number,
  path: Int32Array,
  pack: number,
): void {
  const post = s.posts[x.post]!;
  let food = x.walk?.food ?? 0;
  if (!x.walk) {
    food = Math.min(pack, post.food);
    post.food -= food;
  }
  x.walk = { duty, goal, there: 0, tile: whereIs(s, x), path, step: 0, progress: 0, food };
}

/** Outside and ready to fight whoever is beside them: not those walking somewhere on orders. */
const ready = (x: Soldier): boolean => {
  const w = x.walk;
  return !!w && w.duty !== Duty.Post && (w.duty !== Duty.Order || w.there === 1);
};

/** Every tile with people the soldiers fight, the raiders' first. */
const enemyTiles = (s: MilitaryState): number[] => [
  ...(s.enemy ? [s.enemy.tile] : []),
  ...(s.camp === undefined ? [] : [s.camp]),
  ...(s.others ?? []).map((g) => g.tile),
];

/** Of those beside them a soldier fights one group: the nearest, and raiders before others as near. */
function faces(s: MilitaryState, x: Soldier, tile: number, other: boolean): boolean {
  if (!s.others) return true;
  const far = (t: number) => apart(at(s, x.walk!.tile), at(s, t));
  const theirs = s.others.map((g) => g.tile);
  const raiders = enemyTiles(s).slice(0, -theirs.length);
  const d = far(tile);
  if (!other) return theirs.every((t) => d <= far(t));
  return raiders.every((t) => d < far(t)) && theirs.every((t) => t === tile || d <= far(t));
}

/** Beside raiders who fight, and ready to fight back. */
const fighting = (s: MilitaryState, x: Soldier): boolean =>
  ready(x) && enemyTiles(s).some((t) => apart(at(s, x.walk!.tile), at(s, t)) <= 1);

/** They walk away from whatever is beside them: raiders there get a last blow in. */
function turnBack(s: MilitaryState, ctx: Ctx, x: Soldier): void {
  if (!fighting(s, x)) return;
  ctx.emit('soldiers/left', { id: x.id, ...at(s, x.walk!.tile), strength: strength(s, ctx, x) });
}

/** Send a soldier to a post, their own or another. False if there is no way. */
function send(s: MilitaryState, ctx: Ctx, x: Soldier, to: number): boolean {
  const goal = tileOf(s, s.posts[to]!);
  const path = wayTo(s, ctx, whereIs(s, x), goal);
  if (!path) return false;
  turnBack(s, ctx, x);
  setOut(s, x, Duty.Post, goal, path, 1);
  x.post = to;
  return true;
}

/** They are at their post: in, with the food they have left. What they won goes on the doorstep for the porters. */
function enter(s: MilitaryState, ctx: Ctx, x: Soldier): void {
  const p = s.posts[x.post]!;
  p.food += x.walk!.food;
  for (const { good, amount } of x.haul ?? []) net(ctx).offer(p.site, good, amount);
  delete x.haul;
  delete x.walk;
}

/** One tick's walking. True at the end of the way. */
function march(s: MilitaryState, ctx: Ctx, x: Soldier): boolean {
  const w = x.walk!;
  const profile = pf(ctx).profile(ctx.config.profile);
  w.progress += ctx.config.speed;
  while (w.step < w.path.length) {
    const next = w.path[w.step]!;
    // A tile that was built on since they set out is a slow scramble.
    const cost =
      pf(ctx).stepCost(
        profile,
        w.tile % s.width,
        Math.floor(w.tile / s.width),
        next % s.width,
        Math.floor(next / s.width),
      ) || 1000;
    if (w.progress < cost) return false;
    w.progress -= cost;
    w.tile = next;
    w.step++;
  }
  w.progress = 0;
  return true;
}

/** Their post is gone: to the nearest one with room, or else a settler again. True if they found a post. */
function rehome(s: MilitaryState, ctx: Ctx, x: Soldier): boolean {
  const old = s.posts[x.post]!;
  const from = x.walk ? at(s, x.walk.tile) : { col: old.col, row: old.row };
  const open = s.posts
    .map((_, i) => i)
    .filter((i) => i !== x.post && room(s, ctx, i) > 0)
    .sort((a, b) => apart(s.posts[a]!, from) - apart(s.posts[b]!, from) || a - b);
  if (open.some((i) => send(s, ctx, x, i))) return true;
  s.soldiers = s.soldiers.filter((y) => y !== x);
  workforce(ctx).dismiss?.(-1, x.clothed);
  return false;
}

// --- Recruits ----------------------------------------------------------------

function train(s: MilitaryState, ctx: Ctx, post: number): void {
  const p = s.posts[post]!;
  if (!p.recruit || --p.trainLeft > 0) return;
  p.recruit = 0;
  const clothed = workforce(ctx).enlist?.(p.site) ?? null;
  if (clothed === null) return;
  p.weapons--;
  s.soldiers.push({ id: s.nextId++, post, clothed, fed: 0, hungryDays: 0, hits: 0, heal: 0 });
  dress(s, post);
}

/** Soldiers in a post put on the armour lying there, in id order. */
function dress(s: MilitaryState, post: number): void {
  const p = s.posts[post]!;
  if (!p.armour) return;
  for (const x of here(s, post)) {
    if (x.armour || !p.armour) continue;
    x.armour = 1;
    p.armour--;
  }
}

/**
 * Armour for a post's soldiers who have none, those outside included. It is
 * only asked for while the network has some, so nobody waits for what no one
 * makes. What lies here with nobody left to wear it goes back to the stores.
 */
function armUp(s: MilitaryState, ctx: Ctx, post: number): void {
  const good = ctx.config.armour;
  if (good === '') return;
  dress(s, post);
  const p = s.posts[post]!;
  const network = net(ctx).networkOf(p.site);
  const bare = s.soldiers.filter((x) => x.post === post && !x.armour).length;
  const lying = p.armour ?? 0;
  const want = network >= 0 && net(ctx).stock(network, good) > 0 ? Math.max(0, bare - lying) : 0;
  let asked = p.armourAsked ?? 0;
  if (asked > want) asked -= net(ctx).withdraw?.(p.site, good, asked - want) ?? 0;
  if (asked < want) {
    net(ctx).request(p.site, good, want - asked);
    asked = want;
  }
  p.armourAsked = asked;
  if (lying > bare && network >= 0 && !p.recruit) {
    net(ctx).offer(p.site, good, lying - bare);
    p.armour = bare;
  }
}

/** Barracks take on recruits for empty places in watchtowers and for the soldiers they keep ready. */
function recruit(s: MilitaryState, ctx: Ctx): void {
  // Places in watchtowers nobody is on the way to, nor in training for.
  let places = 0;
  s.posts.forEach((p, i) => {
    if (!stands(p)) return;
    if (p.type === 'watchtower') {
      if (!hungry(s, ctx, i)) places += Math.max(0, p.wanted - assigned(s, i));
    } else if (p.recruit && assigned(s, i) >= p.wanted) places--;
  });
  s.posts.forEach((p, i) => {
    if (p.type !== 'barracks' || !stands(p) || p.recruit) return;
    const own = assigned(s, i) < p.wanted;
    const able = !p.lost && net(ctx).networkOf(p.site) >= 0 && room(s, ctx, i) > 0;
    const starving = hungry(s, ctx, i);
    if (!able || starving || (!own && places <= 0)) {
      if (p.weaponAsked > 0)
        p.weaponAsked -= net(ctx).withdraw?.(p.site, ctx.config.weapon, p.weaponAsked) ?? 0;
      workforce(ctx).release(p.site, 0);
      return;
    }
    if (!own) places--;
    if (p.weapons === 0) {
      if (p.weaponAsked === 0) {
        net(ctx).request(p.site, ctx.config.weapon, 1);
        p.weaponAsked = 1;
      }
    } else if (workforce(ctx).claim(p.site, 1, true) > 0) {
      p.recruit = 1;
      p.trainLeft = ctx.config.trainTicks;
    }
  });
}

/** Soldiers a post can spare: any in a barracks, those above its garrison in a watchtower. */
function spare(s: MilitaryState, post: number): Soldier[] {
  const p = s.posts[post]!;
  const all = here(s, post);
  return p.type === 'barracks' ? all : all.slice(Math.min(all.length, p.wanted));
}

/** Fill watchtowers from the nearest soldiers to spare, and take those too many back to a barracks. */
function station(s: MilitaryState, ctx: Ctx): void {
  s.posts.forEach((p, i) => {
    if (p.type !== 'watchtower' || !stands(p) || p.noWay) return;
    if (hungry(s, ctx, i)) return;
    while (assigned(s, i) < p.wanted) {
      const from = s.posts
        .map((_, k) => k)
        .filter((k) => k !== i && stands(s.posts[k]!) && spare(s, k).length > 0)
        .sort((a, b) => apart(s.posts[a]!, p) - apart(s.posts[b]!, p) || a - b);
      if (from.length === 0) return;
      if (!from.some((k) => send(s, ctx, spare(s, k)[0]!, i))) {
        p.noWay = 1;
        return;
      }
    }
  });
  s.posts.forEach((p, i) => {
    if (p.type !== 'watchtower' || !stands(p) || p.noWay) return;
    for (const x of spare(s, i)) {
      const home = s.posts
        .map((_, k) => k)
        .filter((k) => s.posts[k]!.type === 'barracks' && room(s, ctx, k) > 0)
        .sort((a, b) => apart(s.posts[a]!, p) - apart(s.posts[b]!, p) || a - b);
      if (home.length === 0) return;
      if (!home.some((k) => send(s, ctx, x, k))) p.noWay = 1;
    }
  });
}

// --- Food ----------------------------------------------------------------------

/** A tick's food for a post's soldiers. `ask`: also order what their larder lacks. */
function feed(s: MilitaryState, ctx: Ctx, post: number, ask: boolean): void {
  const p = s.posts[post]!;
  const soldiers = here(s, post);
  if (ask) {
    const { food: eat, larder } = ctx.config;
    const network = net(ctx).networkOf(p.site);
    const inStock = eat.find((g) => net(ctx).stock(network, g) > 0);
    // A watchtower fills up for the soldiers it wants, so the first ones don't come to an empty larder.
    const eaters = assigned(s, post) + p.recruit;
    const want = (p.type === 'watchtower' ? Math.max(p.wanted, eaters) : eaters) * larder;
    // What they wait for is out, or nobody is here to eat it: take the order back.
    const stale = inStock !== undefined && net(ctx).stock(network, p.foodOrder) <= 0;
    if (p.foodAsked > 0 && (stale || want === 0))
      p.foodAsked -= net(ctx).withdraw?.(p.site, p.foodOrder, p.foodAsked) ?? 0;
    const short = want - p.food - p.foodAsked;
    const good = inStock ?? eat[0];
    // One good on order at a time, so an order can be taken back.
    if (short > 0 && good && (p.foodAsked === 0 || good === p.foodOrder)) {
      net(ctx).request(p.site, good, short);
      p.foodAsked += short;
      p.foodOrder = good;
    }
  }
  for (const x of soldiers) {
    x.fed--;
    if (x.fed <= 0 && p.food > 0) {
      p.food--;
      x.fed += ctx.config.mealTicks;
    }
    if (x.fed < 0) x.fed = 0;
  }
}

/** Outside they live off what they carry. */
function feedOutside(ctx: Ctx, x: Soldier): void {
  const w = x.walk!;
  x.fed -= ctx.config.fieldHunger;
  if (x.fed <= 0 && w.food > 0) {
    w.food--;
    x.fed += ctx.config.mealTicks;
  }
  if (x.fed < 0) x.fed = 0;
}

/** Wounds heal in a building, on a full stomach. */
function heal(ctx: Ctx, x: Soldier): void {
  if (x.hits === 0 || isHungry(ctx, x) || ++x.heal < ctx.config.healTicks) return;
  x.hits--;
  x.heal = 0;
}

/** Dawn: hungry soldiers lose patience. Those out on an order turn back; then one a day per post leaves with their weapon and armour. */
function dawn(s: MilitaryState, ctx: Ctx): void {
  for (const x of s.soldiers) {
    x.hungryDays = isHungry(ctx, x) ? x.hungryDays + 1 : 0;
    if (x.hungryDays >= ctx.config.turnBackDays && x.walk && x.walk.duty !== Duty.Post)
      send(s, ctx, x, x.post);
  }
  s.posts.forEach((p, i) => {
    p.noWay = 0;
    const gone = s.soldiers
      .filter((x) => x.post === i && x.hungryDays >= ctx.config.desertDays)
      .sort((a, b) => b.hungryDays - a.hungryDays || b.id - a.id)[0];
    if (!gone) return;
    s.soldiers = s.soldiers.filter((x) => x !== gone);
    p.deserted = (p.deserted ?? 0) + 1;
    workforce(ctx).desert?.(p.site);
  });
}

// --- Fighting --------------------------------------------------------------------

/**
 * Where to go to meet the raiders: the first tile on their way a soldier is at
 * no later than they are, or where they are now if there is none. Walking to
 * where they are now is no use against raiders who pass by: they are as fast.
 * `known`: what was worked out this tick, by the tile a soldier is on.
 */
function headOff(
  s: MilitaryState,
  ctx: Ctx,
  w: NonNullable<Soldier['walk']>,
  { tile, way }: EnemyGroup,
  known: Map<number, number>,
): number {
  if (!way) return tile;
  // Still ahead of them: stay with it, as they walk no faster than when it was chosen.
  const end = w.path.length > 0 && w.step < w.path.length ? w.path[w.path.length - 1]! : w.tile;
  for (let k = way.step; k < way.path.length; k++) if (way.path[k] === end) return end;
  const before = known.get(w.tile);
  if (before !== undefined) return before;
  let best = tile;
  const { profile: name, sight, speed } = ctx.config;
  const profile = pf(ctx).profile(name);
  const from = at(s, w.tile);
  const field = pf(ctx).field(profile, from.col, from.row, sight);
  let theirs = 0;
  let last = at(s, tile);
  for (let k = way.step; k < way.path.length; k++) {
    const next = at(s, way.path[k]!);
    theirs += pf(ctx).stepCost(profile, last.col, last.row, next.col, next.row) || 1000;
    last = next;
    const ours = field.costAt(next.col, next.row);
    if (ours >= 0 && ours * way.speed <= theirs * speed) {
      best = way.path[k]!;
      break;
    }
  }
  known.set(w.tile, best);
  return best;
}

/** Who goes for the raiders, who is back from it, and the way each takes. */
function duties(s: MilitaryState, ctx: Ctx): void {
  const { sight, pack } = ctx.config;
  const enemies = hunted(s).map((group) => ({
    group,
    at: at(s, group.tile),
    /** Where to meet them, by the tile a soldier is on. */
    heads: new Map<number, number>(),
  }));
  const out = enemies.filter((e) => e.group.raiding);
  if (out.length > 0)
    s.posts.forEach((p, i) => {
      if (!stands(p) || !out.some((e) => apart(p, e.at) <= sight)) return;
      const tile = tileOf(s, p);
      // Nobody sits by while their own building is taken.
      const all = out.some((e) => e.group.besieges === tile);
      for (const x of here(s, i))
        if (all || !staysIn(x, stanceOf(p))) setOut(s, x, Duty.Sortie, tile, new Int32Array(0), pack);
    });
  /** Those who stand and fight whoever comes to them: a camp's guards. */
  const posted = [
    ...(s.camp === undefined ? [] : [s.camp]),
    ...(s.others ?? []).filter((g) => !g.raiding).map((g) => g.tile),
  ];
  for (const x of s.soldiers) {
    const w = x.walk;
    if (!w || !ready(x)) continue;
    // Those defending their camp are beside them: that fight first.
    if (posted.some((t) => apart(at(s, w.tile), at(s, t)) <= 1)) {
      w.path = new Int32Array(0);
      w.step = 0;
      continue;
    }
    // Once they have gone after raiders they keep at it on the player's land, however far from their spot.
    const near = enemies
      .filter(
        (e) =>
          w.duty === Duty.Attack ||
          apart(at(s, w.goal), e.at) <= sight ||
          (e.group.raiding && w.tile !== w.goal && onLand(ctx, e.at)),
      )
      .reduce<(typeof enemies)[number] | null>(
        (best, e) => (best && apart(at(s, w.tile), best.at) <= apart(at(s, w.tile), e.at) ? best : e),
        null,
      );
    if (w.duty === Duty.Attack && !near) {
      // Whoever they were after is gone: they stand where they are.
      w.duty = Duty.Order;
      w.goal = w.tile;
      w.there = 1;
      w.path = new Int32Array(0);
      w.step = 0;
      continue;
    }
    const to = near ? headOff(s, ctx, w, near.group, near.heads) : w.goal;
    if (w.tile === to || (near && apart(at(s, w.tile), near.at) <= 1)) {
      w.path = new Int32Array(0);
      w.step = 0;
      if (!near && w.duty === Duty.Sortie) enter(s, ctx, x);
      continue;
    }
    if (w.step < w.path.length && w.path[w.path.length - 1] === to) continue;
    const path = wayTo(s, ctx, w.tile, to);
    if (!path) continue;
    w.path = path;
    w.step = 0;
  }
}

const onLand = (ctx: Ctx, on: { col: number; row: number }): boolean =>
  land(ctx)
    .claims()
    .some((c) => apart(c, on) <= c.radius);

const strength = (s: MilitaryState, ctx: Ctx, x: Soldier): number => {
  const { strengthHome, strengthAway, strengthHungry } = ctx.config;
  if (isHungry(ctx, x)) return strengthHungry;
  return onLand(ctx, at(s, whereIs(s, x))) ? strengthHome : strengthAway;
};

/** The soldiers an order names, by id. */
function named(s: MilitaryState, d: unknown): Soldier[] {
  const ids = isObj(d) ? d['soldiers'] : undefined;
  return Array.isArray(ids) ? s.soldiers.filter((x) => ids.includes(x.id)) : [];
}

/** False if there is no way. */
function order(s: MilitaryState, ctx: Ctx, x: Soldier, duty: Duty, goal: number): boolean {
  const path = wayTo(s, ctx, whereIs(s, x), goal);
  if (!path) return false;
  if (duty === Duty.Order) turnBack(s, ctx, x);
  setOut(s, x, duty, goal, path, ctx.config.pack);
  delete x.rest;
  return true;
}

/** A watchtower gains its land with enough soldiers, and loses it with fewer. */
function holdLand(s: MilitaryState, ctx: Ctx, post: number): void {
  const p = s.posts[post]!;
  if (p.type !== 'watchtower') return;
  if (holders(s, post) >= ctx.config.towerHold) land(ctx).hold(p.site, p.col, p.row, ctx.config.towerRadius);
  else land(ctx).giveUp(p.site);
}

// --- Buildings -----------------------------------------------------------------

function place(
  s: MilitaryState,
  ctx: Ctx,
  type: PostType,
  col: number,
  row: number,
  rotation?: number,
  built = !ctx.config.construct,
): void {
  const site = net(ctx).addSite(col, row, rotation);
  s.posts.push({
    type,
    site,
    col,
    row,
    built: built ? 1 : 0,
    lost: 0,
    wanted: type === 'watchtower' ? ctx.config.towerWanted : 0,
    food: 0,
    foodAsked: 0,
    foodOrder: '',
    weapons: 0,
    weaponAsked: 0,
    recruit: 0,
    trainLeft: 0,
    noWay: 0,
  });
  if (!built) ctx.emit('construction/start', { site, kind: type, col, row });
}

/** A finished building comes down. Its soldiers move on, and what they can't take stays as a pile, or is lost with one that was `taken`. */
function remove(s: MilitaryState, ctx: Ctx, post: number, taken = false): void {
  const p = s.posts[post]!;
  if (!stands(p)) return;
  const { site, type } = p;
  let weapons = p.weapons;
  let armour = p.armour ?? 0;
  if (p.recruit) workforce(ctx).release(site, 1);
  else workforce(ctx).release(site, 0);
  p.built = 0;
  p.recruit = 0;
  // Those here first; those on their way find another post from where they are.
  for (const x of s.soldiers.filter((y) => y.post === post)) {
    const atPost = !x.walk;
    if (rehome(s, ctx, x) || !atPost) continue;
    weapons++;
    if (x.armour) armour++;
  }
  if (weapons > 0 && !taken) net(ctx).offer(site, ctx.config.weapon, weapons);
  if (armour > 0 && !taken) net(ctx).offer(site, ctx.config.armour, armour);
  p.weapons = 0;
  delete p.armour;
  delete p.armourAsked;
  p.site = -1;
  land(ctx).giveUp(site, true);
  if (taken) net(ctx).removeSite(site);
  else ctx.emit('construction/demolished', { site, kind: type });
}

const postArg = (s: MilitaryState, d: unknown): number => {
  const id = isObj(d) ? d['post'] : undefined;
  return isInt(id) && id >= 0 && id < s.posts.length && s.posts[id]!.site >= 0 ? id : -1;
};

/** Soldiers' ids: every argument from the `from`th on. */
const idArgs = (args: readonly string[], from: number): number[] =>
  args.length > from
    ? args.slice(from).map((_, i) => intArg(args, from + i, 'soldier'))
    : [intArg(args, from, 'soldier')];

function validate(cfg: MilitaryConfig): void {
  for (const key of [
    'trainTicks',
    'barracksBeds',
    'towerRadius',
    'towerHold',
    'towerMax',
    'mealTicks',
    'larder',
    'desertDays',
    'fieldHunger',
    'turnBackDays',
    'sight',
    'strengthHome',
    'strengthAway',
    'strengthHungry',
    'wounds',
    'healTicks',
    'carry',
    'speed',
    'planEvery',
    'armourWounds',
  ] as const)
    if (!isInt(cfg[key]) || cfg[key] < 1) throw new Error(`military: ${key} must be 1 or more`);
  if (cfg.towerHold > cfg.towerMax) throw new Error('military: towerHold must be at most towerMax');
  if (!isInt(cfg.towerWanted) || cfg.towerWanted < 0 || cfg.towerWanted > cfg.towerMax)
    throw new Error('military: towerWanted must be 0..towerMax');
}

// --- Snapshot --------------------------------------------------------------------

export interface PostSnapshot {
  id: number;
  type: PostType;
  site: number;
  col: number;
  row: number;
  built: boolean;
  /** Soldiers here, on their way here, and wanted (a barracks: kept ready). */
  soldiers: number;
  coming: number;
  /** Its soldiers outside, on orders or fighting. */
  away: number;
  /** Of those here: the wounded. */
  wounded: number;
  /** Of those here: how many wear armour. Left out while nobody does. */
  armoured?: number;
  /** Of those here: how many won't go out by themselves if raiders come near, by setting. Under `all` they rest on orders. */
  keptIn: Record<Stance, number>;
  /** Who goes out by themselves when raiders come near. */
  stance: Stance;
  wanted: number;
  /** A watchtower with enough soldiers: the land around it is the player's. */
  holding: boolean;
  /** Units of food here and ticks it lasts the soldiers here, 0 = hungry. Left out while there is neither, or meals are off. */
  food?: { units: number; ticks: number };
  /** Hungry: dawns until the next one deserts. Left out while they are fed. */
  desertsIn?: number;
  /** Soldiers who have deserted from here so far. Left out while none have. */
  deserted?: number;
  /** While hungry: whether its network has food in store, so that only porters are missing. */
  foodInTown?: boolean;
  /** The network that supplies it, -1 if none. */
  network: number;
  /** Barracks: weapons here, and what its next recruit waits for. */
  weapons?: number;
  recruit?: { state: 'weapon' | 'settler' } | { state: 'training'; ticksLeft: number };
}

export interface SoldierSnapshot {
  id: number;
  post: number;
  /** Where they are: their post's tile while they are in it. */
  col: number;
  row: number;
  /** Why they are outside. Left out while they are in their post. */
  duty?: (typeof DUTY_NAMES)[number];
  /** Ordered: they are where they were sent. */
  there?: boolean;
  /** Sent inside to rest: they stay in until they are whole and no raiders are out. */
  resting?: true;
  /** Wounds; they die at `wounds`, in armour at `armourWounds` more. */
  hits: number;
  armoured?: true;
  strength: number;
  /** Ticks until they are hungry outside, on the food they have or would take along. */
  fieldTicks: number;
  /** Raiders are beside them, and they fight. */
  fighting: boolean;
  /** Units of won goods they carry home. */
  haul: number;
}

export interface MilitarySnapshot {
  enabled: boolean;
  posts: PostSnapshot[];
  soldiers: number;
  /** Every soldier, in id order. */
  men: SoldierSnapshot[];
  wounds: number;
  /** Wounds more a soldier in armour takes; 0 in a game without armour. */
  armourWounds: number;
  /** Strength of a fed soldier on own land and off it, and of a hungry one. */
  strengthHome: number;
  strengthAway: number;
  strengthHungry: number;
  /** How far soldiers go for raiders by themselves. */
  sight: number;
  /** Soldiers outside: col, row, id per soldier. */
  walking: Int32Array;
  towerRadius: number;
  towerHold: number;
  towerMax: number;
  barracksBeds: number;
}

function postSnapshot(s: MilitaryState, ctx: Ctx, id: number): PostSnapshot {
  const p = s.posts[id]!;
  const all = here(s, id);
  const soldiers = all.length;
  const armoured = all.filter((x) => x.armour).length;
  const away = s.soldiers.filter((x) => x.post === id && x.walk && x.walk.duty !== Duty.Post).length;
  const out: PostSnapshot = {
    id,
    type: p.type,
    site: p.site,
    col: p.col,
    row: p.row,
    built: p.built === 1,
    soldiers,
    coming: assigned(s, id) - soldiers - away,
    away,
    wounded: all.filter((x) => x.hits > 0).length,
    keptIn: {
      all: all.filter((x) => staysIn(x, 'all')).length,
      healthy: all.filter((x) => staysIn(x, 'healthy')).length,
      none: soldiers,
    },
    stance: stanceOf(p),
    wanted: p.wanted,
    holding: p.type === 'watchtower' && holders(s, id) >= ctx.config.towerHold,
    network: net(ctx).networkOf(p.site),
    ...(p.deserted ? { deserted: p.deserted } : {}),
    ...(armoured > 0 ? { armoured } : {}),
  };
  if (ctx.config.meals && (soldiers > 0 || p.food > 0)) {
    const ticks = all.reduce((n, x) => n + x.fed, 0) + p.food * ctx.config.mealTicks;
    out.food = { units: p.food, ticks: Math.floor(ticks / Math.max(1, soldiers)) };
    if (hungry(s, ctx, id)) {
      const days = all.reduce((n, x) => Math.max(n, isHungry(ctx, x) ? x.hungryDays : 0), 0);
      out.desertsIn = Math.max(1, ctx.config.desertDays - days);
      out.foodInTown = ctx.config.food.some((g) => net(ctx).stock(out.network, g) > 0);
    }
  }
  if (p.type === 'barracks') {
    out.weapons = p.weapons;
    if (p.recruit) out.recruit = { state: 'training', ticksLeft: p.trainLeft };
    else if (p.weaponAsked > 0) out.recruit = { state: 'weapon' };
    else if (p.weapons > 0 && assigned(s, id) < p.wanted) out.recruit = { state: 'settler' };
  }
  return out;
}

function soldierSnapshot(s: MilitaryState, ctx: Ctx, x: Soldier): SoldierSnapshot {
  const { mealTicks, fieldHunger, pack } = ctx.config;
  const w = x.walk;
  const food = w ? w.food : Math.min(pack, s.posts[x.post]!.food);
  return {
    id: x.id,
    post: x.post,
    ...at(s, whereIs(s, x)),
    ...(w ? { duty: DUTY_NAMES[w.duty] } : {}),
    ...(w?.duty === Duty.Order ? { there: w.there === 1 } : {}),
    ...(x.rest ? { resting: true as const } : {}),
    hits: x.hits,
    ...(x.armour ? { armoured: true as const } : {}),
    strength: strength(s, ctx, x),
    fieldTicks: Math.floor((x.fed + food * mealTicks) / fieldHunger),
    fighting: fighting(s, x),
    haul: (x.haul ?? []).reduce((n, g) => n + g.amount, 0),
  };
}

function snapshotOf(s: MilitaryState, ctx: Ctx): MilitarySnapshot {
  const {
    towerRadius,
    towerHold,
    towerMax,
    barracksBeds,
    wounds,
    strengthHome,
    strengthAway,
    strengthHungry,
    sight,
  } = ctx.config;
  const walking = s.soldiers.flatMap((x) =>
    x.walk ? [x.walk.tile % s.width, Math.floor(x.walk.tile / s.width), x.id] : [],
  );
  return {
    enabled: land(ctx).enabled,
    posts: s.posts.flatMap((p, i) => (p.site >= 0 ? [postSnapshot(s, ctx, i)] : [])),
    soldiers: s.soldiers.length,
    men: s.soldiers.map((x) => soldierSnapshot(s, ctx, x)),
    wounds,
    armourWounds: ctx.config.armour === '' ? 0 : ctx.config.armourWounds,
    strengthHome,
    strengthAway,
    strengthHungry,
    sight,
    walking: Int32Array.from(walking),
    towerRadius,
    towerHold,
    towerMax,
    barracksBeds,
  };
}

// --- Older saves -----------------------------------------------------------------

/** Loaded from a save from before the raiders, and not brought up to date yet. */
const isOld = (s: MilitaryState): boolean => s.posts.some((p) => p.fedTicks !== undefined);

/** The hash as it was before the raiders, to check such a save with. */
function hashOld(s: MilitaryState, h: Hasher): void {
  h.i32(s.nextId).u32(s.posts.length);
  for (const p of s.posts) {
    h.string(p.type).string(p.foodOrder);
    for (const v of [p.site, p.col, p.row, p.built, p.lost, p.wanted, p.food, p.foodAsked]) h.i32(v);
    for (const v of [p.fedTicks!, p.hungryDays!, p.weapons, p.weaponAsked, p.recruit, p.trainLeft, p.noWay])
      h.i32(v);
  }
  h.u32(s.soldiers.length);
  for (const { id, post, clothed, walk } of s.soldiers) {
    h.i32(id)
      .i32(post)
      .i32(clothed)
      .i32(walk ? 1 : 0);
    if (walk) h.i32(walk.tile).i32(walk.step).i32(walk.progress).i32(walk.food).bytes(walk.path);
  }
}

/**
 * Soldiers. A barracks turns a free settler and a weapon into a soldier, but
 * only for a reason: an empty place in a watchtower, or the soldiers it keeps
 * ready. Soldiers walk to their post by themselves. A watchtower with enough
 * of them claims the land around it (Land, from territory). They eat where they
 * are stationed; hungry ones desert one by one, which costs the weapon, the
 * settler and some reputation, and in the end the land. Soldiers near raiders
 * go for them by themselves; with armour they take a wound more. The player can also send any of them anywhere.
 * Whoever leads the raiders decides the blows, through the Soldiers service.
 */
export const militaryModule = defineModule<MilitaryState, MilitaryConfig>({
  id: 'military',
  needs: ['time', 'world', 'network', 'workforce', 'land', 'pathfinding', 'milestones'],
  provides: ['soldiers'],
  defaults: MILITARY_DEFAULTS,

  init(ctx) {
    validate(ctx.config);
    const world = ctx.service('world');
    world.addBuildVeto({
      id: 'military/buildings',
      priority: 95,
      check(_col, _row, _kind, type) {
        if (!isType(type)) return null;
        if (!land(ctx).enabled) return 'no-borders';
        // Unlocks says so too, except in games saved before there were soldiers.
        return milestones(ctx).reached('military') ? null : 'locked';
      },
    });
    return { width: world.layers.widthTiles, posts: [], soldiers: [], nextId: 0 };
  },

  provide: (s, ctx) => ({
    soldiers: {
      enemyAt(tile, raiding, camp, way) {
        if (tile < 0) delete s.enemy;
        else s.enemy = { tile, raiding, ...(way ? { way } : {}) };
        if (camp < 0) delete s.camp;
        else s.camp = camp;
      },
      othersAt(groups) {
        if (groups.length === 0) delete s.others;
        else s.others = groups.map((g) => ({ ...g }));
      },
      guards: (col, row) =>
        s.soldiers.filter((x) => {
          const w = x.walk;
          const from = w && w.duty !== Duty.Sortie ? at(s, w.goal) : s.posts[x.post]!;
          return (!w || ready(x)) && apart(from, { col, row }) <= ctx.config.sight;
        }).length,
      fighters: (col, row, others = false) =>
        s.soldiers
          .filter(
            (x) =>
              ready(x) &&
              apart(at(s, x.walk!.tile), { col, row }) <= 1 &&
              faces(s, x, tileOf(s, { col, row }), others),
          )
          .map((x) => ({ id: x.id, strength: strength(s, ctx, x) })),
      hit(id) {
        const x = s.soldiers.find((y) => y.id === id);
        if (!x) return null;
        x.heal = 0;
        if (++x.hits < ctx.config.wounds + (x.armour ? ctx.config.armourWounds : 0)) return null;
        s.soldiers = s.soldiers.filter((y) => y !== x);
        workforce(ctx).die?.();
        return x.armour ? [ctx.config.armour] : [];
      },
      take(ids, goods) {
        const left = goods.map((g) => ({ ...g }));
        for (const x of s.soldiers) {
          if (!ids.includes(x.id)) continue;
          const haul = x.haul ?? [];
          let room = ctx.config.carry - haul.reduce((n, g) => n + g.amount, 0);
          for (const g of left) {
            const n = Math.min(room, g.amount);
            if (n <= 0) continue;
            g.amount -= n;
            room -= n;
            const same = haul.find((h) => h.good === g.good);
            if (same) same.amount += n;
            else haul.push({ good: g.good, amount: n });
          }
          if (haul.length > 0) x.haul = haul;
        }
        return goods
          .map((g, i) => ({ good: g.good, amount: g.amount - left[i]!.amount }))
          .filter((g) => g.amount > 0);
      },
      order(ids, col, row) {
        const goal = standAt(s, ctx, { col, row });
        let n = 0;
        for (const x of s.soldiers) if (ids.includes(x.id) && order(s, ctx, x, Duty.Order, goal)) n++;
        return n;
      },
      sentTo: (col, row) => {
        const goal = tileOf(s, { col, row });
        return s.soldiers.filter((x) => x.walk?.duty === Duty.Order && x.walk.goal === goal).length;
      },
      seize(ids, col, row) {
        place(s, ctx, 'watchtower', col, row, undefined, true);
        const post = s.posts.length - 1;
        const p = s.posts[post]!;
        const men = s.soldiers.filter((x) => ids.includes(x.id)).slice(0, ctx.config.towerMax);
        p.wanted = men.length;
        for (const x of men) {
          x.post = post;
          if (x.walk) enter(s, ctx, x);
        }
        holdLand(s, ctx, post);
        if (men.length >= ctx.config.towerHold) land(ctx).conquer(1, col, row, ctx.config.towerRadius);
      },
    } satisfies SoldiersService,
  }),

  tick(s, ctx) {
    const plan = ctx.tick % ctx.config.planEvery === 0;
    if (
      plan &&
      !milestones(ctx).reached('military') &&
      (ctx.config.after === '' || milestones(ctx).reached(ctx.config.after))
    )
      ctx.emit('unlocks/milestone', { name: 'military' });
    if (s.posts.length === 0) return;
    for (const x of s.soldiers) {
      const w = x.walk;
      if (!w) {
        heal(ctx, x);
        if (x.rest && x.hits === 0 && !raided(s)) delete x.rest;
        continue;
      }
      feedOutside(ctx, x);
      if (!march(s, ctx, x)) continue;
      if (w.duty === Duty.Post) enter(s, ctx, x);
      else if (w.duty === Duty.Order && w.tile === w.goal) w.there = 1;
    }
    if (plan) duties(s, ctx);
    s.posts.forEach((p, i) => {
      if (!stands(p)) return;
      train(s, ctx, i);
      if (ctx.config.meals) feed(s, ctx, i, plan);
    });
    if (!plan) return;
    station(s, ctx);
    recruit(s, ctx);
    // After the weapons and the food, so those were asked for first.
    s.posts.forEach((p, i) => stands(p) && armUp(s, ctx, i));
    s.posts.forEach((p, i) => stands(p) && holdLand(s, ctx, i));
  },

  commands: {
    /** { type, col, row, rotation? }: a barracks or watchtower, on own land and inside a depot's area. */
    'military/place'(s, d, ctx) {
      if (!isObj(d) || !isType(d['type']) || !isInt(d['col']) || !isInt(d['row'])) return;
      const rotation = rotationOf(d);
      if (rotation === null) return;
      if (ctx.service('world').permitBuild(d['col'], d['row'], 'building', d['type'], rotation))
        place(s, ctx, d['type'], d['col'], d['row'], rotation);
    },
    /** { post }: tear a finished barracks or watchtower down. */
    'military/remove'(s, d, ctx) {
      const p = postArg(s, d);
      if (p >= 0) remove(s, ctx, p);
    },
    /** { post, count }: soldiers a watchtower wants, or a barracks keeps ready. */
    'military/setWanted'(s, d, ctx) {
      const id = postArg(s, d);
      if (id < 0 || !isObj(d) || !isInt(d['count'])) return;
      const p = s.posts[id]!;
      const max = p.type === 'barracks' ? ctx.config.barracksBeds : ctx.config.towerMax;
      p.wanted = Math.max(0, Math.min(d['count'], max));
    },
    /** { post, stance }: who of its soldiers goes out by themselves when raiders come near (see STANCES). */
    'military/setStance'(s, d) {
      const id = postArg(s, d);
      const stance = isObj(d) ? STANCES.indexOf(d['stance'] as Stance) : -1;
      if (id < 0 || stance < 0) return;
      if (stance === 0) delete s.posts[id]!.stance;
      else s.posts[id]!.stance = stance;
    },
    /** { post }: a soldier in a barracks is a settler again. The weapon stays there, armour goes back to the stores, and it keeps one fewer ready. */
    'military/dismiss'(s, d, ctx) {
      const id = postArg(s, d);
      if (id < 0 || s.posts[id]!.type !== 'barracks') return;
      const p = s.posts[id]!;
      const all = here(s, id);
      const x = all[all.length - 1];
      if (!x) return;
      s.soldiers = s.soldiers.filter((y) => y !== x);
      p.weapons++;
      if (x.armour) p.armour = (p.armour ?? 0) + 1;
      p.wanted = Math.min(p.wanted, all.length - 1);
      workforce(ctx).dismiss?.(p.site, x.clothed);
    },
    /** { soldiers: id[], col, row }: go there and stand guard, beside a building if one is on the tile. On the way they fight nobody, so this also pulls them out of a fight, at the price of one last blow. */
    'military/move'(s, d, ctx) {
      if (!isObj(d) || !isInt(d['col']) || !isInt(d['row'])) return;
      const to = { col: d['col'], row: d['row'] };
      if (!ctx.service('world').layers.inBounds(to.col, to.row)) return;
      const goal = standAt(s, ctx, to);
      for (const x of named(s, d)) order(s, ctx, x, Duty.Order, goal);
    },
    /** { soldiers: id[] }: go after the raiders, wherever they are. */
    'military/attack'(s, d, ctx) {
      for (const x of named(s, d)) {
        const from = at(s, whereIs(s, x));
        const [first, ...more] = hunted(s).map((g) => g.tile);
        if (first === undefined) return;
        const far = (t: number) => apart(from, at(s, t));
        order(
          s,
          ctx,
          x,
          Duty.Attack,
          more.reduce((best, t) => (far(t) < far(best) ? t : best), first),
        );
      }
    },
    /**
     * { soldiers: id[], post? }: into a barracks or watchtower with room for
     * them, or back to their own post. Those who are wounded, and all of them
     * while raiders are out, rest there: they stay in until they are whole and
     * the raiders gone, or sent somewhere.
     */
    'military/enter'(s, d, ctx) {
      const to = isObj(d) && d['post'] !== undefined ? postArg(s, d) : null;
      if (to === -1) return;
      for (const x of named(s, d)) {
        const post = to ?? x.post;
        const open = post === x.post ? x.walk : room(s, ctx, post) > 0;
        if (open && send(s, ctx, x, post) && (x.hits > 0 || raided(s))) x.rest = 1;
      }
    },
  },

  on: {
    'construction/finished'(s, { site }) {
      const p = s.posts.find((x) => x.site === site);
      if (p) p.built = 1;
    },
    'construction/cancel'(s, { site }) {
      const p = s.posts.find((x) => x.site === site);
      if (p && !p.built) p.site = -1;
    },
    'network/delivered'(s, { site, good, amount }, ctx) {
      const id = s.posts.findIndex((x) => x.site === site);
      const p = s.posts[id];
      if (!p || !p.built) return;
      if (good === ctx.config.weapon) {
        p.weapons += amount;
        p.weaponAsked = Math.max(0, p.weaponAsked - amount);
      } else if (good === ctx.config.armour) {
        p.armour = (p.armour ?? 0) + amount;
        p.armourAsked = Math.max(0, (p.armourAsked ?? 0) - amount);
        dress(s, id);
      } else if (ctx.config.food.includes(good)) {
        p.food += amount;
        p.foodAsked = Math.max(0, p.foodAsked - amount);
        ctx.emit('workforce/ate', { network: net(ctx).networkOf(site), good, amount });
      }
    },
    'workforce/leave'(s, { site }) {
      const p = s.posts.find((x) => x.site === site);
      if (p?.built) p.recruit = 0;
    },
    'territory/lost'(s, { col, row }) {
      const p = s.posts.find((x) => x.site >= 0 && x.col === col && x.row === row);
      if (p) p.lost = 1;
    },
    'territory/regained'(s, { col, row }) {
      const p = s.posts.find((x) => x.site >= 0 && x.col === col && x.row === row);
      if (p) p.lost = 0;
    },
    'territory/ruined'(s, { col, row }, ctx) {
      const id = s.posts.findIndex((x) => x.site >= 0 && x.col === col && x.row === row);
      if (id >= 0) remove(s, ctx, id);
    },
    'land/taken'(s, { col, row }, ctx) {
      const id = s.posts.findIndex((x) => x.site >= 0 && x.col === col && x.row === row);
      if (id >= 0) remove(s, ctx, id, true);
    },
    'time/dayStarted'(s, _day, ctx) {
      dawn(s, ctx);
    },
  },

  console: {
    barracks: {
      help: 'Place a barracks: it turns settlers and weapons into soldiers',
      usage: '<col> <row> [rotation 0..5]',
      command: 'military/place',
      parse: (args) => ({ type: 'barracks', ...(placeArgs(args) as object) }),
    },
    watchtower: {
      help: 'Place a watchtower: with enough soldiers in it, the land around it is yours to build on',
      usage: '<col> <row> [rotation 0..5]',
      command: 'military/place',
      parse: (args) => ({ type: 'watchtower', ...(placeArgs(args) as object) }),
    },
    soldiers: {
      help: 'Set how many soldiers a watchtower wants, or a barracks keeps ready',
      usage: '<post> <count>',
      command: 'military/setWanted',
      parse: (args) => (maxArgs(args, 2), { post: intArg(args, 0, 'post'), count: intArg(args, 1, 'count') }),
    },
    stance: {
      help: 'Set who goes out of a barracks or watchtower when raiders come near: all, healthy (the wounded rest) or none',
      usage: '<post> <all|healthy|none>',
      command: 'military/setStance',
      parse: (args) => {
        maxArgs(args, 2);
        const stance = wordArg(args, 1, 'stance');
        if (!(STANCES as readonly string[]).includes(stance))
          throw new Error(`<stance> must be one of ${STANCES.join(', ')}`);
        return { post: intArg(args, 0, 'post'), stance };
      },
    },
    'dismiss-soldier': {
      help: 'A soldier in a barracks becomes a settler again',
      usage: '<post>',
      command: 'military/dismiss',
      parse: (args) => (maxArgs(args, 1), { post: intArg(args, 0, 'post') }),
    },
    'move-soldiers': {
      help: 'Send soldiers to a tile, where they stand guard',
      usage: '<col> <row> <id> [id…]',
      command: 'military/move',
      parse: (args) => ({
        col: intArg(args, 0, 'col'),
        row: intArg(args, 1, 'row'),
        soldiers: idArgs(args, 2),
      }),
    },
    'attack-raiders': {
      help: 'Send soldiers after the raiders, wherever those are',
      usage: '<id> [id…]',
      command: 'military/attack',
      parse: (args) => ({ soldiers: idArgs(args, 0) }),
    },
    'enter-post': {
      help: 'Send soldiers into a barracks or watchtower (-1: back to their own)',
      usage: '<post> <id> [id…]',
      command: 'military/enter',
      parse: (args) => {
        const post = intArg(args, 0, 'post');
        return { soldiers: idArgs(args, 1), ...(post >= 0 ? { post } : {}) };
      },
    },
    'remove-post': {
      help: 'Tear a barracks or watchtower down. Its soldiers move to another one with room',
      usage: '<post>',
      command: 'military/remove',
      parse: (args) => (maxArgs(args, 1), { post: intArg(args, 0, 'post') }),
    },
  },

  queries: {
    military: {
      help: 'Barracks and watchtowers with their soldiers, food and recruits',
      stat: true,
      run(s, args, ctx) {
        maxArgs(args, 0);
        const { enabled, posts, soldiers, walking, men } = snapshotOf(s, ctx);
        return { enabled, soldiers, walking: walking.length / 3, posts, men };
      },
    },
  },

  // Games without soldiers hash as they did before there were any.
  untouched: (s) => s.posts.length === 0,

  /** Until the raiders came, a building's soldiers ate as one and had no wounds. Those walking weren't hungry. */
  upgrade(s, ctx) {
    if (!isOld(s)) return;
    for (const x of s.soldiers) {
      const p = s.posts[x.post]!;
      const { length } = here(s, x.post);
      x.fed = x.walk ? ctx.config.mealTicks : Math.floor((p.fedTicks ?? 0) / length);
      x.hungryDays = x.walk ? 0 : (p.hungryDays ?? 0);
      x.hits = 0;
      x.heal = 0;
      if (x.walk) {
        x.walk.duty = Duty.Post;
        x.walk.goal = tileOf(s, p);
        x.walk.there = 0;
      }
    }
    for (const p of s.posts) {
      delete p.fedTicks;
      delete p.hungryDays;
    }
  },

  hash(s, h: Hasher) {
    if (isOld(s)) {
      hashOld(s, h);
      return;
    }
    h.i32(s.nextId).u32(s.posts.length);
    for (const p of s.posts) {
      h.string(p.type).string(p.foodOrder);
      // The setting shares a number, so saves from before it keep their hash.
      const flags = p.lost + 2 * (p.stance ?? 0);
      for (const v of [p.site, p.col, p.row, p.built, flags, p.wanted, p.food, p.foodAsked]) h.i32(v);
      for (const v of [p.weapons, p.weaponAsked, p.recruit, p.trainLeft, p.noWay]) h.i32(v);
      // Only games with armour, so the rest keep their hashes.
      if (p.armour || p.armourAsked)
        h.string('armour')
          .i32(p.armour ?? 0)
          .i32(p.armourAsked ?? 0);
    }
    h.u32(s.soldiers.length);
    for (const x of s.soldiers) {
      for (const v of [x.id, x.post, x.clothed, x.fed, x.hungryDays, x.hits, x.heal]) h.i32(v);
      h.u32(x.haul?.length ?? 0);
      for (const g of x.haul ?? []) h.string(g.good).i32(g.amount);
      const w = x.walk;
      h.u32((w ? 1 : 0) + (x.rest ? 2 : 0) + (x.armour ? 4 : 0));
      if (!w) continue;
      for (const v of [w.duty, w.goal, w.there, w.tile, w.step, w.progress, w.food]) h.i32(v);
      h.bytes(w.path);
    }
    h.i32(s.enemy ? s.enemy.tile : -1)
      .i32(s.enemy?.raiding ? 1 : 0)
      .i32(s.camp ?? -1);
    const way = s.enemy?.way;
    if (way) h.i32(way.step).i32(way.speed).bytes(way.path);
    // Only while someone besides raiders is about.
    if (!s.others) return;
    h.string('others').u32(s.others.length);
    for (const g of s.others) {
      h.i32(g.tile).i32((g.raiding ? 1 : 0) + (g.way ? 2 : 0) + (g.besieges === undefined ? 0 : 4));
      if (g.besieges !== undefined) h.i32(g.besieges);
      if (g.way) h.i32(g.way.step).i32(g.way.speed).bytes(g.way.path);
    }
  },

  snapshot: (s, ctx) => snapshotOf(s, ctx),
});
