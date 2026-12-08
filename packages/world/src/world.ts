import { defineModule, hashString, intArg, maxArgs, wordArg, type ModuleContext } from '@game/sim';
import { generateChunk, type ChunkGenInput } from './gen/chunk';
import { hash2 } from './gen/noise';
import { buildPlan, CELL_LAKE, CELL_LAND, CELL_OCEAN, MOUNTAIN_LEVEL, type Plan } from './gen/plan';
import {
  GENERATED_TERRAINS,
  type DepositConfig,
  type FishConfig,
  type GeneratedTerrain,
  type GenerationSettings,
  type TreeConfig,
} from './gen/settings';
import { hexDistance, offsetToAxial, type Offset } from './hex';
import {
  CHUNK_SHIFT,
  CHUNK_SIZE,
  LayerRegistry,
  type DenseLayerWriter,
  type LayerArray,
  type MapSize,
  type SparseLayerWriter,
} from './layers';

export interface WorldConfig {
  widthChunks: number;
  heightChunks: number;
  /** Terrain type names. A tile's terrain layer value is an index into this list. */
  terrains: string[];
  /** Map generator: "continents" (the real one) or "flat" (a test map for other modules). */
  generator: string;
  generation: GenerationSettings;
  deposits: DepositConfig[];
  trees: TreeConfig;
  fish: FishConfig;
}

/** A deposit as World knows it: the true amount. Players only learn rough sizes. */
export interface DepositInfo {
  /** Index into config.deposits / WorldService.depositKinds. */
  kind: number;
  amount: number;
}

/** What other modules get from World. Grows as real callers need more. */
export interface WorldService {
  readonly size: MapSize;
  readonly layers: LayerRegistry;
  terrainId(name: string): number;
  /** Start positions, as tiles, best first. */
  readonly starts: readonly Offset[];
  /** Temperature (0 arctic .. 255 hot) and moisture (0 .. 255) at a tile. */
  climate(col: number, row: number): { temperature: number; moisture: number };
  /** Deposit kind names, by kind index. */
  readonly depositKinds: readonly string[];
  /** The hidden deposit at a tile, or null. */
  deposit(col: number, row: number): DepositInfo | null;
  /** Take up to `amount` from the deposit at a tile. Returns how much was taken. */
  mine(col: number, row: number, amount: number): number;
  /** Growth stage that counts as a mature, fellable tree. */
  readonly matureTreeStage: number;
  /** Fell a mature tree. The tile may reseed by itself. False if there was none. */
  takeTree(col: number, row: number): boolean;
  /** Plant a sapling on an empty land tile. False if the tile can't take one. */
  plantTree(col: number, row: number): boolean;
  /** Fish left in a water body (see the "water-body" layer). */
  fishStock(body: number): number;
  /** Catch up to `amount` fish from a water body. Returns how many were caught. */
  takeFish(body: number, amount: number): number;
}

declare module '@game/sim' {
  interface Services {
    world: WorldService;
  }
}

export interface WorldState {
  layers: LayerRegistry;
  height: DenseLayerWriter;
  terrain: DenseLayerWriter;
  fertility: DenseLayerWriter;
  /** Tree growth stage per tile, 0 = none. */
  trees: DenseLayerWriter;
  /** Water body id per tile, 0 = dry land. */
  waterBody: DenseLayerWriter;
  /** Hidden deposits: (kind << 16) | amount. */
  deposits: SparseLayerWriter;
  /** Tiles with a tree growth wake-up booked, so a tile never grows twice as fast. */
  treeGrowth: SparseLayerWriter;
  /** Null for the flat test map. */
  plan: Plan | null;
  starts: Offset[];
  fish: Uint32Array;
  fishCap: Uint32Array;
  /** View only: whether the overview went out in a snapshot yet. Not game state. */
  overviewSent: boolean;
}

