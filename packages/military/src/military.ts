// Type-only: these services are declared by their provider or first consumer.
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
  type Hasher,
  type ModuleContext,
} from '@game/sim';
import type { LandService } from '@game/territory';
import { hexDistance, offsetToAxial } from '@game/world';

/** Building types, for build rules and `production.siteCosts`. */
export type PostType = 'barracks' | 'watchtower';

/** Every number is data (mods/base/mod.json `military`). */
export interface MilitaryConfig {
  /** Once this milestone is reached, the milestone "military" is: weaponsmith, barracks and watchtower open with it. */
  after: string;
  /** The good a settler needs to become a soldier. */
  weapon: string;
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
  /** Units of food a barracks or watchtower keeps per soldier. */
  larder: number;
  /** After this many hungry dawns in a row one soldier deserts, and one more each dawn. */
  desertDays: number;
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
  trainTicks: 1800,
  barracksBeds: 6,
  towerRadius: 15,
  towerHold: 2,
  towerWanted: 2,
  towerMax: 4,
  meals: false,
  food: ['bread', 'fish', 'meat', 'preserved-food'],
  mealTicks: 4800,
  larder: 2,
  desertDays: 3,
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
  /** Units of food here, those asked for and not yet here, and the good asked for last. */
  food: number;
  foodAsked: number;
  foodOrder: string;
  /** Soldier-ticks until the next unit is eaten; 0 with soldiers here means hungry. */
  fedTicks: number;
  /** Dawns in a row they were hungry. */
  hungryDays: number;
  /** Barracks: weapons here, asked for, and whether someone is in training for how many more ticks. */
  weapons: number;
  weaponAsked: number;
  recruit: number;
  trainLeft: number;
  /** 1 once a soldier found no way to or from here: tried again next dawn, as looking is slow. */
  noWay: number;
}

