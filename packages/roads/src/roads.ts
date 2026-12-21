import type { PathfindingService } from '@game/pathfinding';
// Type-only: declared by production, their first consumer.
import type { NetworkService, WorkforceService } from '@game/production';
import { defineModule, intArg, isInt, isObj, maxArgs, type ModuleContext } from '@game/sim';
import { chunkIndex, FOOTPRINT_LAYER, type DenseLayerReader, type DenseLayerWriter } from '@game/world';
import { checkConfig, ROADS_DEFAULTS, type RoadsConfig, type Surface } from './config';
import './interfaces';

/** All roads, finished and being paved, as parallel arrays by road id. */
export interface RoadsState {
  width: number;
  /** 1 = there, 0 = lifted or cancelled before its first tile. */
  alive: number[];
  from: number[];
  to: number[];
  /** Index into `surfaces`. */
  surface: number[];
  /** Every tile of the way, start to end, other roads' tiles included. */
  route: number[][];
  /** Tiles this road paved itself (and paid for). */
  own: number[][];
  /** Tiles still to pave, in order. Empty = finished. */
  todo: number[][];
  /** Where its goods are brought, -1 = nowhere (finished). */
  site: number[];
  /** Per good of the surface's cost: units on hand, and units asked for that have not come yet. */
  have: number[][];
  asked: number[][];
  builders: number[];
  /** Work done on the next tile, in ticks × percent of full speed. */
  work: number[];
  road: DenseLayerWriter;
}

type Ctx = ModuleContext<RoadsConfig>;

const net = (ctx: Ctx): NetworkService => ctx.service('network');
const workforce = (ctx: Ctx): WorkforceService => ctx.service('workforce');
const pathfinding = (ctx: Ctx): PathfindingService => ctx.service('pathfinding');
const surfaceOf = (s: RoadsState, ctx: Ctx, r: number): Surface => ctx.config.surfaces[s.surface[r]!]!;
const colOf = (s: RoadsState, tile: number): number => tile % s.width;
const rowOf = (s: RoadsState, tile: number): number => Math.floor(tile / s.width);
const roadAt = (s: RoadsState, tile: number): number => s.road.get(colOf(s, tile), rowOf(s, tile));
const isRoad = (s: RoadsState, r: unknown): r is number => isInt(r) && s.alive[r] === 1;

/** Set or clear road tiles, and let pathfinding and whoever keeps routes know. */
function setRoad(s: RoadsState, ctx: Ctx, tiles: readonly number[], value: number): void {
  const { size } = ctx.service('world').layers;
  const chunks = new Set<number>();
  for (const t of tiles) {
    if (roadAt(s, t) === value) continue;
    s.road.set(colOf(s, t), rowOf(s, t), value);
    chunks.add(chunkIndex(size, colOf(s, t), rowOf(s, t)));
  }
  if (chunks.size === 0) return;
  const sorted = [...chunks].sort((a, b) => a - b);
  for (const c of sorted) pathfinding(ctx).invalidate(c);
  ctx.emit('paths/changed', { chunks: sorted });
}

const isLocked = (ctx: Ctx): boolean =>
  ctx.config.milestone !== '' && !ctx.service('milestones').reached(ctx.config.milestone);

/** Why a link can't be paved now, for the player; or what paving it would take. */
type Plan =
  | { ok: false; why: 'locked' | 'no-route' | 'being-paved' | 'paved' | 'not-worn' }
  | { ok: true; route: number[]; todo: number[] };

/** Terrain ids never paved, looked up once per check. */
function pavable(ctx: Ctx): (col: number, row: number) => boolean {
  const world = ctx.service('world');
  const terrain = world.layers.denseLayer('terrain');
  const footprint = world.layers.denseLayer(FOOTPRINT_LAYER);
  const never = new Set(ctx.config.neverOn.map((t) => world.terrainId(t)));
  return (col, row) => footprint.get(col, row) === 0 && !never.has(terrain.get(col, row));
}

function wornShare(s: RoadsState, ctx: Ctx, tiles: readonly number[]): number {
  if (tiles.length === 0) return 0;
  const band: DenseLayerReader = ctx.service('world').layers.denseLayer('path-band');
  const bands = ctx.service('relays').bands;
  let worn = 0;
  for (const t of tiles) {
    const v = band.get(colOf(s, t), rowOf(s, t));
    // Muddy tiles hold their band plus the number of bands.
    if (roadAt(s, t) > 0 || (v >= bands ? v - bands : v) >= ctx.config.wornBand) worn++;
  }
  return Math.floor((worn * 100) / tiles.length);
}