/** One chunk as the renderer gets it. */
export interface WorldChunkData {
  index: number;
  height: LayerArray | null;
  terrain: LayerArray | null;
  trees: LayerArray | null;
  /** Pairs of (local tile index, (kind << 16) | amount). For debug views only: deposits are hidden. */
  deposits: Int32Array;
}

/** The whole map at plan resolution, for far zoom and the minimap. */
export interface WorldOverview {
  /** Tiles per overview cell along each axis. */
  cellTiles: number;
  w: number;
  h: number;
  /** Terrain index per cell (into `terrains`). */
  terrain: Uint8Array;
  height: Int16Array;
  /** River width per cell in sixteenths of a tile, 0 = none. */
  river: Uint8Array;
}

export interface WorldSnapshot {
  widthChunks: number;
  heightChunks: number;
  /** Sent once, in the first snapshot. */
  terrains?: string[];
  overview?: WorldOverview | null;
  starts?: Offset[];
  depositKinds?: string[];
  matureTreeStage?: number;
  /** Chunks changed by the game since the previous snapshot. */
  chunks: WorldChunkData[];
}

export const TREE_WAKE = 'world/tree';

function terrainId(config: WorldConfig, name: string): number {
  const id = config.terrains.indexOf(name);
  if (id < 0) throw new Error(`Unknown terrain "${name}"`);
  return id;
}

function checkConfig(config: WorldConfig): void {
  const { widthChunks, heightChunks, generation: g, trees, fish } = config;
  const posInt = (v: number) => Number.isInteger(v) && v >= 1;
  const pct = (v: number) => Number.isInteger(v) && v >= 0 && v <= 100;
  if (!posInt(widthChunks) || !posInt(heightChunks)) throw new Error('World must be at least one chunk');
  if (!pct(g.waterPercent) || !pct(g.mountainPercent)) throw new Error('Percentages must be 0..100');
  if (!(g.riverThreshold > 0) || !posInt(g.lakeMinDepth) || !posInt(g.mineralScarcity)) {
    throw new Error('riverThreshold, lakeMinDepth and mineralScarcity must be positive');
  }
  if (!posInt(trees.stages) || trees.stages > 255 || !posInt(trees.ticksPerStage)) {
    throw new Error('trees.stages must be 1..255 and trees.ticksPerStage positive');
  }
  if (!pct(fish.recoverPercentPerDay) || fish.stockPerTile < 0) throw new Error('Bad fish config');
  for (const d of config.deposits) {
    if (!(d.minAmount >= 1 && d.maxAmount >= d.minAmount && d.maxAmount <= 0xffff)) {
      throw new Error(`Deposit "${d.name}": amounts must be 1..65535, min <= max`);
    }
    if (!(d.minRadius >= 0 && d.maxRadius >= d.minRadius && d.maxRadius < CHUNK_SIZE / 2)) {
      throw new Error(`Deposit "${d.name}": radius must be 0..31, min <= max`);
    }
    for (const t of d.terrains) terrainId(config, t);
  }
}

/** Overview terrain for one plan cell: the generator's rules without tile detail. */
function overviewTerrain(plan: Plan, c: number): GeneratedTerrain {
  const elev = plan.elev[c]!;
  if (plan.kind[c] === CELL_OCEAN) return elev < -5 ? 'deep-water' : 'shallow-water';
  if (plan.kind[c] === CELL_LAKE) return 'shallow-water';
  if (elev >= 45 || (plan.mount[c]! >= MOUNTAIN_LEVEL && elev >= 16)) return 'mountain';
  const t = plan.temp[c]!;
  const m = plan.moist[c]!;
  if ((elev <= 2 && plan.seaDist[c]! <= 1) || (t > 215 && m < 60)) return 'sand';
  if (m >= 150) return 'forest';
  if (t < 55) return 'tundra';
  return 'grass';
}

