// Type-only: these interfaces are declared by their first consumer.
import type { NetworkService, WorkforceService } from '@game/production';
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
import {
  CHUNK_SIZE,
  FOOTPRINT_LAYER,
  FOOTPRINT_WALL,
  hexDistance,
  offsetSteps,
  offsetToAxial,
  type DenseLayerWriter,
} from '@game/world';

/** Map layer of land ownership: 0 = nobody's, else the owner's player number + 1. */
export const TERRITORY_LAYER = 'territory';
/** The layer value of the player's land. Other people's is above it: they hold land through `LandService.stake`. */
export const PLAYER = 1;
/** Building type of a guard tower, for build rules and `production.siteCosts`. */
const TOWER = 'guard-tower';

/** Every number is data (mods/base/mod.json `territory`). */
export interface TerritoryConfig {
  /** Off: no borders. Everyone builds anywhere, and there are no guard towers. */
  enabled: boolean;
  /** The HQ claims the land within this many tiles. */
  hqRadius: number;
  /** A manned guard tower claims the land within this many tiles. */
  towerRadius: number;
  /** Depot types that may stand on nobody's land and claim it, unguarded, within `outpostRadius` tiles. */
  outposts: string[];
  outpostRadius: number;
  /** Guards a new guard tower asks for, and the most it takes. One is enough to hold its land. */
  towerGuards: number;
  towerMaxGuards: number;
  /** Feature switch: guards eat at their tower, and porters bring the food. Hungry guards leave like hungry workers. */
  guardMeals: boolean;
  /** What they eat, first choice first, and the guard-ticks one unit lasts (keep it at `production.mealTicks`). */
  guardFood: string[];
  mealTicks: number;
  /** A placed guard tower is a construction site first ('construction/start', kind "guard-tower"). */
  construct: boolean;
  /** Buildings on lost land stand still this many days, then fall to ruin. */
  ruinDays: number;
  /** Guard towers look for missing guards, and gain or lose their land, this often, in ticks. */
  planEvery: number;
}

export const TERRITORY_DEFAULTS: TerritoryConfig = {
  enabled: true,
  hqRadius: 30,
  towerRadius: 9,
  outposts: [],
  outpostRadius: 9,
  towerGuards: 1,
  towerMaxGuards: 2,
  guardMeals: false,
  guardFood: ['bread', 'fish', 'meat', 'preserved-food'],
  mealTicks: 3_000,
  construct: false,
  ruinDays: 3,
  planEvery: 20,
};

/** The player's land, and other modules' buildings that claim some (a watchtower with its soldiers). Provided by territory. */
export interface LandService {
  /** Off: this game has no borders. */
  readonly enabled: boolean;
  /** Where the player holds land: every tile within `radius` steps of a tile. Empty in a game without borders. */
  claims(): { col: number; row: number; radius: number }[];
  /** Finished guard towers. */
  towers(): { col: number; row: number }[];
  /** The finished building on this tile, with the site `site`, holds the land within `radius` tiles. */
  hold(site: number, col: number, row: number, radius: number): void;
  /**
   * It holds its land no longer. While it stands (`gone` left out) it may win
   * the land back, so it does not fall to ruin itself.
   */
  giveUp(site: number, gone?: boolean): void;
  /** Whose land a tile is: 0 = nobody's, 1 = the player's, above that other people's. */
  ownerAt(col: number, row: number): number;
  /** Someone who is not the player (`owner` above 1) holds the land within `radius` tiles of a tile, as far as it is free. */
  stake(owner: number, col: number, row: number, radius: number): void;
  /**
   * A place that just changed hands (held or staked by its new owner already)
   * brings the land around it along: what the loser still has within `radius`
   * by other claims, as far as none of those is as near. The land of the
   * player's headquarters stays.
   */
  conquer(owner: number, col: number, row: number, radius: number): void;
  /** They hold it no longer. */
  unstake(owner: number, col: number, row: number): void;
}

declare module '@game/sim' {
  interface Services {
    land: LandService;
  }
}