function planFor(s: RoadsState, ctx: Ctx, from: number, to: number, surface: number): Plan {
  const { surfaces, wornPercent } = ctx.config;
  if (!surfaces[surface] || isLocked(ctx)) return { ok: false, why: 'locked' };
  const same = (r: number) =>
    (s.from[r] === from && s.to[r] === to) || (s.from[r] === to && s.to[r] === from);
  if (s.alive.some((a, r) => a === 1 && s.todo[r]!.length > 0 && same(r)))
    return { ok: false, why: 'being-paved' };
  const way = ctx.service('relays').route(from, to);
  if (!way) return { ok: false, why: 'no-route' };
  const can = pavable(ctx);
  const route = way.tiles.filter((t) => can(colOf(s, t), rowOf(s, t)));
  // Tiles another road is about to pave are paid for by that one.
  const taken = new Set(s.todo.flat());
  const todo = route.filter((t) => roadAt(s, t) !== surface + 1 && !taken.has(t));
  if (todo.length === 0) return { ok: false, why: route.length === 0 ? 'no-route' : 'paved' };
  if (wornShare(s, ctx, route) < wornPercent) return { ok: false, why: 'not-worn' };
  return { ok: true, route, todo };
}

/** Bring the road's goods to its first unpaved tile. */
function openSite(s: RoadsState, ctx: Ctx, r: number): void {
  const t = s.todo[r]![0]!;
  s.site[r] = ctx.service('relays').openSite(colOf(s, t), rowOf(s, t));
  s.asked[r] = s.asked[r]!.map(() => 0);
}

/** Send the builders home and close the site; goods on hand go back out as a pile. */
function closeSite(s: RoadsState, ctx: Ctx, r: number): void {
  const site = s.site[r]!;
  if (site < 0) return;
  sendHome(s, ctx, r);
  surfaceOf(s, ctx, r).cost.forEach((c, i) => {
    if (s.have[r]![i]! > 0) net(ctx).offer(site, c.good, s.have[r]![i]!);
  });
  leave(ctx, site);
  s.site[r] = -1;
  s.have[r] = s.have[r]!.map(() => 0);
  s.asked[r] = s.asked[r]!.map(() => 0);
  s.work[r] = 0;
}

function sendHome(s: RoadsState, ctx: Ctx, r: number): void {
  if (s.builders[r]! === 0) return;
  const w = workforce(ctx);
  if (w.releaseBuilders) w.releaseBuilders(s.site[r]!, s.builders[r]!);
  else w.release(s.site[r]!, s.builders[r]!);
  s.builders[r] = 0;
}

/** Done with a site; a pile on it stays until porters have carried it off. */
function leave(ctx: Ctx, site: number): void {
  const n = net(ctx);
  if (n.abandon) n.abandon(site);
  else n.removeSite(site);
}

function pave(s: RoadsState, ctx: Ctx, from: number, to: number, surface: number): void {
  const plan = planFor(s, ctx, from, to, surface);
  if (!plan.ok) return;
  const zeros = ctx.config.surfaces[surface]!.cost.map(() => 0);
  s.alive.push(1);
  s.from.push(from);
  s.to.push(to);
  s.surface.push(surface);
  s.route.push(plan.route);
  s.own.push([]);
  s.todo.push(plan.todo);
  s.site.push(-1);
  s.have.push([...zeros]);
  s.asked.push([...zeros]);
  s.builders.push(0);
  s.work.push(0);
  openSite(s, ctx, s.alive.length - 1);
}

/** Stop paving. The tiles done stay a road; with none done, the road is gone. */
function cancel(s: RoadsState, ctx: Ctx, r: number): void {
  if (s.todo[r]!.length === 0) return;
  closeSite(s, ctx, r);
  s.todo[r] = [];
  if (s.own[r]!.length === 0) s.alive[r] = 0;
}