/** Fill a chunk of the flat test map: grassland with scattered forest, no water. */
function generateFlatChunk(state: WorldState, config: WorldConfig, seed: number, index: number): void {
  const grass = terrainId(config, 'grass');
  const forest = terrainId(config, 'forest');
  const baseCol = (index % state.layers.size.widthChunks) << CHUNK_SHIFT;
  const baseRow = Math.floor(index / state.layers.size.widthChunks) << CHUNK_SHIFT;
  for (let row = baseRow; row < baseRow + CHUNK_SIZE; row++) {
    for (let col = baseCol; col < baseCol + CHUNK_SIZE; col++) {
      const isForest = hash2(seed, col, row) % 12 === 0;
      state.terrain.set(col, row, isForest ? forest : grass);
      state.fertility.set(col, row, 160);
      if (isForest) state.trees.set(col, row, config.trees.stages);
    }
  }
}

/** Write a generated chunk into the layers. */
function fillChunk(state: WorldState, input: ChunkGenInput, index: number): void {
  const data = generateChunk(input, index);
  const baseCol = (index % input.widthChunks) << CHUNK_SHIFT;
  const baseRow = Math.floor(index / input.widthChunks) << CHUNK_SHIFT;
  for (let i = 0; i < data.height.length; i++) {
    const col = baseCol + (i & (CHUNK_SIZE - 1));
    const row = baseRow + (i >> CHUNK_SHIFT);
    state.height.set(col, row, data.height[i]!);
    state.terrain.set(col, row, data.terrain[i]!);
    state.fertility.set(col, row, data.fertility[i]!);
    state.trees.set(col, row, data.trees[i]!);
    state.waterBody.set(col, row, data.body[i]!);
  }
  for (const [i, value] of data.deposits) {
    state.deposits.set(baseCol + (i & (CHUNK_SIZE - 1)), baseRow + (i >> CHUNK_SHIFT), value);
  }
}

/** One chunk for the renderer. Generates it if needed, which never changes the state hash. */
export function chunkData(state: WorldState, index: number): WorldChunkData {
  const width = state.layers.widthTiles;
  const baseCol = (index % state.layers.size.widthChunks) << CHUNK_SHIFT;
  const baseRow = Math.floor(index / state.layers.size.widthChunks) << CHUNK_SHIFT;
  const tiles = state.deposits.tilesInChunk(index);
  const deposits = new Int32Array(tiles.length * 2);
  tiles.forEach((t, k) => {
    const col = t % width;
    const row = (t - col) / width;
    deposits[2 * k] = ((row - baseRow) << CHUNK_SHIFT) | (col - baseCol);
    deposits[2 * k + 1] = state.deposits.get(col, row)!;
  });
  return {
    index,
    height: state.height.chunk(index)?.slice() ?? null,
    terrain: state.terrain.chunk(index)?.slice() ?? null,
    trees: state.trees.chunk(index)?.slice() ?? null,
    deposits,
  };
}

function overviewOf(plan: Plan, config: WorldConfig): WorldOverview {
  const n = plan.w * plan.h;
  const terrain = new Uint8Array(n);
  for (let c = 0; c < n; c++) terrain[c] = terrainId(config, overviewTerrain(plan, c));
  return {
    cellTiles: plan.cellTiles,
    w: plan.w,
    h: plan.h,
    terrain,
    height: plan.elev.slice(),
    river: plan.river.slice(),
  };
}

type WorldCtx = ModuleContext<WorldConfig>;

/** An integer console argument that must be at least `min`. */
function minArg(args: readonly string[], index: number, name: string, min: number): number {
  const value = intArg(args, index, name);
  if (value < min) throw new Error(`<${name}> must be at least ${min}, got ${value}`);
  return value;
}

const tileParse = (args: readonly string[]) => (
  maxArgs(args, 2),
  { col: minArg(args, 0, 'col', 0), row: minArg(args, 1, 'row', 0) }
);