/** All territory state. Guard towers are parallel arrays by tower id; ids are never reused. */
export interface TerritoryState {
  /** Whose land each tile is. */
  owner: DenseLayerWriter;
  /** Building centres and walls (World's), to find what stands on lost land. */
  footprint: { get(col: number, row: number): number };
  /** The HQ's tile, -1 before there is one. */
  hqCol: number;
  hqRow: number;
  /** The tower's site in the network, -1 once it is gone. */
  site: number[];
  col: number[];
  row: number[];
  /** 0 while it is a construction site. */
  built: number[];
  /** Guards the player wants there, and those who are. */
  wanted: number[];
  guards: number[];
  /** 1 while it holds its land. */
  holding: number[];
  /**
   * Guards' food per tower: units there, units asked for and not yet here,
   * and guard-ticks until the next one is eaten. Absent until a guard first eats.
   */
  food?: number[];
  foodAsked?: number[];
  fedTicks?: number[];
  /** The good each tower ordered last. */
  foodOrder?: string[];
  /** Trading posts founding parties set up, each with its depot's site: they hold their land while they stand. Absent until the first. */
  outposts?: { site: number; col: number; row: number }[];
  /** Other modules' buildings that hold land, or did and still stand. Absent until the first. */
  forts?: { site: number; col: number; row: number; radius: number; holding: number }[];
  /** Where other people hold land, in the order they came to. Absent until the first. */
  stakes?: { owner: number; col: number; row: number; radius: number }[];
  /**
   * Buildings on lost land, in the order lost: tile, the time of day it was
   * lost and the dawns since.
   */
  lostCol: number[];
  lostRow: number[];
  lostAt: number[];
  lostDawns: number[];
}

type Ctx = ModuleContext<TerritoryConfig>;

const net = (ctx: Ctx): NetworkService => ctx.service('network');
const workforce = (ctx: Ctx): WorkforceService => ctx.service('workforce');

const alive = (s: TerritoryState, p: unknown): p is number =>
  isInt(p) && p >= 0 && p < s.site.length && s.site[p]! >= 0;
const isCentre = (v: number) => v > 0 && v !== FOOTPRINT_WALL;

function within(col: number, row: number, col2: number, row2: number, radius: number): boolean {
  return hexDistance(offsetToAxial(col, row), offsetToAxial(col2, row2)) <= radius;
}

/** Calls `each` for every tile on the map within `radius` of a tile, by row and column. */
function eachWithin(
  ctx: Ctx,
  col: number,
  row: number,
  radius: number,
  each: (c: number, r: number) => void,
): void {
  const { layers } = ctx.service('world');
  for (let r = row - radius; r <= row + radius; r++)
    for (let c = col - radius; c <= col + radius; c++)
      if (layers.inBounds(c, r) && within(col, row, c, r, radius)) each(c, r);
}

/** Does the HQ, an outpost or a tower holding its land claim this tile? */
function claimed(s: TerritoryState, ctx: Ctx, col: number, row: number): boolean {
  if (s.hqCol >= 0 && within(col, row, s.hqCol, s.hqRow, ctx.config.hqRadius)) return true;
  for (const o of s.outposts ?? []) if (within(col, row, o.col, o.row, ctx.config.outpostRadius)) return true;
  for (const f of s.forts ?? []) if (f.holding && within(col, row, f.col, f.row, f.radius)) return true;
  for (let p = 0; p < s.site.length; p++)
    if (s.holding[p] && within(col, row, s.col[p]!, s.row[p]!, ctx.config.towerRadius)) return true;
  return false;
}

/** Whose a tile is once one of its owner's claims is gone: still theirs under another, else whoever else claims it. */
function heir(s: TerritoryState, ctx: Ctx, col: number, row: number, owner: number): number {
  const stakes = s.stakes?.filter((x) => within(col, row, x.col, x.row, x.radius)) ?? [];
  if (stakes.some((x) => x.owner === owner)) return owner;
  if (claimed(s, ctx, col, row)) return PLAYER;
  return stakes[0]?.owner ?? 0;
}

/** Take what nobody owns yet within `radius`: the first claim on a tile keeps it. */
function claim(s: TerritoryState, ctx: Ctx, col: number, row: number, radius: number, owner = PLAYER): void {
  landChanged(s);
  eachWithin(ctx, col, row, radius, (c, r) => {
    if (s.owner.get(c, r) === 0) s.owner.set(c, r, owner);
  });
  if (owner === PLAYER) regain(s, ctx);
}