/** Take a road up. Tiles another road also runs over stay, and pass to that road. */
function lift(s: RoadsState, ctx: Ctx, r: number): void {
  cancel(s, ctx, r);
  if (!s.alive[r]) return;
  s.alive[r] = 0;
  const gone: number[] = [];
  for (const t of s.own[r]!) {
    const heir = s.alive.findIndex((a, o) => a === 1 && s.route[o]!.includes(t));
    if (heir >= 0) s.own[heir]!.push(t);
    else gone.push(t);
  }
  if (gone.length === 0) return;
  setRoad(s, ctx, gone, 0);
  const site = ctx.service('relays').openSite(colOf(s, gone[0]!), rowOf(s, gone[0]!));
  // Goods no porter would ever fetch are lost.
  if (net(ctx).networkOf(site) >= 0)
    for (const c of surfaceOf(s, ctx, r).cost) {
      const n = Math.floor((gone.length * c.amount * ctx.config.refundPercent) / 100);
      if (n > 0) net(ctx).offer(site, c.good, n);
    }
  leave(ctx, site);
}

/** Ask for goods no other site waits for, a few at a time, so buildings always come first. */
function order(s: RoadsState, ctx: Ctx, r: number, network: number): void {
  surfaceOf(s, ctx, r).cost.forEach((c, i) => {
    const asked = s.asked[r]![i]!;
    const need = s.todo[r]!.length * c.amount - s.have[r]![i]! - asked;
    const others = Math.max(0, (net(ctx).open?.(network, c.good) ?? 0) - asked);
    const k = Math.min(need, ctx.config.batch - asked, net(ctx).stock(network, c.good) - others);
    if (k <= 0) return;
    net(ctx).request(s.site[r]!, c.good, k);
    s.asked[r]![i]! += k;
  });
}

function work(s: RoadsState, ctx: Ctx, r: number): void {
  const { cost, ticksPerTile } = surfaceOf(s, ctx, r);
  const site = s.site[r]!;
  const network = net(ctx).networkOf(site);
  const plan = (ctx.tick + r) % ctx.config.planEvery === 0;
  if (plan && network >= 0) order(s, ctx, r, network);
  // A builder comes once there is something to lay, and leaves when it runs out.
  if (!cost.every((c, i) => s.have[r]![i]! >= c.amount)) {
    sendHome(s, ctx, r);
    return;
  }
  const w = workforce(ctx);
  if (s.builders[r] === 0) {
    if (!plan || network < 0) return;
    s.builders[r] = w.claimBuilders ? w.claimBuilders(site, 1) : w.claim(site, 1);
    if (s.builders[r] === 0) return;
  }
  const next = s.todo[r]![0]!;
  s.work[r]! += s.builders[r]! * w.efficiency(site, colOf(s, next), rowOf(s, next));
  if (s.work[r]! < ticksPerTile * 100) return;
  s.work[r] = 0;
  cost.forEach((c, i) => (s.have[r]![i]! -= c.amount));
  s.todo[r]!.shift();
  s.own[r]!.push(next);
  // The odd tree or stump on the way goes, as on a building's ground.
  ctx.service('world').clearTree(colOf(s, next), rowOf(s, next));
  setRoad(s, ctx, [next], s.surface[r]! + 1);
  if (s.todo[r]!.length === 0) closeSite(s, ctx, r);
}

/** A building went up on a tile, its walls around it: roads and plans under it are gone. */
function builtOver(s: RoadsState, ctx: Ctx): void {
  const footprint = ctx.service('world').layers.denseLayer(FOOTPRINT_LAYER);
  const clear = (t: number) => footprint.get(colOf(s, t), rowOf(s, t)) === 0;
  const lost = new Set<number>();
  for (let r = 0; r < s.alive.length; r++) {
    if (!s.alive[r] || s.route[r]!.every(clear)) continue;
    const first = s.todo[r]![0];
    for (const t of s.own[r]!) if (!clear(t)) lost.add(t);
    s.route[r] = s.route[r]!.filter(clear);
    s.own[r] = s.own[r]!.filter(clear);
    if (first === undefined) {
      if (s.own[r]!.length === 0) s.alive[r] = 0;
      continue;
    }
    s.todo[r] = s.todo[r]!.filter(clear);
    if (s.todo[r]!.length === 0) {
      closeSite(s, ctx, r);
      if (s.own[r]!.length === 0) s.alive[r] = 0;
    } else {
      // Its goods may lie under the new building: carry on from a site further along.
      const have = s.have[r]!;
      s.have[r] = have.map(() => 0);
      closeSite(s, ctx, r);
      openSite(s, ctx, r);
      s.have[r] = have;
    }
  }
  setRoad(
    s,
    ctx,
    [...lost].sort((a, b) => a - b),
    0,
  );
}

