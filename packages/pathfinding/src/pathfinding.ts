import { defineModule, intArg, maxArgs, wordArg } from '@game/sim';
import {
  CHUNK_SHIFT,
  CHUNK_SIZE,
  CHUNK_TILES,
  chunkIndex,
  hexDistance,
  offsetSteps,
  offsetToAxial,
  type DenseLayerReader,
  type WorldService,
} from '@game/world';
import { TileHeap } from './heap';

export interface CostRule {
  layer: string;
  percent?: number[];
  cost?: number[];
}

/**
 * A way of travelling: porters, ox carts, boats. Data, not code: a new kind of
 * transport is a new profile in config.
 */
export interface TravelProfileConfig {
  name: string;
  /** Cost to step onto a tile, by terrain name. Terrains not listed are impassable. */
  terrain: { terrain: string; cost: number }[];
  /** Extra cost per height unit climbed or descended in one step. */
  slopeUp: number;
  slopeDown: number;
  /**
   * Cost rules from other modules' layers, applied in order. The layer's value
   * at a tile picks a percentage of the cost, e.g. path wear band 3 = 55 %, or
   * with `cost` a new cost whatever the ground, e.g. a paved road = 24 (0 = no
   * change). Values past the end of the list leave the cost as it is.
   * Impassable tiles stay impassable. A layer nobody registered is ignored.
   */
  modifiers: CostRule[];
  /**
   * Layer of buildings: a tile whose value is 1..6 can only be entered from, and
   * left towards, its neighbour in direction value - 1 (the building's door);
   * a tile with any higher value is a wall, never entered (only left).
   * So routes go round buildings and in at the door. Optional; a layer nobody
   * registered is ignored.
   */
  entryLayer?: string;
}

export interface PathfindingConfig {
  profiles: TravelProfileConfig[];
  /** A route search gives up after settling this many tiles. */
  maxSearchTiles: number;
}

/**
 * Cheapest travel cost from one origin tile to every tile in a box around it,
 * plus the step back toward the origin. Porters use one per depot: walking
 * home is following the steps, walking out is the same path reversed.
 */
export class CostField {
  constructor(
    readonly profile: number,
    readonly col: number,
    readonly row: number,
    readonly minCol: number,
    readonly minRow: number,
    readonly w: number,
    readonly h: number,
    /** Map width in tiles, for tile indices (row * mapWidth + col). */
    readonly mapWidth: number,
    /** Cost from the origin, -1 = unreachable or outside the box. */
    readonly cost: Int32Array,
    /** Box-local index of the previous tile on the way to the origin, -1 for the origin. */
    readonly parent: Int32Array,
  ) {}

  private local(col: number, row: number): number {
    const x = col - this.minCol;
    const y = row - this.minRow;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return -1;
    return y * this.w + x;
  }

  /** Cost from the origin to a tile, or -1 if it can't be reached inside the box. */
  costAt(col: number, row: number): number {
    const i = this.local(col, row);
    return i < 0 ? -1 : this.cost[i]!;
  }

  /** Tiles from a tile (exclusive) to the origin (inclusive), or null if unreachable. */
  pathToOrigin(col: number, row: number): Int32Array | null {
    const back = this.pathFromOrigin(col, row);
    if (!back) return null;
    // Reverse the outbound path, drop the tile we start on, end on the origin.
    const n = back.length;
    const out = new Int32Array(n);
    for (let k = 0; k < n - 1; k++) out[k] = back[n - 2 - k]!;
    if (n > 0) out[n - 1] = this.row * this.mapWidth + this.col;
    return out;
  }

  /** Tiles from the origin (exclusive) to a tile (inclusive), or null if unreachable. */
  pathFromOrigin(col: number, row: number): Int32Array | null {
    let i = this.local(col, row);
    if (i < 0 || this.cost[i]! < 0) return null;
    const tiles: number[] = [];
    while (this.parent[i]! >= 0) {
      tiles.push((this.minRow + Math.floor(i / this.w)) * this.mapWidth + this.minCol + (i % this.w));
      i = this.parent[i]!;
    }
    tiles.reverse();
    return Int32Array.from(tiles);
  }
}