/** Buildings on lost land that is the player's again go on. */
function regain(s: TerritoryState, ctx: Ctx): void {
  for (let i = s.lostCol.length - 1; i >= 0; i--) {
    const at = { col: s.lostCol[i]!, row: s.lostRow[i]! };
    if (s.owner.get(at.col, at.row) !== PLAYER) continue;
    forgetLost(s, i);
    ctx.emit('territory/regained', at);
  }
}

/** A tile is no longer the player's: what they have there stops. */
function lose(s: TerritoryState, ctx: Ctx, col: number, row: number): void {
  if (!isCentre(s.footprint.get(col, row))) return;
  // A finished tower can always be manned again: it stays, and wins its land back.
  if (s.site.some((site, p) => site >= 0 && s.built[p] && s.col[p] === col && s.row[p] === row)) return;
  if (s.forts?.some((f) => f.col === col && f.row === row)) return;
  s.lostCol.push(col);
  s.lostRow.push(row);
  s.lostAt.push(ctx.service('time').date().tickOfDay);
  s.lostDawns.push(0);
  ctx.emit('territory/lost', { col, row });
}

/** A tower no longer holds land: the tiles no other claim covers are nobody's, and what the player has there stops. */
function release(
  s: TerritoryState,
  ctx: Ctx,
  col: number,
  row: number,
  radius: number,
  owner = PLAYER,
): void {
  landChanged(s);
  eachWithin(ctx, col, row, radius, (c, r) => {
    if (s.owner.get(c, r) !== owner) return;
    const next = heir(s, ctx, c, r, owner);
    if (next === owner) return;
    s.owner.set(c, r, next);
    if (owner === PLAYER) lose(s, ctx, c, r);
  });
  if (owner !== PLAYER) regain(s, ctx);
}

/** The land around a place that was taken goes to its new owner (see LandService.conquer). */
function conquer(s: TerritoryState, ctx: Ctx, owner: number, col: number, row: number, radius: number): void {
  landChanged(s);
  const mine = claimsOf(s, ctx);
  const others = s.stakes ?? [];
  const far = (a: { col: number; row: number }, c: number, r: number) =>
    hexDistance(offsetToAxial(a.col, a.row), offsetToAxial(c, r));
  eachWithin(ctx, col, row, radius, (c, r) => {
    const was = s.owner.get(c, r);
    if (was === 0 || was === owner) return;
    const claims = was === PLAYER ? mine : others.filter((x) => x.owner === was);
    const near = far({ col, row }, c, r);
    // The first of the player's claims is the headquarters'.
    const safe = (x: (typeof claims)[number], i: number) =>
      was === PLAYER && i === 0 ? x.radius : Math.min(x.radius, near);
    if (claims.some((x, i) => far(x, c, r) <= safe(x, i))) return;
    s.owner.set(c, r, owner);
    if (was === PLAYER) lose(s, ctx, c, r);
  });
  if (owner === PLAYER) regain(s, ctx);
}

/** The land's outline per owner, worked out from who owns each tile. View only, so it is kept outside the state. */
const outlines = new WeakMap<TerritoryState, TerritorySnapshot['borders']>();
const landChanged = (s: TerritoryState) => outlines.delete(s);

/** Every side of an owned tile with someone else's (or nobody's) land beyond it. */
function bordersOf(s: TerritoryState, ctx: Ctx): TerritorySnapshot['borders'] {
  let out = outlines.get(s);
  if (!out) {
    const edges = new Map<number, number[]>();
    const { size, layers } = ctx.service('world');
    for (let i = 0; i < size.widthChunks * size.heightChunks; i++) {
      const chunk = s.owner.chunk(i);
      if (!chunk) continue;
      const col0 = (i % size.widthChunks) * CHUNK_SIZE;
      const row0 = Math.floor(i / size.widthChunks) * CHUNK_SIZE;
      chunk.forEach((owner, k) => {
        if (owner === 0) return;
        const col = col0 + (k % CHUNK_SIZE);
        const row = row0 + Math.floor(k / CHUNK_SIZE);
        offsetSteps(row).forEach(([dc, dr], dir) => {
          const on = layers.inBounds(col + dc, row + dr);
          if (on && s.owner.get(col + dc, row + dr) === owner) return;
          const list = edges.get(owner);
          if (list) list.push(col, row, dir);
          else edges.set(owner, [col, row, dir]);
        });
      });
    }
    out = [...edges.keys()]
      .sort((a, b) => a - b)
      .map((owner) => ({ owner, edges: Int32Array.from(edges.get(owner)!) }));
    outlines.set(s, out);
  }
  // Copies: the snapshot's arrays are handed over to the page.
  return out.map((b) => ({ owner: b.owner, edges: b.edges.slice() }));
}