/** A link porters relay over, for the player to pick from. */
export interface LinkSnapshot {
  from: number;
  to: number;
  tripsPerDay: number;
  /** Tiles of the way, and the ticks one trip takes now on empty paths. */
  tiles: number;
  ticks: number;
  /** Ticks a trip would take the same way once it is paved. */
  ticksPaved: number;
  /** The tiles paving would cover, for showing it on the map. */
  way: { col: number; row: number }[];
  /** Tiles still to pave (0 when it can't be paved now). */
  toPave: number;
  /** Goods paving them takes. */
  cost: { good: string; amount: number }[];
  /** Why it can't be paved now, null = it can. */
  why: string | null;
}

export interface RoadSnapshot {
  id: number;
  from: number;
  to: number;
  surface: string;
  /** Tiles of the whole way, and of it still to pave. */
  tiles: number;
  todo: number;
  goods: { good: string; have: number; coming: number }[];
  builders: number;
}

/** What the `roads` query adds, too much for every snapshot. */
export interface RoadDetail extends RoadSnapshot {
  way: { col: number; row: number }[];
  /** Tiles of the way paved by now, by this road or another. */
  paved: number;
  /** Ticks a trip between its depots takes now on empty paths, 0 if there is no way any more. */
  ticks: number;
}

export interface RoadsSnapshot {
  /** The milestone paving still waits for, null once it may start. */
  locked: string | null;
  roads: RoadSnapshot[];
}

const tilesOf = (s: RoadsState, tiles: readonly number[]) =>
  tiles.map((t) => ({ col: colOf(s, t), row: rowOf(s, t) }));

function linkSnapshots(s: RoadsState, ctx: Ctx): LinkSnapshot[] {
  const relays = ctx.service('relays');
  const can = pavable(ctx);
  return relays.links().map(({ from, to, tripsPerDay100 }) => {
    const plan = planFor(s, ctx, from, to, 0);
    const way = relays.route(from, to);
    const route = (way?.tiles ?? []).filter((t) => can(colOf(s, t), rowOf(s, t)));
    const then = relays.route(from, to, { layer: 'road', value: 1, tiles: new Set(route) });
    const n = plan.ok ? plan.todo.length : 0;
    return {
      from,
      to,
      tripsPerDay: tripsPerDay100 / 100,
      tiles: way?.tiles.length ?? 0,
      ticks: way?.ticks ?? 0,
      ticksPaved: then?.ticks ?? 0,
      way: tilesOf(s, route),
      toPave: n,
      cost: plan.ok ? ctx.config.surfaces[0]!.cost.map((c) => ({ good: c.good, amount: c.amount * n })) : [],
      why: plan.ok ? null : plan.why,
    };
  });
}

const roadSnapshots = (s: RoadsState, ctx: Ctx): RoadSnapshot[] =>
  s.alive.flatMap((a, r) => {
    if (!a) return [];
    const f = surfaceOf(s, ctx, r);
    return [
      {
        id: r,
        from: s.from[r]!,
        to: s.to[r]!,
        surface: f.id,
        tiles: s.route[r]!.length,
        todo: s.todo[r]!.length,
        goods: f.cost.map((c, i) => ({ good: c.good, have: s.have[r]![i]!, coming: s.asked[r]![i]! })),
        builders: s.builders[r]!,
      },
    ];
  });

const roadDetails = (s: RoadsState, ctx: Ctx): RoadDetail[] =>
  roadSnapshots(s, ctx).map((r) => ({
    ...r,
    way: tilesOf(s, s.route[r.id]!),
    paved: s.route[r.id]!.filter((t) => roadAt(s, t) > 0).length,
    ticks: ctx.service('relays').route(r.from, r.to)?.ticks ?? 0,
  }));

/**
 * Paved roads. The player never draws one: they pick two depots that goods are
 * relayed between, and the way porters have worn in between them gets paved,
 * tile by tile from the first depot, with goods porters bring and a builder.
 * Writes the 'road' layer (surface index + 1), which travel profiles turn into
 * a walking cost.
 */