/** Temperature and moisture at a tile, from the plan. */
function climateAt(state: WorldState, col: number, row: number): { temperature: number; moisture: number } {
  const plan = state.plan;
  if (!plan) return { temperature: 128, moisture: 128 };
  const c =
    Math.min(plan.h - 1, Math.max(0, row) >> plan.cellShift) * plan.w +
    Math.min(plan.w - 1, Math.max(0, col) >> plan.cellShift);
  return { temperature: plan.temp[c]!, moisture: plan.moist[c]! };
}

function bookGrowth(state: WorldState, ctx: WorldCtx, col: number, row: number): void {
  const time = ctx.service('time');
  state.treeGrowth.set(col, row, 1);
  time.wakeAt(time.now() + ctx.config.trees.ticksPerStage, TREE_WAKE, row * state.layers.widthTiles + col);
}

function takeTree(state: WorldState, ctx: WorldCtx, col: number, row: number): boolean {
  const { trees } = ctx.config;
  if (!state.layers.inBounds(col, row) || state.trees.get(col, row) !== trees.stages) return false;
  state.trees.set(col, row, 0);
  if (ctx.rng.chance(trees.reseedPercent, 100)) bookGrowth(state, ctx, col, row);
  return true;
}

function plantTree(state: WorldState, ctx: WorldCtx, col: number, row: number): boolean {
  if (!state.layers.inBounds(col, row) || state.trees.get(col, row) !== 0) return false;
  if (state.treeGrowth.get(col, row) !== undefined) return false;
  const name = ctx.config.terrains[state.terrain.get(col, row)];
  if (name === 'deep-water' || name === 'shallow-water' || name === 'mountain') return false;
  state.trees.set(col, row, 1);
  if (ctx.config.trees.stages > 1) bookGrowth(state, ctx, col, row);
  return true;
}

function mine(state: WorldState, col: number, row: number, amount: number): number {
  if (!state.layers.inBounds(col, row) || !(amount > 0)) return 0;
  const v = state.deposits.get(col, row);
  if (v === undefined) return 0;
  const left = v & 0xffff;
  const taken = Math.min(left, Math.floor(amount));
  if (taken === left) state.deposits.delete(col, row);
  else state.deposits.set(col, row, (v & ~0xffff) | (left - taken));
  return taken;
}

function takeFish(state: WorldState, body: number, amount: number): number {
  if (!Number.isInteger(body) || body < 1 || body >= state.fish.length) return 0;
  const left = state.fish[body]!;
  const taken = Math.min(left, Math.max(0, Math.floor(amount)));
  if (taken > 0) state.fish[body] = left - taken;
  return taken;
}

/** An integer field of untrusted command data, or null. */
function intField(data: unknown, key: string): number | null {
  if (typeof data !== 'object' || data === null) return null;
  const v = (data as Record<string, unknown>)[key];
  return Number.isSafeInteger(v) ? (v as number) : null;
}

/** An on-map tile from untrusted command data, or null. */
function tileData(state: WorldState, data: unknown): { col: number; row: number } | null {
  const col = intField(data, 'col');
  const row = intField(data, 'row');
  return col !== null && row !== null && state.layers.inBounds(col, row) ? { col, row } : null;
}

/** Console: a tile from the words at `index`, or a fallback; must be on the map. */
function tileArgs(
  state: WorldState,
  args: readonly string[],
  index: number,
  fallback?: { col: number; row: number },
): { col: number; row: number } {
  const col = intArg(args, index, 'col', fallback?.col);
  const row = intArg(args, index + 1, 'row', fallback?.row);
  if (!state.layers.inBounds(col, row)) throw new Error(`Tile ${col},${row} is off the map`);
  return { col, row };
}