function forgetLost(s: TerritoryState, i: number): void {
  for (const list of [s.lostCol, s.lostRow, s.lostAt, s.lostDawns]) list.splice(i, 1);
}

/** Whole days since a building's land was lost. */
const daysLost = (s: TerritoryState, i: number, tickOfDay: number) =>
  s.lostDawns[i]! - (tickOfDay < s.lostAt[i]! ? 1 : 0);

/** Buildings that stood on lost land too long go. */
function ruin(s: TerritoryState, ctx: Ctx): void {
  if (s.lostCol.length === 0) return;
  const { tickOfDay } = ctx.service('time').date();
  for (let i = 0; i < s.lostCol.length;) {
    if (daysLost(s, i, tickOfDay) < ctx.config.ruinDays) {
      i++;
      continue;
    }
    const at = { col: s.lostCol[i]!, row: s.lostRow[i]! };
    forgetLost(s, i);
    ctx.emit('territory/ruined', at);
  }
}

/** Man a tower up to what the player wants, then let it gain or lose its land. */
function man(s: TerritoryState, ctx: Ctx, p: number): void {
  const site = s.site[p]!;
  const short = s.wanted[p]! - s.guards[p]!;
  // Nobody joins guards who starve. Once those have left, the next one starts afresh.
  const starving = ctx.config.guardMeals && s.guards[p]! > 0 && (s.fedTicks?.[p] ?? 1) <= 0;
  if (short > 0 && !starving) s.guards[p]! += workforce(ctx).claim(site, short);
  else if (short < 0) {
    workforce(ctx).release(site, -short);
    s.guards[p] = s.wanted[p]!;
  }
  const holds = s.guards[p]! > 0 ? 1 : 0;
  if (holds === s.holding[p]) return;
  s.holding[p] = holds;
  if (holds) claim(s, ctx, s.col[p]!, s.row[p]!, ctx.config.towerRadius);
  else release(s, ctx, s.col[p]!, s.row[p]!, ctx.config.towerRadius);
}

/** A tick's food for a tower's guards. `ask`: also order what they need for the days ahead. */
function feedGuards(s: TerritoryState, ctx: Ctx, p: number, ask: boolean): void {
  const food = (s.food ??= []);
  const asked = (s.foodAsked ??= []);
  const fed = (s.fedTicks ??= []);
  const order = (s.foodOrder ??= []);
  while (order.length < s.site.length) order.push('');
  while (food.length < s.site.length) {
    food.push(0);
    asked.push(0);
    fed.push(0);
  }
  const site = s.site[p]!;
  const guards = s.guards[p]!;
  const was = fed[p]! <= 0;
  if (guards > 0) {
    if (ask) {
      workforce(ctx).feedsWorkers?.(site);
      const network = net(ctx).networkOf(site);
      const { guardFood } = ctx.config;
      const inStock = guardFood.find((g) => net(ctx).stock(network, g) > 0);
      // What they wait for is out, and something else they eat is not: order that instead.
      const last = order[p]!;
      if (asked[p]! > 0 && inStock !== undefined && net(ctx).stock(network, last) <= 0)
        asked[p]! -= net(ctx).withdraw?.(site, last, asked[p]!) ?? 0;
      const short = guards - food[p]! - asked[p]!;
      const good = inStock ?? guardFood[0];
      if (short > 0 && good) {
        net(ctx).request(site, good, short);
        asked[p]! += short;
        order[p] = good;
      }
    }
    fed[p]! -= guards;
    while (fed[p]! <= 0 && food[p]! > 0) {
      food[p]!--;
      fed[p]! += ctx.config.mealTicks;
    }
    if (fed[p]! < 0) fed[p] = 0;
  }
  const hungry = guards > 0 && fed[p]! <= 0;
  if (hungry) ctx.emit('workforce/hungry', { site, hungry });
  else if (was) ctx.emit('workforce/hungry', { site, hungry: false });
}