export const roadsModule = defineModule<RoadsState, RoadsConfig>({
  id: 'roads',
  needs: ['world', 'pathfinding', 'network', 'workforce', 'relays', 'milestones'],
  defaults: ROADS_DEFAULTS,

  init(ctx) {
    checkConfig(ctx.config);
    const { layers, terrainId } = ctx.service('world');
    for (const t of ctx.config.neverOn) terrainId(t); // fail early on an unknown terrain
    return {
      width: layers.widthTiles,
      alive: [],
      from: [],
      to: [],
      surface: [],
      route: [],
      own: [],
      todo: [],
      site: [],
      have: [],
      asked: [],
      builders: [],
      work: [],
      road: layers.registerDense({
        id: 'road',
        owner: 'roads',
        type: 'u8',
        shown: true,
        unhashedWhileEmpty: true,
      }),
    };
  },

  tick(s, ctx) {
    for (let r = 0; r < s.alive.length; r++) if (s.alive[r] && s.todo[r]!.length > 0) work(s, ctx, r);
  },

  commands: {
    /** { from, to, surface? }: pave the way porters walk between two depots. */
    'roads/pave'(s, d, ctx) {
      if (!isObj(d) || !isInt(d['from']) || !isInt(d['to'])) return;
      const surface = d['surface'] ?? 0;
      if (isInt(surface) && surface >= 0) pave(s, ctx, d['from'], d['to'], surface);
    },
    /** { road }: stop paving; what is paved stays, goods on hand go back. */
    'roads/cancel'(s, d, ctx) {
      if (isObj(d) && isRoad(s, d['road'])) cancel(s, ctx, d['road']);
    },
    /** { road }: take the road up again, for part of its goods. */
    'roads/lift'(s, d, ctx) {
      if (isObj(d) && isRoad(s, d['road'])) lift(s, ctx, d['road']);
    },
  },

  on: {
    'network/delivered'(s, { site, good, amount }, ctx) {
      const r = s.site.indexOf(site);
      if (r < 0) return;
      const i = surfaceOf(s, ctx, r).cost.findIndex((c) => c.good === good);
      if (i < 0) return;
      s.asked[r]![i] = Math.max(0, s.asked[r]![i]! - amount);
      s.have[r]![i]! += amount;
    },
    'world/footprint'(s, { occupied }, ctx) {
      if (occupied) builtOver(s, ctx);
    },
  },

  console: {
    pave: {
      help: 'Pave the way porters walk between two depots (see `links`)',
      usage: '<from depot> <to depot>',
      command: 'roads/pave',
      parse: (args) => (maxArgs(args, 2), { from: intArg(args, 0, 'from'), to: intArg(args, 1, 'to') }),
    },
    'cancel-road': {
      help: 'Stop paving a road; the tiles done stay',
      usage: '<road>',
      command: 'roads/cancel',
      parse: (args) => (maxArgs(args, 1), { road: intArg(args, 0, 'road') }),
    },
    'lift-road': {
      help: 'Take a road up; part of its goods comes back',
      usage: '<road>',
      command: 'roads/lift',
      parse: (args) => (maxArgs(args, 1), { road: intArg(args, 0, 'road') }),
    },
  },

  queries: {
    links: {
      help: 'Depot-to-depot links goods are relayed over, busiest first: trips a day, way, ticks a trip now and once paved, what paving takes or why it can’t be',
      run: (s, args, ctx) => (maxArgs(args, 0), linkSnapshots(s, ctx)),
    },
    roads: {
      help: 'Paved roads and roads being paved: the way, tiles, tiles to go, goods on hand and coming',
      run: (s, args, ctx) => (maxArgs(args, 0), roadDetails(s, ctx)),
    },
  },

  // Games where nothing was ever paved hash as they did before roads.
  untouched: (s) => s.alive.length === 0,

  hash(s, h) {
    const ints = (list: readonly number[]) => {
      h.u32(list.length);
      for (const v of list) h.i32(v);
    };
    for (const list of [s.alive, s.from, s.to, s.surface, s.site, s.builders, s.work]) ints(list);
    for (const nested of [s.route, s.own, s.todo, s.have, s.asked]) {
      h.u32(nested.length);
      for (const row of nested) ints(row);
    }
  },

  // Links are left to the query: working them out takes a route per link.
  snapshot: (s, ctx): RoadsSnapshot => ({
    locked: isLocked(ctx) ? ctx.config.milestone : null,
    roads: roadSnapshots(s, ctx),
  }),
});