/** Tiles within `radius` hex steps of a centre, nearest first, then by row and column. */
function tilesAround(
  state: WorldState,
  centre: { col: number; row: number },
  radius: number,
): { col: number; row: number; distance: number }[] {
  const here = offsetToAxial(centre.col, centre.row);
  const out: { col: number; row: number; distance: number }[] = [];
  for (let row = centre.row - radius; row <= centre.row + radius; row++) {
    for (let col = centre.col - radius - 1; col <= centre.col + radius + 1; col++) {
      if (!state.layers.inBounds(col, row)) continue;
      const distance = hexDistance(here, offsetToAxial(col, row));
      if (distance <= radius) out.push({ col, row, distance });
    }
  }
  return out.sort((a, b) => a.distance - b.distance || a.row - b.row || a.col - b.col);
}

/** Console: a radius word, with a default and a cap so a query can't scan half the map. */
function radiusArg(args: readonly string[], index: number, fallback: number, max: number): number {
  const r = intArg(args, index, 'radius', fallback);
  if (r < 0 || r > max) throw new Error(`<radius> must be 0..${max}`);
  return r;
}

/**
 * Owns the base map layers: height, terrain, fertility, trees, water bodies and
 * hidden deposits. A coarse whole-map plan is made at game start; chunks are
 * filled in from it when first needed.
 */