function place(s: TerritoryState, ctx: Ctx, col: number, row: number, rotation?: number): void {
  const site = net(ctx).addSite(col, row, rotation);
  s.site.push(site);
  s.col.push(col);
  s.row.push(row);
  s.built.push(ctx.config.construct ? 0 : 1);
  s.wanted.push(ctx.config.towerGuards);
  s.guards.push(0);
  s.holding.push(0);
  if (ctx.config.construct) ctx.emit('construction/start', { site, kind: TOWER, col, row });
}

/** A finished tower is torn down: its guards go home and its land is given up. */
/** A tower goes. Wrecked, it leaves nothing. */
function remove(s: TerritoryState, ctx: Ctx, p: number, wrecked = false): void {
  if (!s.built[p]) return;
  const site = s.site[p]!;
  workforce(ctx).release(site, s.guards[p]!);
  const held = s.holding[p]!;
  s.guards[p] = 0;
  s.holding[p] = 0;
  if (held) release(s, ctx, s.col[p]!, s.row[p]!, ctx.config.towerRadius);
  s.site[p] = -1;
  if (wrecked) net(ctx).removeSite(site);
  else ctx.emit('construction/demolished', { site, kind: TOWER });
}

function validate(cfg: TerritoryConfig): void {
  for (const key of [
    'hqRadius',
    'towerRadius',
    'outpostRadius',
    'towerMaxGuards',
    'planEvery',
    'ruinDays',
  ] as const)
    if (!isInt(cfg[key]) || cfg[key] < 1) throw new Error(`territory: ${key} must be 1 or more`);
  if (!isInt(cfg.towerGuards) || cfg.towerGuards < 0 || cfg.towerGuards > cfg.towerMaxGuards)
    throw new Error('territory: towerGuards must be 0..towerMaxGuards');
}

export interface GuardTowerSnapshot {
  id: number;
  site: number;
  col: number;
  row: number;
  built: boolean;
  guards: number;
  wanted: number;
  /** It has a guard, so the land around it is the player's. */
  holding: boolean;
  /** Its guards have nothing to eat. Left out while they do. */
  hungry?: true;
  /** The network it gets guards from, -1 if none. */
  network: number;
}

export interface TerritorySnapshot {
  enabled: boolean;
  /** Where land is claimed: the HQ first, then the outposts, then watchtowers and guard towers that hold theirs. */
  claims: { col: number; row: number; radius: number }[];
  /** The outline of each owner's land (1 = the player): tile and side (as `offsetSteps`) of every edge, three numbers each. */
  borders: { owner: number; edges: Int32Array }[];
  towers: GuardTowerSnapshot[];
  /** Buildings on lost land, and the days (rounded up) before they fall to ruin. */
  lost: { col: number; row: number; daysLeft: number }[];
  hqRadius: number;
  outpostRadius: number;
  towerRadius: number;
  towerMaxGuards: number;
}

/** Where land is claimed, in the snapshot's order. */
function claimsOf(s: TerritoryState, ctx: Ctx): TerritorySnapshot['claims'] {
  const { hqRadius, outpostRadius, towerRadius } = ctx.config;
  const claims = s.hqCol >= 0 ? [{ col: s.hqCol, row: s.hqRow, radius: hqRadius }] : [];
  for (const o of s.outposts ?? []) claims.push({ col: o.col, row: o.row, radius: outpostRadius });
  for (const f of s.forts ?? []) if (f.holding) claims.push({ col: f.col, row: f.row, radius: f.radius });
  for (let p = 0; p < s.site.length; p++)
    if (s.site[p]! >= 0 && s.holding[p]) claims.push({ col: s.col[p]!, row: s.row[p]!, radius: towerRadius });
  return claims;
}