export interface PathfindingService {
  /** A profile's index by name. Throws for unknown names. */
  profile(name: string): number;
  /** Cost of one step between neighbouring tiles. 0 = impassable, as is any cliff (World's cliffStep). */
  stepCost(
    profile: number,
    fromCol: number,
    fromRow: number,
    toCol: number,
    toRow: number,
    /** Work it out as if the goal tile held this value on a layer, to weigh a change before making it. */
    as?: { layer: string; value: number },
  ): number;
  /**
   * Cheapest route, as tile indices (row * mapWidth + col) after the start up
   * to and including the goal. Empty if start = goal, null if there is none.
   */
  route(profile: number, fromCol: number, fromRow: number, toCol: number, toRow: number): Int32Array | null;
  /** A cost field from an origin, covering tiles up to `radius` columns and rows away. */
  field(
    profile: number,
    col: number,
    row: number,
    radius: number,
    /** Work it out as if these tiles (row * mapWidth + col) held these values on the profile's entry layer. */
    entryAs?: ReadonlyMap<number, number>,
  ): CostField;
  /**
   * A layer that feeds a cost rule changed in this chunk. The chunk's cost
   * tables are rebuilt on next use. Owners batch these: one call per chunk per
   * batch, not per tile.
   */
  invalidate(chunk: number): void;
}

declare module '@game/sim' {
  interface Services {
    pathfinding: PathfindingService;
  }
}

interface Profile {
  /** Cost by terrain id, 0 = impassable. */
  terrainCost: Uint16Array;
  slopeUp: number;
  slopeDown: number;
  modifiers: CostRule[];
  /** Lowest possible cost of a step: keeps the route heuristic admissible. */
  minStep: number;
  entryLayer: string | null;
}

/**
 * Only caches derived from the map layers. Every value here is a pure function
 * of layer data, rebuilt on demand, so none of it goes into the hash.
 */
export interface PathfindingState {
  /** Cost table per (profile, chunk): profile * chunkCount + chunk. */
  tables: Map<number, Uint16Array>;
  /** The service, for console queries. Set in provide. */
  service: PathfindingService | null;
}

/** One chunk's tiles in a route search. A tile counts as seen or closed when it carries the search's number. */
interface SearchPage {
  seen: Int32Array;
  closed: Int32Array;
  cost: Int32Array;
  parent: Int32Array;
}

/** Pages kept between route searches, 64 kB each. */
const MAX_PAGES = 256;

const tileInChunk = (col: number, row: number) =>
  ((row & (CHUNK_SIZE - 1)) << CHUNK_SHIFT) | (col & (CHUNK_SIZE - 1));

function compileProfile(p: TravelProfileConfig, world: WorldService, terrainCount: number): Profile {
  const terrainCost = new Uint16Array(terrainCount);
  let min = Infinity;
  for (const { terrain, cost } of p.terrain) {
    if (!Number.isInteger(cost) || cost < 0 || cost > 0xffff) {
      throw new Error(`Profile "${p.name}": cost for "${terrain}" must be 0..65535`);
    }
    terrainCost[world.terrainId(terrain)] = cost;
    if (cost > 0) min = Math.min(min, cost);
  }
  let minPercent = 100;
  let minCost = Infinity;
  for (const m of p.modifiers) {
    for (const pct of m.percent ?? []) minPercent = Math.min(minPercent, pct);
    for (const cost of m.cost ?? []) {
      if (!Number.isInteger(cost) || cost < 0 || cost > 0xffff)
        throw new Error(`Profile "${p.name}": cost on layer "${m.layer}" must be 0..65535`);
      if (cost > 0) minCost = Math.min(minCost, cost);
    }
  }
  if (!Number.isInteger(p.slopeUp) || !Number.isInteger(p.slopeDown) || p.slopeUp < 0 || p.slopeDown < 0) {
    throw new Error(`Profile "${p.name}": slopes must be non-negative integers`);
  }
  return {
    terrainCost,
    slopeUp: p.slopeUp,
    slopeDown: p.slopeDown,
    modifiers: p.modifiers.map((m) => ({
      layer: m.layer,
      percent: [...(m.percent ?? [])],
      cost: [...(m.cost ?? [])],
    })),
    minStep: min === Infinity ? 1 : Math.max(1, Math.min(minCost, Math.floor((min * minPercent) / 100))),
    entryLayer: p.entryLayer ?? null,
  };
}