export const worldModule = defineModule<WorldState, WorldConfig>({
  id: 'world',
  needs: ['time'],
  provides: ['world'],
  defaults: {
    widthChunks: 2,
    heightChunks: 2,
    terrains: [...GENERATED_TERRAINS],
    generator: 'continents',
    generation: {
      planCellTiles: 16,
      waterPercent: 40,
      mountainPercent: 14,
      northMountainBias: 120,
      climateStrength: 100,
      riverThreshold: 120,
      lakeMinDepth: 3,
      mineralScarcity: 100,
      starts: 1,
    },
    deposits: [],
    trees: { stages: 4, ticksPerStage: 3000, reseedPercent: 30 },
    fish: { stockPerTile: 2, maxStockPerBody: 20000, recoverPercentPerDay: 5 },
  },

  init(ctx) {
    const config = ctx.config;
    checkConfig(config);
    const { widthChunks, heightChunks } = config;
    const layers = new LayerRegistry({ widthChunks, heightChunks });
    const gen = { owner: 'world', generated: true } as const;
    const state: WorldState = {
      layers,
      height: layers.registerDense({ id: 'height', type: 'i16', ...gen }),
      terrain: layers.registerDense({ id: 'terrain', type: 'u8', ...gen }),
      fertility: layers.registerDense({ id: 'fertility', type: 'u8', ...gen }),
      trees: layers.registerDense({ id: 'trees', type: 'u8', ...gen }),
      waterBody: layers.registerDense({ id: 'water-body', type: 'u16', ...gen }),
      deposits: layers.registerSparse({ id: 'deposits', ...gen }),
      treeGrowth: layers.registerSparse({ id: 'tree-growth', owner: 'world' }),
      plan: null,
      starts: [],
      fish: new Uint32Array(1),
      fishCap: new Uint32Array(1),
      overviewSent: false,
    };
    // The map seed comes from the module's own generator, which is seeded from the game seed.
    const seed = ctx.rng.nextU32();

    if (config.generator === 'flat') {
      layers.setGenerator((index) => generateFlatChunk(state, config, seed, index));
      state.starts = [{ col: layers.widthTiles >> 1, row: layers.heightTiles >> 1 }];
      return state;
    }
    if (config.generator !== 'continents') throw new Error(`Unknown map generator "${config.generator}"`);

    const terrain = {} as Record<GeneratedTerrain, number>;
    for (const name of GENERATED_TERRAINS) terrain[name] = terrainId(config, name);
    const plan = buildPlan(seed, layers.widthTiles, layers.heightTiles, config.generation);
    state.plan = plan;
    state.starts = plan.starts;

    // Fish: every body starts full, capped by its size.
    state.fish = new Uint32Array(plan.bodyCount);
    state.fishCap = new Uint32Array(plan.bodyCount);
    const area = new Float64Array(plan.bodyCount);
    for (let c = 0; c < plan.w * plan.h; c++) {
      const b = plan.body[c]!;
      if (!b) continue;
      area[b] =
        area[b]! + (plan.kind[c] === CELL_LAND ? plan.cellTiles * 2 : plan.cellTiles * plan.cellTiles);
    }
    for (let b = 1; b < plan.bodyCount; b++) {
      state.fishCap[b] = Math.min(
        config.fish.maxStockPerBody,
        Math.floor(area[b]! * config.fish.stockPerTile),
      );
      state.fish[b] = state.fishCap[b]!;
    }

    const input: ChunkGenInput = {
      seed,
      plan,
      widthChunks,
      heightTiles: layers.heightTiles,
      terrain,
      deposits: config.deposits,
      depositTerrains: config.deposits.map((d) => d.terrains.map((t) => terrainId(config, t))),
      mineralScarcity: config.generation.mineralScarcity,
      trees: config.trees,
    };
    layers.setGenerator((index) => fillChunk(state, input, index));
    return state;
  },

  provide: (state, ctx) => {
    const config = ctx.config;
    const { layers } = state;
    return {
      world: {
        size: layers.size,
        layers,
        terrainId: (name) => terrainId(config, name),
        starts: state.starts,
        climate: (col, row) => climateAt(state, col, row),
        depositKinds: config.deposits.map((d) => d.name),
        deposit(col, row) {
          if (!layers.inBounds(col, row)) return null;
          const v = state.deposits.get(col, row);
          return v === undefined ? null : { kind: v >>> 16, amount: v & 0xffff };
        },
        mine: (col, row, amount) => mine(state, col, row, amount),
        matureTreeStage: config.trees.stages,
        takeTree: (col, row) => takeTree(state, ctx, col, row),
        plantTree: (col, row) => plantTree(state, ctx, col, row),
        fishStock: (body) => state.fish[body] ?? 0,
        takeFish: (body, amount) => takeFish(state, body, amount),
      },
    };
  },

  commands: {
    // Debug and test commands, sent from the dev console. Data is untrusted:
    // anything malformed is dropped the same way on every machine.
    'world/takeTree': (state, data, ctx) => {
      const t = tileData(state, data);
      if (t) takeTree(state, ctx, t.col, t.row);
    },
    'world/plantTree': (state, data, ctx) => {
      const t = tileData(state, data);
      if (t) plantTree(state, ctx, t.col, t.row);
    },
    'world/mine': (state, data) => {
      const t = tileData(state, data);
      const amount = intField(data, 'amount');
      if (t && amount !== null) mine(state, t.col, t.row, amount);
    },
    'world/takeFish': (state, data) => {
      const body = intField(data, 'body');
      const amount = intField(data, 'amount');
      if (body !== null && amount !== null) takeFish(state, body, amount);
    },
  },

  console: {
    fell: {
      help: 'Fell the mature tree on a tile (it may reseed by itself)',
      usage: '<col> <row>',
      command: 'world/takeTree',
      parse: tileParse,
    },
    plant: {
      help: 'Plant a sapling on an empty land tile; it grows through the stages',
      usage: '<col> <row>',
      command: 'world/plantTree',
      parse: tileParse,
    },
    mine: {
      help: 'Take an amount from the hidden deposit on a tile',
      usage: '<col> <row> <amount>',
      command: 'world/mine',
      parse: (args) => (
        maxArgs(args, 3),
        {
          col: minArg(args, 0, 'col', 0),
          row: minArg(args, 1, 'row', 0),
          amount: minArg(args, 2, 'amount', 1),
        }
      ),
    },
    catch: {
      help: 'Catch fish from a water body (see the water body in `tile` or `fish`)',
      usage: '<body> <amount>',
      command: 'world/takeFish',
      parse: (args) => (
        maxArgs(args, 2),
        { body: minArg(args, 0, 'body', 1), amount: minArg(args, 1, 'amount', 1) }
      ),
    },
  },

  on: {
    'time/wake': (state, { topic, data }, ctx) => {
      if (topic !== TREE_WAKE) return;
      const width = state.layers.widthTiles;
      const col = data % width;
      const row = (data - col) / width;
      const stage = state.trees.get(col, row) + 1;
      state.trees.set(col, row, stage);
      if (stage < ctx.config.trees.stages) {
        const time = ctx.service('time');
        time.wakeAt(time.now() + ctx.config.trees.ticksPerStage, TREE_WAKE, data);
      } else {
        state.treeGrowth.delete(col, row);
      }
    },
    'time/dayStarted': (state, _payload, ctx) => {
      const pct = ctx.config.fish.recoverPercentPerDay;
      for (let b = 1; b < state.fish.length; b++) {
        const missing = state.fishCap[b]! - state.fish[b]!;
        if (missing > 0) state.fish[b] = state.fish[b]! + Math.max(1, Math.floor((missing * pct) / 100));
      }
    },
  },

  queries: {
    map: {
      help: 'Map size in tiles and chunks, start positions, deposit kinds',
      run: (state, _args, ctx) => ({
        widthTiles: state.layers.widthTiles,
        heightTiles: state.layers.heightTiles,
        ...state.layers.size,
        starts: state.starts.map((s) => ({ ...s })),
        depositKinds: ctx.config.deposits.map((d) => d.name),
      }),
    },
    tile: {
      help: "One tile's terrain, height, tree, climate, water body and fish, fertility and hidden deposit",
      usage: '<col> <row>',
      run(state, args, ctx) {
        maxArgs(args, 2);
        const { col, row } = tileArgs(state, args, 0);
        const deposit = state.deposits.get(col, row);
        const waterBody = state.waterBody.get(col, row);
        return {
          col,
          row,
          terrain: ctx.config.terrains[state.terrain.get(col, row)] ?? null,
          height: state.height.get(col, row),
          tree: state.trees.get(col, row),
          treeGrowing: state.treeGrowth.get(col, row) !== undefined,
          ...climateAt(state, col, row),
          fertility: state.fertility.get(col, row),
          waterBody,
          fish: waterBody ? (state.fish[waterBody] ?? 0) : null,
          deposit:
            deposit === undefined
              ? null
              : {
                  kind: ctx.config.deposits[deposit >>> 16]?.name ?? deposit >>> 16,
                  amount: deposit & 0xffff,
                },
        };
      },
    },
    fish: {
      help: 'Fish stock of one water body, or totals for all of them',
      usage: '[body]',
      run(state, args) {
        maxArgs(args, 1);
        if (args[0] === undefined) {
          let stock = 0;
          let cap = 0;
          for (let b = 1; b < state.fish.length; b++) {
            stock += state.fish[b]!;
            cap += state.fishCap[b]!;
          }
          return { bodies: Math.max(0, state.fish.length - 1), stock, cap };
        }
        const body = intArg(args, 0, 'body');
        if (body < 1 || body >= state.fish.length) throw new Error(`No water body ${body}`);
        return { body, stock: state.fish[body]!, cap: state.fishCap[body]! };
      },
    },
    find: {
      help: 'Nearest tile with a terrain, deposit kind, "tree" (mature) or "water" (default: around the first start)',
      usage: '<what> [col row] [radius=32]',
      run(state, args, ctx) {
        maxArgs(args, 4);
        const what = wordArg(args, 0, 'what');
        const centre = tileArgs(state, args, 1, state.starts[0] ?? { col: 0, row: 0 });
        const radius = radiusArg(args, 3, 32, 128);
        const terrain = ctx.config.terrains.indexOf(what);
        const kind = ctx.config.deposits.findIndex((d) => d.name === what);
        let test: (col: number, row: number) => boolean;
        if (what === 'tree') test = (c, r) => state.trees.get(c, r) === ctx.config.trees.stages;
        else if (what === 'water') test = (c, r) => state.waterBody.get(c, r) > 0;
        else if (terrain >= 0) test = (c, r) => state.terrain.get(c, r) === terrain;
        else if (kind >= 0) test = (c, r) => (state.deposits.get(c, r) ?? -1) >>> 16 === kind;
        else throw new Error(`Unknown <what> "${what}": a terrain, a deposit kind, tree or water`);
        return tilesAround(state, centre, radius).find((t) => test(t.col, t.row)) ?? null;
      },
    },
    area: {
      help: 'What lies around a tile: terrain counts, trees, water bodies and hidden deposits',
      usage: '<col> <row> [radius=6]',
      run(state, args, ctx) {
        maxArgs(args, 3);
        const centre = tileArgs(state, args, 0);
        const radius = radiusArg(args, 2, 6, 32);
        const terrains: Record<string, number> = {};
        const deposits: Record<string, { tiles: number; amount: number }> = {};
        const bodies = new Set<number>();
        let matureTrees = 0;
        let youngTrees = 0;
        let fertility = 0;
        const tiles = tilesAround(state, centre, radius);
        for (const { col, row } of tiles) {
          const name = ctx.config.terrains[state.terrain.get(col, row)] ?? '?';
          terrains[name] = (terrains[name] ?? 0) + 1;
          const tree = state.trees.get(col, row);
          if (tree === ctx.config.trees.stages) matureTrees++;
          else if (tree > 0) youngTrees++;
          fertility += state.fertility.get(col, row);
          const body = state.waterBody.get(col, row);
          if (body) bodies.add(body);
          const d = state.deposits.get(col, row);
          if (d !== undefined) {
            const kind = ctx.config.deposits[d >>> 16]?.name ?? String(d >>> 16);
            const entry = (deposits[kind] ??= { tiles: 0, amount: 0 });
            entry.tiles++;
            entry.amount += d & 0xffff;
          }
        }
        return {
          ...centre,
          radius,
          tiles: tiles.length,
          terrains,
          matureTrees,
          youngTrees,
          averageFertility: Math.floor(fertility / Math.max(1, tiles.length)),
          waterBodies: [...bodies].sort((a, b) => a - b),
          deposits,
        };
      },
    },
    'world-stats': {
      help: 'Chunks the game has changed, trees growing back, fish left in all waters',
      stat: true,
      run(state) {
        let stock = 0;
        let cap = 0;
        for (let b = 1; b < state.fish.length; b++) {
          stock += state.fish[b]!;
          cap += state.fishCap[b]!;
        }
        return {
          changedChunks: state.layers.changedChunkCount(),
          treesGrowing: state.treeGrowth.tiles().length,
          fish: { stock, cap },
        };
      },
    },
  },

  hash(state, h) {
    h.u32(state.plan?.digest ?? hashString('flat'));
    h.bytes(state.fish);
    state.layers.hash(h);
  },

  snapshot(state, ctx): WorldSnapshot {
    const { widthChunks, heightChunks } = state.layers.size;
    const snapshot: WorldSnapshot = {
      widthChunks,
      heightChunks,
      chunks: state.layers.takeDirtyChunks().map((index) => chunkData(state, index)),
    };
    if (!state.overviewSent) {
      state.overviewSent = true;
      snapshot.terrains = [...ctx.config.terrains];
      snapshot.overview = state.plan ? overviewOf(state.plan, ctx.config) : null;
      snapshot.starts = state.starts.map((s) => ({ ...s }));
      snapshot.depositKinds = ctx.config.deposits.map((d) => d.name);
      snapshot.matureTreeStage = ctx.config.trees.stages;
    }
    return snapshot;
  },
});