function snapshotOf(s: TerritoryState, ctx: Ctx): TerritorySnapshot {
  const { hqRadius, outpostRadius, towerRadius, towerMaxGuards, ruinDays, enabled } = ctx.config;
  const claims = claimsOf(s, ctx);
  const towers: GuardTowerSnapshot[] = [];
  for (let p = 0; p < s.site.length; p++) {
    if (s.site[p]! < 0) continue;
    towers.push({
      id: p,
      site: s.site[p]!,
      col: s.col[p]!,
      row: s.row[p]!,
      built: s.built[p] === 1,
      guards: s.guards[p]!,
      wanted: s.wanted[p]!,
      holding: s.holding[p] === 1,
      network: net(ctx).networkOf(s.site[p]!),
      ...(ctx.config.guardMeals && s.guards[p]! > 0 && (s.fedTicks?.[p] ?? 0) <= 0 ? { hungry: true } : {}),
    });
  }
  const tickOfDay = s.lostCol.length > 0 ? ctx.service('time').date().tickOfDay : 0;
  const lost = s.lostCol.map((col, i) => ({
    col,
    row: s.lostRow[i]!,
    daysLeft: Math.max(1, ruinDays - daysLost(s, i, tickOfDay)),
  }));
  return {
    enabled,
    claims,
    borders: bordersOf(s, ctx),
    towers,
    lost,
    hqRadius,
    outpostRadius,
    towerRadius,
    towerMaxGuards,
  };
}

/**
 * Whose land is whose. The HQ claims the land around it, and so does every
 * trading post founded far away and every guard tower with a guard in it; the first claim on a tile keeps it. Players
 * build only on their own land (walking, trails, surveys and work areas go
 * anywhere). When a tower is torn down or its last guard leaves, its land is
 * nobody's again: buildings there stop ('territory/lost'), go on if the land is
 * won back ('territory/regained'), and fall to ruin after some days
 * ('territory/ruined'). Paved roads are left alone: they run between depots,
 * which stand on own land.
 */