/** One soldier. What fights need later (health, strength, orders) goes here. */
export interface Soldier {
  id: number;
  /** The post they are stationed at or walking to. */
  post: number;
  /** 1 if they brought clothes, for when they are a settler again. */
  clothed: number;
  /** On the way to their post. Absent once there. */
  walk?: {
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
const hungry = (ctx: Ctx, p: Post, soldiers: number): boolean =>
  ctx.config.meals && soldiers > 0 && p.fedTicks <= 0;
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

function wayTo(s: MilitaryState, ctx: Ctx, tile: number, post: number): Int32Array | null {
  const p = s.posts[post]!;
  return pf(ctx).route(
    pf(ctx).profile(ctx.config.profile),
    tile % s.width,
    Math.floor(tile / s.width),
    p.col,
    p.row,
  );
}

/** Send a soldier to another post, with a unit of food from the one they leave. False if there is no way. */
function send(s: MilitaryState, ctx: Ctx, x: Soldier, to: number): boolean {
  const from = s.posts[x.post]!;
  const tile = x.walk?.tile ?? from.row * s.width + from.col;
  const path = wayTo(s, ctx, tile, to);
  if (!path) return false;
  let food = x.walk?.food ?? 0;
  if (!x.walk && from.food > 0) {
    from.food--;
    food = 1;
  }
  x.post = to;
  x.walk = { tile, path, step: 0, progress: 0, food };
  return true;
}

/** One tick's walking. */
function march(s: MilitaryState, ctx: Ctx, x: Soldier): void {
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
    if (w.progress < cost) return;
    w.progress -= cost;
    w.tile = next;
    w.step++;
  }
  s.posts[x.post]!.food += w.food;
  delete x.walk;
}

/** Their post is gone: to the nearest one with room, or else a settler again. True if they found a post. */
function rehome(s: MilitaryState, ctx: Ctx, x: Soldier): boolean {
  const old = s.posts[x.post]!;
  const at = x.walk
    ? { col: x.walk.tile % s.width, row: Math.floor(x.walk.tile / s.width) }
    : { col: old.col, row: old.row };
  const open = s.posts
    .map((_, i) => i)
    .filter((i) => i !== x.post && room(s, ctx, i) > 0)
    .sort((a, b) => apart(s.posts[a]!, at) - apart(s.posts[b]!, at) || a - b);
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
  s.soldiers.push({ id: s.nextId++, post, clothed });
}

/** Barracks take on recruits for empty places in watchtowers and for the soldiers they keep ready. */
function recruit(s: MilitaryState, ctx: Ctx): void {
  // Places in watchtowers nobody is on the way to, nor in training for.
  let places = 0;
  s.posts.forEach((p, i) => {
    if (!stands(p)) return;
    if (p.type === 'watchtower') {
      if (!hungry(ctx, p, here(s, i).length)) places += Math.max(0, p.wanted - assigned(s, i));
    } else if (p.recruit && assigned(s, i) >= p.wanted) places--;
  });
  s.posts.forEach((p, i) => {
    if (p.type !== 'barracks' || !stands(p) || p.recruit) return;
    const own = assigned(s, i) < p.wanted;
    const able = !p.lost && net(ctx).networkOf(p.site) >= 0 && room(s, ctx, i) > 0;
    const starving = hungry(ctx, p, here(s, i).length);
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
    if (hungry(ctx, p, here(s, i).length)) return;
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
  const soldiers = here(s, post).length;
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
  if (soldiers === 0) {
    p.hungryDays = 0;
    return;
  }
  p.fedTicks -= soldiers;
  while (p.fedTicks <= 0 && p.food > 0) {
    p.food--;
    p.fedTicks += ctx.config.mealTicks;
  }
  if (p.fedTicks < 0) p.fedTicks = 0;
  if (p.fedTicks > 0) p.hungryDays = 0;
}

/** Dawn: hungry soldiers lose patience, and one leaves with their weapon. */
function dawn(s: MilitaryState, ctx: Ctx): void {
  s.posts.forEach((p, i) => {
    p.noWay = 0;
    if (!stands(p)) return;
    const all = here(s, i);
    if (!hungry(ctx, p, all.length)) return;
    if (++p.hungryDays < ctx.config.desertDays) return;
    const gone = all[all.length - 1]!;
    s.soldiers = s.soldiers.filter((x) => x !== gone);
    workforce(ctx).desert?.(p.site);
  });
}

/** A watchtower gains its land with enough soldiers, and loses it with fewer. */
function holdLand(s: MilitaryState, ctx: Ctx, post: number): void {
  const p = s.posts[post]!;
  if (p.type !== 'watchtower') return;
  if (here(s, post).length >= ctx.config.towerHold)
    land(ctx).hold(p.site, p.col, p.row, ctx.config.towerRadius);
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
): void {
  const site = net(ctx).addSite(col, row, rotation);
  s.posts.push({
    type,
    site,
    col,
    row,
    built: ctx.config.construct ? 0 : 1,
    lost: 0,
    wanted: type === 'watchtower' ? ctx.config.towerWanted : 0,
    food: 0,
    foodAsked: 0,
    foodOrder: '',
    fedTicks: 0,
    hungryDays: 0,
    weapons: 0,
    weaponAsked: 0,
    recruit: 0,
    trainLeft: 0,
    noWay: 0,
  });
  if (ctx.config.construct) ctx.emit('construction/start', { site, kind: type, col, row });
}

/** A finished building comes down. Its soldiers move on, and what they can't take stays as a pile. */
function remove(s: MilitaryState, ctx: Ctx, post: number): void {
  const p = s.posts[post]!;
  if (!stands(p)) return;
  const { site, type } = p;
  let weapons = p.weapons;
  if (p.recruit) workforce(ctx).release(site, 1);
  else workforce(ctx).release(site, 0);
  p.built = 0;
  p.recruit = 0;
  // Those here first; those on their way find another post from where they are.
  for (const x of s.soldiers.filter((y) => y.post === post)) {
    const atPost = !x.walk;
    if (!rehome(s, ctx, x) && atPost) weapons++;
  }
  if (weapons > 0) net(ctx).offer(site, ctx.config.weapon, weapons);
  p.weapons = 0;
  p.site = -1;
  land(ctx).giveUp(site, true);
  ctx.emit('construction/demolished', { site, kind: type });
}

const postArg = (s: MilitaryState, d: unknown): number => {
  const id = isObj(d) ? d['post'] : undefined;
  return isInt(id) && id >= 0 && id < s.posts.length && s.posts[id]!.site >= 0 ? id : -1;
};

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
    'speed',
    'planEvery',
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
  wanted: number;
  /** A watchtower with enough soldiers: the land around it is the player's. */
  holding: boolean;
  /** Units of food here and ticks it lasts the soldiers here, 0 = hungry. Left out while there is neither, or meals are off. */
  food?: { units: number; ticks: number };
  /** Hungry: dawns until the next one deserts. Left out while they are fed. */
  desertsIn?: number;
  /** While hungry: whether its network has food in store, so that only porters are missing. */
  foodInTown?: boolean;
  /** The network that supplies it, -1 if none. */
  network: number;
  /** Barracks: weapons here, and what its next recruit waits for. */
  weapons?: number;
  recruit?: { state: 'weapon' | 'settler' } | { state: 'training'; ticksLeft: number };
}

export interface MilitarySnapshot {
  enabled: boolean;
  posts: PostSnapshot[];
  soldiers: number;
  /** Soldiers on the road: col, row, id per soldier. */
  walking: Int32Array;
  towerRadius: number;
  towerHold: number;
  towerMax: number;
  barracksBeds: number;
}

function postSnapshot(s: MilitaryState, ctx: Ctx, id: number): PostSnapshot {
  const p = s.posts[id]!;
  const soldiers = here(s, id).length;
  const out: PostSnapshot = {
    id,
    type: p.type,
    site: p.site,
    col: p.col,
    row: p.row,
    built: p.built === 1,
    soldiers,
    coming: assigned(s, id) - soldiers,
    wanted: p.wanted,
    holding: p.type === 'watchtower' && soldiers >= ctx.config.towerHold,
    network: net(ctx).networkOf(p.site),
  };
  if (ctx.config.meals && (soldiers > 0 || p.food > 0)) {
    const ticks = p.fedTicks + p.food * ctx.config.mealTicks;
    out.food = { units: p.food, ticks: Math.floor(ticks / Math.max(1, soldiers)) };
    if (hungry(ctx, p, soldiers)) {
      out.desertsIn = Math.max(1, ctx.config.desertDays - p.hungryDays);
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

function snapshotOf(s: MilitaryState, ctx: Ctx): MilitarySnapshot {
  const { towerRadius, towerHold, towerMax, barracksBeds } = ctx.config;
  const walking = s.soldiers.flatMap((x) =>
    x.walk ? [x.walk.tile % s.width, Math.floor(x.walk.tile / s.width), x.id] : [],
  );
  return {
    enabled: land(ctx).enabled,
    posts: s.posts.flatMap((p, i) => (p.site >= 0 ? [postSnapshot(s, ctx, i)] : [])),
    soldiers: s.soldiers.length,
    walking: Int32Array.from(walking),
    towerRadius,
    towerHold,
    towerMax,
    barracksBeds,
  };
}

/**
 * Soldiers. A barracks turns a free settler and a weapon into a soldier, but
 * only for a reason: an empty place in a watchtower, or the soldiers it keeps
 * ready. Soldiers walk to their post by themselves. A watchtower with enough
 * of them claims the land around it (Land, from territory). They eat where they
 * are stationed; hungry ones desert one by one, which costs the weapon, the
 * settler and some reputation, and in the end the land.
 */
export const militaryModule = defineModule<MilitaryState, MilitaryConfig>({
  id: 'military',
  needs: ['time', 'world', 'network', 'workforce', 'land', 'pathfinding', 'milestones'],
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

  tick(s, ctx) {
    const plan = ctx.tick % ctx.config.planEvery === 0;
    if (
      plan &&
      !milestones(ctx).reached('military') &&
      (ctx.config.after === '' || milestones(ctx).reached(ctx.config.after))
    )
      ctx.emit('unlocks/milestone', { name: 'military' });
    if (s.posts.length === 0) return;
    for (const x of s.soldiers) if (x.walk) march(s, ctx, x);
    s.posts.forEach((p, i) => {
      if (!stands(p)) return;
      train(s, ctx, i);
      if (ctx.config.meals) feed(s, ctx, i, plan);
    });
    if (!plan) return;
    station(s, ctx);
    recruit(s, ctx);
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
    /** { post }: a soldier in a barracks is a settler again. The weapon stays there, and it keeps one fewer ready. */
    'military/dismiss'(s, d, ctx) {
      const id = postArg(s, d);
      if (id < 0 || s.posts[id]!.type !== 'barracks') return;
      const p = s.posts[id]!;
      const all = here(s, id);
      const x = all[all.length - 1];
      if (!x) return;
      s.soldiers = s.soldiers.filter((y) => y !== x);
      p.weapons++;
      p.wanted = Math.min(p.wanted, all.length - 1);
      workforce(ctx).dismiss?.(p.site, x.clothed);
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
      const p = s.posts.find((x) => x.site === site);
      if (!p || !p.built) return;
      if (good === ctx.config.weapon) {
        p.weapons += amount;
        p.weaponAsked = Math.max(0, p.weaponAsked - amount);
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
    'dismiss-soldier': {
      help: 'A soldier in a barracks becomes a settler again',
      usage: '<post>',
      command: 'military/dismiss',
      parse: (args) => (maxArgs(args, 1), { post: intArg(args, 0, 'post') }),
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
        const { enabled, posts, soldiers, walking } = snapshotOf(s, ctx);
        return { enabled, soldiers, walking: walking.length / 3, posts };
      },
    },
  },

  // Games without soldiers hash as they did before there were any.
  untouched: (s) => s.posts.length === 0,

  hash(s, h: Hasher) {
    h.i32(s.nextId).u32(s.posts.length);
    for (const p of s.posts) {
      h.string(p.type).string(p.foodOrder);
      for (const v of [p.site, p.col, p.row, p.built, p.lost, p.wanted, p.food, p.foodAsked]) h.i32(v);
      for (const v of [p.fedTicks, p.hungryDays, p.weapons, p.weaponAsked, p.recruit, p.trainLeft, p.noWay])
        h.i32(v);
    }
    h.u32(s.soldiers.length);
    for (const x of s.soldiers) {
      h.i32(x.id)
        .i32(x.post)
        .i32(x.clothed)
        .i32(x.walk ? 1 : 0);
      if (x.walk)
        h.i32(x.walk.tile).i32(x.walk.step).i32(x.walk.progress).i32(x.walk.food).bytes(x.walk.path);
    }
  },

  snapshot: (s, ctx) => snapshotOf(s, ctx),
});