export const pathfindingModule = defineModule<PathfindingState, PathfindingConfig>({
  id: 'pathfinding',
  needs: ['world'],
  provides: ['pathfinding'],
  defaults: { profiles: [], maxSearchTiles: 20000 },

  init: () => ({ tables: new Map(), service: null }),

  provide(state, ctx) {
    const world = ctx.service('world');
    const { layers } = world;
    const width = layers.widthTiles;
    const chunkCount = layers.size.widthChunks * layers.size.heightChunks;
    const profiles = ctx.config.profiles.map((p) => compileProfile(p, world, 256));
    const names = ctx.config.profiles.map((p) => p.name);
    const heap = new TileHeap();
    const cliff = world.cliffStep;
    let height: DenseLayerReader | null = null;
    let terrain: DenseLayerReader | null = null;

    function layerOrNull(id: string): DenseLayerReader | null {
      try {
        return layers.denseLayer(id);
      } catch {
        return null;
      }
    }

    function buildTable(p: number, chunk: number): Uint16Array {
      const profile = profiles[p]!;
      terrain ??= layers.denseLayer('terrain');
      const t = terrain.chunk(chunk);
      const table = new Uint16Array(CHUNK_TILES);
      for (let i = 0; i < CHUNK_TILES; i++) table[i] = profile.terrainCost[t ? t[i]! : 0]!;
      for (const m of profile.modifiers) {
        const values = layerOrNull(m.layer)?.chunk(chunk);
        if (!values) continue;
        for (let i = 0; i < CHUNK_TILES; i++) table[i] = applyRule(m, table[i]!, values[i]!);
      }
      return table;
    }

    /** What a tile costs once a layer's rule had its say; impassable stays impassable. */
    function applyRule(m: CostRule, cost: number, value: number): number {
      if (cost === 0) return 0;
      const base = m.cost?.[value] || cost;
      const pct = m.percent?.[value];
      return pct === undefined ? base : Math.min(0xffff, Math.max(1, Math.floor((base * pct) / 100)));
    }

    /** A tile's cost if it held another value on a layer. Not cached: for a look ahead now and then. */
    function tileCostAs(p: number, col: number, row: number, as: { layer: string; value: number }): number {
      const profile = profiles[p]!;
      let cost = profile.terrainCost[layers.denseLayer('terrain').get(col, row)]!;
      for (const m of profile.modifiers) {
        const layer = layerOrNull(m.layer);
        if (layer) cost = applyRule(m, cost, m.layer === as.layer ? as.value : layer.get(col, row));
      }
      return cost;
    }

    function tileCost(p: number, col: number, row: number): number {
      const chunk = chunkIndex(layers.size, col, row);
      const key = p * chunkCount + chunk;
      let table = state.tables.get(key);
      if (!table) {
        table = buildTable(p, chunk);
        state.tables.set(key, table);
      }
      return table[tileInChunk(col, row)]!;
    }

    const entryLayers = new Map<string, DenseLayerReader | null>();
    /** True if a step from (fc, fr) to (tc, tr) goes through a wall rather than a door. */
    function walled(
      layerId: string,
      fc: number,
      fr: number,
      tc: number,
      tr: number,
      entryAs?: ReadonlyMap<number, number>,
    ): boolean {
      let layer = entryLayers.get(layerId);
      if (layer === undefined) {
        layer = layerOrNull(layerId);
        entryLayers.set(layerId, layer);
      }
      if (!layer) return false;
      // 1..6: a building, entered and left only by the neighbour in direction value - 1.
      // Any other non-zero value: a wall, never entered (anyone caught on one may leave).
      const from = entryAs?.get(fr * width + fc) ?? layer.get(fc, fr);
      if (from >= 1 && from <= 6) {
        const [dc, dr] = offsetSteps(fr)[from - 1]!;
        if (fc + dc !== tc || fr + dr !== tr) return true;
      }
      const to = entryAs?.get(tr * width + tc) ?? layer.get(tc, tr);
      if (to > 6) return true;
      if (to > 0) {
        const [dc, dr] = offsetSteps(tr)[to - 1]!;
        if (tc + dc !== fc || tr + dr !== fr) return true;
      }
      return false;
    }

    function stepCost(
      p: number,
      fc: number,
      fr: number,
      tc: number,
      tr: number,
      as?: { layer: string; value: number },
      entryAs?: ReadonlyMap<number, number>,
    ): number {
      if (!layers.inBounds(tc, tr)) return 0;
      const entry = as ? tileCostAs(p, tc, tr, as) : tileCost(p, tc, tr);
      if (entry === 0) return 0;
      const profile = profiles[p]!;
      if (profile.entryLayer !== null && walled(profile.entryLayer, fc, fr, tc, tr, entryAs)) return 0;
      height ??= layers.denseLayer('height');
      const dh = height.get(tc, tr) - height.get(fc, fr);
      if (dh > cliff || -dh > cliff) return 0;
      return entry + (dh > 0 ? dh * profile.slopeUp : -dh * profile.slopeDown);
    }

    // What the route search under way knows of each tile, a page per chunk it came to.
    // Pages are kept for the next search: a mark from an older one counts as empty.
    const pages = new Map<number, SearchPage>();
    let search = 0;

    function startSearch(): void {
      if (pages.size > MAX_PAGES || search === 0x7fffffff) {
        pages.clear();
        search = 0;
      }
      search++;
    }

    function pageOf(chunk: number): SearchPage {
      let page = pages.get(chunk);
      if (!page) {
        page = {
          seen: new Int32Array(CHUNK_TILES),
          closed: new Int32Array(CHUNK_TILES),
          cost: new Int32Array(CHUNK_TILES),
          parent: new Int32Array(CHUNK_TILES),
        };
        pages.set(chunk, page);
      }
      return page;
    }

    /** The tiles of the route just found, after the start up to and including the goal. */
    function wayBack(start: number, goal: number): Int32Array {
      const tiles: number[] = [];
      for (let at = goal; at !== start;) {
        tiles.push(at);
        const col = at % width;
        const row = (at - col) / width;
        at = pageOf(chunkIndex(layers.size, col, row)).parent[tileInChunk(col, row)]!;
      }
      return Int32Array.from(tiles.reverse());
    }

    function checkProfile(p: number): void {
      if (!profiles[p]) throw new Error(`No travel profile ${p}`);
    }

    const service: PathfindingService = {
      profile(name) {
        const i = names.indexOf(name);
        if (i < 0) throw new Error(`Unknown travel profile "${name}"`);
        return i;
      },

      stepCost: (p, fc, fr, tc, tr, as) => stepCost(p, fc, fr, tc, tr, as),

      route(p, fromCol, fromRow, toCol, toRow) {
        checkProfile(p);
        if (!layers.inBounds(fromCol, fromRow) || !layers.inBounds(toCol, toRow)) return null;
        const start = fromRow * width + fromCol;
        const goal = toRow * width + toCol;
        if (start === goal) return new Int32Array(0);
        const minStep = profiles[p]!.minStep;
        const goalAxial = offsetToAxial(toCol, toRow);
        const heuristic = (col: number, row: number) =>
          hexDistance(offsetToAxial(col, row), goalAxial) * minStep;
        startSearch();
        const first = pageOf(chunkIndex(layers.size, fromCol, fromRow));
        const at0 = tileInChunk(fromCol, fromRow);
        first.seen[at0] = search;
        first.cost[at0] = 0;
        let settled = 0;
        heap.clear();
        heap.push(heuristic(fromCol, fromRow), start);
        while (heap.size > 0) {
          const t = heap.pop();
          const col = t % width;
          const row = (t - col) / width;
          const page = pageOf(chunkIndex(layers.size, col, row));
          const i = tileInChunk(col, row);
          if (page.closed[i] === search) continue;
          if (t === goal) {
            heap.clear();
            return wayBack(start, goal);
          }
          page.closed[i] = search;
          if (++settled > ctx.config.maxSearchTiles) break;
          const base = page.cost[i]!;
          const steps = offsetSteps(row);
          for (let d = 0; d < 6; d++) {
            const nc = col + steps[d]![0];
            const nr = row + steps[d]![1];
            if (!layers.inBounds(nc, nr)) continue;
            const next = pageOf(chunkIndex(layers.size, nc, nr));
            const n = tileInChunk(nc, nr);
            if (next.closed[n] === search) continue;
            const c = stepCost(p, col, row, nc, nr);
            if (c === 0) continue;
            const ng = base + c;
            if (next.seen[n] === search && next.cost[n]! <= ng) continue;
            next.seen[n] = search;
            next.cost[n] = ng;
            next.parent[n] = t;
            heap.push(ng + heuristic(nc, nr), nr * width + nc);
          }
        }
        heap.clear();
        return null;
      },

      field(p, col, row, radius, entryAs) {
        checkProfile(p);
        const minCol = Math.max(0, col - radius);
        const minRow = Math.max(0, row - radius);
        const w = Math.min(layers.widthTiles - 1, col + radius) - minCol + 1;
        const h = Math.min(layers.heightTiles - 1, row + radius) - minRow + 1;
        const cost = new Int32Array(w * h).fill(-1);
        const parent = new Int32Array(w * h).fill(-1);
        const done = new Uint8Array(w * h);
        const origin = (row - minRow) * w + (col - minCol);
        cost[origin] = 0;
        heap.clear();
        heap.push(0, origin);
        while (heap.size > 0) {
          const key = heap.peekKey();
          const i = heap.pop();
          if (done[i] || key !== cost[i]) continue;
          done[i] = 1;
          const x = i % w;
          const y = (i - x) / w;
          const c0 = minCol + x;
          const r0 = minRow + y;
          const steps = offsetSteps(r0);
          for (let d = 0; d < 6; d++) {
            const nx = x + steps[d]![0];
            const ny = y + steps[d]![1];
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const n = ny * w + nx;
            if (done[n]) continue;
            const c = stepCost(p, c0, r0, minCol + nx, minRow + ny, undefined, entryAs);
            if (c === 0) continue;
            const nc = cost[i]! + c;
            if (cost[n]! >= 0 && cost[n]! <= nc) continue;
            cost[n] = nc;
            parent[n] = i;
            heap.push(nc, n);
          }
        }
        return new CostField(p, col, row, minCol, minRow, w, h, width, cost, parent);
      },

      invalidate(chunk) {
        for (let p = 0; p < profiles.length; p++) state.tables.delete(p * chunkCount + chunk);
      },
    };
    state.service = service;
    return { pathfinding: service };
  },

  // Queries only read the map; they may fill the cost-table cache, which is not game state.
  queries: {
    profiles: {
      help: 'Travel profiles: terrain costs, slope costs and layer rules',
      run: (_state, args, ctx) => (maxArgs(args, 0), ctx.config.profiles),
    },
    'move-cost': {
      help: 'Cost to step onto a tile from each of its six neighbours, east first (0 = impassable)',
      usage: '<col> <row> [profile=porter]',
      run(state, args) {
        maxArgs(args, 3);
        const pf = state.service!;
        const col = intArg(args, 0, 'col');
        const row = intArg(args, 1, 'row');
        const p = pf.profile(wordArg(args, 2, 'profile', 'porter'));
        const steps = offsetSteps(row);
        return steps.map(([dc, dr]) => pf.stepCost(p, col + dc, row + dr, col, row));
      },
    },
    route: {
      help: 'Cheapest route between two tiles: steps, cost and the tiles as [col, row]',
      usage: '<fromCol> <fromRow> <toCol> <toRow> [profile=porter]',
      run(state, args, ctx) {
        maxArgs(args, 5);
        const pf = state.service!;
        const [fc, fr, tc, tr] = ['fromCol', 'fromRow', 'toCol', 'toRow'].map((n, i) =>
          intArg(args, i, n),
        ) as [number, number, number, number];
        const p = pf.profile(wordArg(args, 4, 'profile', 'porter'));
        const route = pf.route(p, fc, fr, tc, tr);
        if (!route) return { found: false };
        const width = ctx.service('world').layers.widthTiles;
        let cost = 0;
        let c = fc;
        let r = fr;
        const tiles: [number, number][] = [];
        for (const t of route) {
          const nc = t % width;
          const nr = (t - nc) / width;
          cost += pf.stepCost(p, c, r, nc, nr);
          tiles.push([nc, nr]);
          c = nc;
          r = nr;
        }
        return { found: true, steps: route.length, cost, tiles };
      },
    },
  },

  // Nothing here is game state: the tables are rebuilt from the layers, which World hashes.
  hash: () => {},
});