export const territoryModule = defineModule<TerritoryState, TerritoryConfig>({
  id: 'territory',
  needs: ['time', 'world', 'network', 'workforce'],
  provides: ['land'],
  defaults: TERRITORY_DEFAULTS,

  init(ctx) {
    validate(ctx.config);
    const world = ctx.service('world');
    const s: TerritoryState = {
      owner: world.layers.registerDense({
        id: TERRITORY_LAYER,
        type: 'u8',
        owner: 'territory',
        shown: true,
        unhashedWhileEmpty: true,
      }),
      footprint: world.layers.denseLayer(FOOTPRINT_LAYER),
      hqCol: -1,
      hqRow: -1,
      site: [],
      col: [],
      row: [],
      built: [],
      wanted: [],
      guards: [],
      holding: [],
      lostCol: [],
      lostRow: [],
      lostAt: [],
      lostDawns: [],
    };
    world.addBuildVeto({
      id: 'territory/own-land',
      // Before the depot-area rule: land comes first, then a depot on it.
      priority: 90,
      check(col, row, kind, type) {
        if (!ctx.config.enabled) return type === TOWER ? 'no-borders' : null;
        // Nobody owns anything before the HQ stands; other rules have their say then.
        if (kind === 'hq' || s.hqCol < 0) return null;
        const owner = s.owner.get(col, row);
        if (owner === PLAYER) return null;
        // A founding party settles on land nobody owns.
        if (owner !== 0) return 'their-land';
        const settles = kind === 'depot' && ctx.config.outposts.includes(type ?? '');
        return settles ? null : 'not-your-land';
      },
    });
    return s;
  },

  provide: (s, ctx) => ({
    land: {
      claims: () => claimsOf(s, ctx),
      towers: () =>
        s.site.flatMap((site, p) => (site >= 0 && s.built[p] ? [{ col: s.col[p]!, row: s.row[p]! }] : [])),
      enabled: ctx.config.enabled,
      hold(site, col, row, radius) {
        let f = s.forts?.find((x) => x.site === site);
        if (!f) (s.forts ??= []).push((f = { site, col, row, radius, holding: 0 }));
        if (f.holding) return;
        f.holding = 1;
        claim(s, ctx, col, row, radius);
      },
      giveUp(site, gone) {
        const f = s.forts?.find((x) => x.site === site);
        if (!f) return;
        if (gone) s.forts = s.forts!.filter((x) => x !== f);
        if (!f.holding) return;
        f.holding = 0;
        release(s, ctx, f.col, f.row, f.radius);
      },
      ownerAt: (col, row) => (ctx.service('world').layers.inBounds(col, row) ? s.owner.get(col, row) : 0),
      stake(owner, col, row, radius) {
        if (owner <= PLAYER) throw new Error('land: only others stake land');
        (s.stakes ??= []).push({ owner, col, row, radius });
        claim(s, ctx, col, row, radius, owner);
      },
      conquer: (owner, col, row, radius) => conquer(s, ctx, owner, col, row, radius),
      unstake(owner, col, row) {
        const x = s.stakes?.find((o) => o.owner === owner && o.col === col && o.row === row);
        if (!x) return;
        s.stakes = s.stakes!.filter((o) => o !== x);
        release(s, ctx, col, row, x.radius, owner);
      },
    } satisfies LandService,
  }),

  tick(s, ctx) {
    const plan = ctx.tick % ctx.config.planEvery === 0;
    for (let p = 0; p < s.site.length; p++) {
      if (s.site[p]! < 0 || !s.built[p]) continue;
      // A tower without its first guard asks every tick, before the workplaces do
      // (see createGameSim): land comes before one more pair of hands.
      if (plan || (s.guards[p] === 0 && s.wanted[p]! > 0)) man(s, ctx, p);
      if (ctx.config.guardMeals) feedGuards(s, ctx, p, plan);
    }
    if (plan) ruin(s, ctx);
  },

  commands: {
    /** { col, row, rotation? }: a guard tower, on own land and inside a depot's area. */
    'territory/placeTower'(s, d, ctx) {
      if (!isObj(d) || !isInt(d['col']) || !isInt(d['row'])) return;
      const rotation = rotationOf(d);
      if (rotation === null) return;
      if (ctx.service('world').permitBuild(d['col'], d['row'], 'building', TOWER, rotation))
        place(s, ctx, d['col'], d['row'], rotation);
    },
    /** { tower }: tear a finished guard tower down. Its land is given up. */
    'territory/removeTower'(s, d, ctx) {
      if (isObj(d) && alive(s, d['tower'])) remove(s, ctx, d['tower']);
    },
    /** { tower, count }: guards wanted, 0 to towerMaxGuards. With none, its land is given up. */
    'territory/setGuards'(s, d, ctx) {
      if (!isObj(d) || !alive(s, d['tower']) || !isInt(d['count'])) return;
      s.wanted[d['tower']] = Math.max(0, Math.min(d['count'], ctx.config.towerMaxGuards));
    },
  },

  on: {
    'settlement/founded'(s, { col, row }, ctx) {
      if (!ctx.config.enabled || s.hqCol >= 0) return;
      s.hqCol = col;
      s.hqRow = row;
      claim(s, ctx, col, row, ctx.config.hqRadius);
    },
    'trade/founded'(s, { site, col, row }, ctx) {
      if (!ctx.config.enabled) return;
      (s.outposts ??= []).push({ site, col, row });
      claim(s, ctx, col, row, ctx.config.outpostRadius);
    },
    'network/depotRemoved'(s, { site }, ctx) {
      const o = s.outposts?.find((x) => x.site === site);
      if (!o) return;
      s.outposts = s.outposts!.filter((x) => x !== o);
      release(s, ctx, o.col, o.row, ctx.config.outpostRadius);
    },
    'construction/finished'(s, { site }) {
      const p = s.site.indexOf(site);
      if (p >= 0) s.built[p] = 1;
    },
    'network/delivered'(s, { site, good, amount }, ctx) {
      const p = s.site.indexOf(site);
      if (p < 0 || !s.built[p] || !s.food || !ctx.config.guardFood.includes(good)) return;
      s.food[p]! += amount;
      s.foodAsked![p] = Math.max(0, s.foodAsked![p]! - amount);
      ctx.emit('workforce/ate', { network: net(ctx).networkOf(site), good, amount });
    },
    'construction/cancel'(s, { site }) {
      const p = s.site.indexOf(site);
      if (p >= 0 && !s.built[p]) s.site[p] = -1;
    },
    'workforce/leave'(s, { site, count }, ctx) {
      const p = s.site.indexOf(site);
      // Still building: production counts its builders.
      if (p < 0 || !s.built[p]) return;
      s.guards[p] = Math.max(0, s.guards[p]! - count);
      // The hunger goes with the last one: whoever comes next was not hungry.
      if (ctx.config.guardMeals && s.guards[p] === 0) ctx.emit('workforce/hungry', { site, hungry: false });
    },
    'world/footprint'(s, { col, row, occupied }) {
      if (occupied) return;
      const i = s.lostCol.findIndex((c, k) => c === col && s.lostRow[k] === row);
      if (i >= 0) forgetLost(s, i);
    },
    'raiders/wrecked'(s, { col, row }, ctx) {
      const p = s.site.findIndex((site, i) => site >= 0 && s.col[i] === col && s.row[i] === row);
      if (p >= 0) remove(s, ctx, p, true);
    },
    'land/taken'(s, { col, row }, ctx) {
      const p = s.site.findIndex((site, i) => site >= 0 && s.col[i] === col && s.row[i] === row);
      if (p >= 0) remove(s, ctx, p, true);
    },
    'time/dayStarted'(s) {
      for (let i = 0; i < s.lostDawns.length; i++) s.lostDawns[i]!++;
    },
  },

  console: {
    'guard-tower': {
      help: 'Place a guard tower: with a guard in it, the land around it is yours to build on',
      usage: '<col> <row> [rotation 0..5]',
      command: 'territory/placeTower',
      parse: placeArgs,
    },
    'remove-guard-tower': {
      help: 'Tear a guard tower down. Its land is given up: buildings there stop, then fall to ruin',
      usage: '<tower>',
      command: 'territory/removeTower',
      parse: (args) => (maxArgs(args, 1), { tower: intArg(args, 0, 'tower') }),
    },
    guards: {
      help: 'Set how many guards a guard tower wants (0 gives up its land)',
      usage: '<tower> <count>',
      command: 'territory/setGuards',
      parse: (args) => (
        maxArgs(args, 2),
        { tower: intArg(args, 0, 'tower'), count: intArg(args, 1, 'count') }
      ),
    },
  },

  queries: {
    territory: {
      help: 'Your land: tiles owned, guard towers with their guards, buildings on lost land',
      stat: true,
      run(s, args, ctx) {
        maxArgs(args, 0);
        const { enabled, towers, lost } = snapshotOf(s, ctx);
        const { size } = ctx.service('world');
        let tiles = 0;
        for (let c = 0; c < size.widthChunks * size.heightChunks; c++)
          for (const v of s.owner.chunk(c) ?? []) if (v === PLAYER) tiles++;
        return { enabled, tiles, towers, lost };
      },
    },
    'tile-owner': {
      help: "Whose land a tile is: 0 = nobody's, 1 = yours, 2 = the neighbours'",
      usage: '<col> <row>',
      run(s, args, ctx) {
        maxArgs(args, 2);
        const col = intArg(args, 0, 'col');
        const row = intArg(args, 1, 'row');
        if (!ctx.service('world').layers.inBounds(col, row))
          throw new Error(`Tile ${col},${row} is off the map`);
        return { col, row, owner: s.owner.get(col, row) };
      },
    },
  },

  // Games without borders hash as they did before there were any.
  untouched: (s) => s.hqCol < 0 && s.site.length === 0,

  hash(s: TerritoryState, h: Hasher) {
    h.i32(s.hqCol).i32(s.hqRow);
    for (const list of [
      s.site,
      s.col,
      s.row,
      s.built,
      s.wanted,
      s.guards,
      s.holding,
      s.lostCol,
      s.lostRow,
      s.lostAt,
      s.lostDawns,
    ]) {
      h.u32(list.length);
      for (const v of list) h.i32(v);
    }
    // Only games where guards eat.
    if (s.food) {
      h.string('guardFood');
      for (const list of [s.food, s.foodAsked!, s.fedTicks!]) for (const v of list) h.i32(v);
      for (const good of s.foodOrder ?? []) h.string(good);
    }
    // Only games with a trading post far from home.
    if (s.outposts) {
      h.string('outposts').u32(s.outposts.length);
      for (const o of s.outposts) h.i32(o.site).i32(o.col).i32(o.row);
    }
    // Only games with a watchtower that has held land.
    if (s.forts) {
      h.string('forts').u32(s.forts.length);
      for (const f of s.forts) h.i32(f.site).i32(f.col).i32(f.row).i32(f.radius).i32(f.holding);
    }
    // Only games where other people have held land.
    if (s.stakes) {
      h.string('stakes').u32(s.stakes.length);
      for (const x of s.stakes) h.i32(x.owner).i32(x.col).i32(x.row).i32(x.radius);
    }
  },

  snapshot: (s, ctx) => snapshotOf(s, ctx),
});
