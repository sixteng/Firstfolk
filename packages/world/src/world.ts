import { defineModule, fixedState, hashString, intArg, maxArgs, rotationArg, wordArg } from '@game/sim';
import {
  ANY_MOUNTAIN_BUILDING,
  BuildRules,
  BUILD_KINDS,
  isBuildKind,
  type BuildConfig,
  type BuildKind,
  type BuildRejection,
  type BuildVeto,
} from './build';
import { findStartIron, generateChunk, startHasRoom, type ChunkGenInput } from './gen/chunk';
import { hash2 } from './gen/noise';
import {
  buildPlan,
  CELL_LAKE,
  CELL_LAND,
  CELL_OCEAN,
  MOUNTAIN_LEVEL,
  type IronFinder,
  type Plan,
  type StartCheck,
} from './gen/plan';
import {
  GENERATED_TERRAINS,
  type DepositConfig,
  type FishConfig,
  type GeneratedTerrain,
  type GenerationSettings,
  type TreeConfig,
} from './gen/settings';
import { hexDistance, neighbor, offsetSteps, offsetToAxial, type Offset } from './hex';
import { levelPad } from './pad';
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
  /** World's own placement rules: ground and slope. */
  build: BuildConfig;
  /**
   * Surface hints: in percent, how many deposits of `hidden` kinds show a sign
   * above ground at their richest tile (rusty rocks over iron). 0 = none.
   */
  surfaceHintPercent: number;
  /**
   * Cliffs: a step between neighbouring tiles that changes height by more
   * than this can't be walked, and no building stands where its pad would
   * touch one. Pathfinding applies it to every travel profile.
   */
  cliffStep: number;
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
  /** Per deposit kind: lies underground, so players only learn of it by prospecting. */
  readonly hiddenDeposits: readonly boolean[];
  /** How much deposits hold in this game, in percent of the listed amounts (GenerationSettings.depositPercent). */
  readonly depositPercent: number;
  /** The hidden deposit at a tile, or null. */
  deposit(col: number, row: number): DepositInfo | null;
  /** Whether deposits of a kind can be seen without prospecting: they show above ground (config `visible`) or the game doesn't hide them. */
  depositVisible(kind: number): boolean;
  /** Take up to `amount` from the deposit at a tile. Returns how much was taken. */
  mine(col: number, row: number, amount: number): number;
  /** Growth stage that counts as a mature, fellable tree. */
  readonly matureTreeStage: number;
  /** Fell a mature tree. The tile may reseed by itself. False if there was none. */
  takeTree(col: number, row: number): boolean;
  /**
   * Something was built on a tile: remove its tree at any growth stage and stop
   * it growing back. False if there was nothing to clear.
   */
  clearTree(col: number, row: number): boolean;
  /** Plant a sapling on an empty land tile. False if the tile can't take one. */
  plantTree(col: number, row: number): boolean;
  /** Fish left in a water body (see the "water-body" layer). */
  fishStock(body: number): number;
  /** Catch up to `amount` fish from a water body. Returns how many were caught. */
  takeFish(body: number, amount: number): number;
  /**
   * Add a "can I build here?" rule. Call from init. Every module whose state
   * makes a tile unbuildable adds one, so place commands and the UI's preview
   * ask the same question.
   */
  addBuildVeto(veto: BuildVeto): void;
  /** Height step between neighbours above which nobody can walk: a cliff (see WorldConfig.cliffStep). */
  readonly cliffStep: number;
  /**
   * Why a tile can't take a thing of this kind (a reason code), or null if it
   * can. `type` names the exact thing (a building type), for rules about what
   * rather than only where: unlocks, and mountain ground taking only some.
   */
  canBuild(col: number, row: number, kind: BuildKind, type?: string, rotation?: number): string | null;
  /** The same for people who are not the player: only the ground and what stands there count. */
  othersCanBuild(col: number, row: number, kind: BuildKind, type?: string): string | null;
  /**
   * For place commands: true if the tile takes it. A false answer is kept in
   * the snapshot so the player's HUD can say why the command did nothing.
   */
  permitBuild(col: number, row: number, kind: BuildKind, type?: string, rotation?: number): boolean;
  /**
   * A place command another module's own rule turned down (a mine with no
   * known find): kept with the build rules' rejections for the player's HUD.
   */
  rejectBuild(col: number, row: number, kind: BuildKind, reason: string): void;
  /**
   * A building (house, depot, workplace) now stands on a tile. World picks its
   * door, a free neighbour settlers go in and out by, clears the trees from the
   * tile and its yard (the six neighbours) and keeps them from growing back.
   * Travel profiles with an `entryLayer` then enter and leave the tile only
   * through the door. Returns the door's direction (0..5, as in
   * AXIAL_DIRECTIONS), or -1 if no neighbour can be a door: the tile then stays
   * open to walk through. The other five neighbours become walls (the art is
   * wider than a tile): nobody walks onto them while the building stands.
   * The ground is levelled first: the tile and its neighbours become one flat
   * pad, the ring beyond eases into it (see levelPad). Water and other
   * buildings' pads keep their height.
   *
   * `rotation` (0..5 steps of 60°, see doorOfRotation) fixes the door: the
   * player turned the building. Left out, World tries the doors best first.
   */
  occupy(col: number, row: number, rotation?: number): number;
  /**
   * The rotation a building placed here would stand in (0..5), or -1 if it
   * would get no door: `rotation` itself if that door is free, else -1; left
   * out, the one World would pick. For the placement preview.
   */
  facingFor(col: number, row: number, rotation?: number): number;
  /** The building on a tile is gone: the tile is open again. */
  vacate(col: number, row: number): void;
  /** The door tile of the building on a tile, or null if none stands there. */
  doorOf(col: number, row: number): Offset | null;
}

declare module '@game/sim' {
  interface Services {
    world: WorldService;
  }
  interface SimEvents {
    /** A building went up on, or came down from, a tile: paths through it may have changed. */
    'world/footprint': { col: number; row: number; occupied: boolean };
  }
}

/**
 * Layer of building footprints: 0 = open ground, 1..6 = a building stands
 * here and its door is the neighbour in direction value - 1, FOOTPRINT_WALL =
 * next to a building and under its walls (the art is wider than one tile):
 * nobody walks onto it. The door tile itself stays open.
 */
export const FOOTPRINT_LAYER = 'footprint';
/** Footprint value of a tile beside a building that is not its door. */
export const FOOTPRINT_WALL = 7;

const isCentre = (v: number) => v >= 1 && v <= 6;

/** Door directions to try, best first: the front faces south (the camera), then the sides, then the back. */
const DOOR_ORDER = [4, 5, 3, 0, 2, 1] as const;

/**
 * A building's rotation and its door. Rotation 0 is the default look, front
 * to the camera, door to the south-west (direction 4); each step turns it 60°
 * anticlockwise seen from above, and its door with it, as directions count.
 */
export const doorOfRotation = (rotation: number): number => (rotation + 4) % 6;
export const rotationOfDoor = (door: number): number => (door + 2) % 6;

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
  /**
   * Tiles with a tree growth wake-up booked, so a tile never grows twice as fast:
   * 1 = growing, 0 = cleared, the booked wake-up only ends the entry.
   */
  treeGrowth: SparseLayerWriter;
  /** 1 where a felled tree left a stump that hasn't rotted yet. Looks only, but game state. */
  stumps: DenseLayerWriter;
  /** Per deposit kind: shown above ground, and its smallest starting amount (for depletion looks). */
  visibleDeposits: boolean[];
  depositMin: number[];
  /** Per deposit kind: lies underground (see DepositConfig.hidden). */
  hiddenDeposits: boolean[];
  /** Surface hints: percent of hidden deposits that show one, and the salt that picks them. */
  hintPercent: number;
  hintSalt: number;
  /** Null for the flat test map. */
  plan: Plan | null;
  starts: Offset[];
  fish: Uint32Array;
  fishCap: Uint32Array;
  /** Placement vetoes and recent rejections. */
  build: BuildRules;
  /** See FOOTPRINT_LAYER. */
  footprint: DenseLayerWriter;
}

/** One chunk as the renderer gets it. */
export interface WorldChunkData {
  index: number;
  height: LayerArray | null;
  terrain: LayerArray | null;
  trees: LayerArray | null;
  /** Pairs of (local tile index, (kind << 16) | amount). For debug views only: deposits are hidden. */
  deposits: Int32Array;
  /**
   * Deposits that show above ground (stone outcrops): triples of (local tile
   * index, kind, depletion stage 0..3). Stage 0 until a tile is mined below its
   * kind's smallest starting amount, then 1..3 as it runs out.
   */
  outcrops: Int32Array;
  /**
   * Surface hints over hidden deposits, seen by every player: pairs of (local
   * tile index, deposit kind). A deposit shows one at its richest tile, if the
   * map's hint roll picks it. Looks only: a hint moves if that tile is mined down.
   */
  hints: Int32Array;
  /** Other modules' layers marked `shown`, by layer id, where the chunk holds data. */
  layers: Record<string, LayerArray>;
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
  /** Where the HQ may go: within `radius` tiles of a start. Left out when it may go anywhere. */
  startZone?: { radius: number; starts: Offset[] };
  depositKinds?: string[];
  matureTreeStage?: number;
  /** Chunks changed by the game since the previous snapshot. */
  chunks: WorldChunkData[];
  /** The most recent place commands the build rules turned down, oldest first. */
  rejections: BuildRejection[];
}

export const TREE_WAKE = 'world/tree';
export const STUMP_WAKE = 'world/stump';
const DEFAULT_STUMP_TICKS = 9000;

/** How far a visible deposit tile looks used up, 0 (full) to 3 (nearly gone). */
function depletionStage(amount: number, min: number): number {
  if (amount >= min) return 0;
  return Math.min(3, 1 + Math.floor(((min - amount) * 3) / min));
}

function terrainId(config: WorldConfig, name: string): number {
  const id = config.terrains.indexOf(name);
  if (id < 0) throw new Error(`Unknown terrain "${name}"`);
  return id;
}

const depositPercentOf = (config: WorldConfig): number => config.generation.depositPercent ?? 100;

function checkConfig(config: WorldConfig): void {
  const { widthChunks, heightChunks, generation: g, trees, fish } = config;
  const posInt = (v: number) => Number.isInteger(v) && v >= 1;
  const pct = (v: number) => Number.isInteger(v) && v >= 0 && v <= 100;
  if (!posInt(widthChunks) || !posInt(heightChunks)) throw new Error('World must be at least one chunk');
  if (!pct(g.waterPercent) || !pct(g.mountainPercent) || !pct(config.surfaceHintPercent))
    throw new Error('Percentages must be 0..100');
  if (!Number.isInteger(g.ruggedness) || g.ruggedness < 0 || g.ruggedness > 200) {
    throw new Error('ruggedness must be 0..200');
  }
  const iron = g.startIronDistance ?? 0;
  if (!Number.isInteger(iron) || (iron !== 0 && (iron < 24 || iron > 60))) {
    throw new Error('startIronDistance must be 0 or 24..60');
  }
  if (!(g.riverThreshold > 0) || !posInt(g.lakeMinDepth) || !posInt(g.mineralScarcity)) {
    throw new Error('riverThreshold, lakeMinDepth and mineralScarcity must be positive');
  }
  if (!posInt(trees.stages) || trees.stages > 255 || !posInt(trees.ticksPerStage)) {
    throw new Error('trees.stages must be 1..255 and trees.ticksPerStage positive');
  }
  if (trees.stumpTicks !== undefined && !(Number.isInteger(trees.stumpTicks) && trees.stumpTicks >= 0)) {
    throw new Error('trees.stumpTicks must be a non-negative integer');
  }
  for (const key of ['depositPercent', 'startStonePercent'] as const) {
    const v = g[key];
    if (v !== undefined && !(posInt(v) && v <= 1000)) throw new Error(`${key} must be 1..1000`);
  }
  if (!pct(fish.recoverPercentPerDay) || fish.stockPerTile < 0) throw new Error('Bad fish config');
  if (!Number.isInteger(config.build.maxSlope) || config.build.maxSlope < 0) {
    throw new Error('build.maxSlope must be a non-negative integer');
  }
  for (const t of config.build.unbuildableTerrains) terrainId(config, t);
  const mountain = config.build.mountain;
  for (const t of mountain.terrains) terrainId(config, t);
  if (!Number.isInteger(mountain.maxSlope) || mountain.maxSlope < 0) {
    throw new Error('build.mountain.maxSlope must be a non-negative integer');
  }
  for (const only of mountain.only) {
    if (!mountain.buildings.includes(only))
      throw new Error(`build.mountain.only: "${only}" must be in build.mountain.buildings too`);
  }
  const zone = config.build.startZoneRadius;
  if (zone !== undefined && !(Number.isInteger(zone) && zone >= 0)) {
    throw new Error('build.startZoneRadius must be a non-negative integer');
  }
  if (!Number.isInteger(config.cliffStep) || config.cliffStep < 1) {
    throw new Error('cliffStep must be a positive integer');
  }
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

/** An amount the deposit list gives, at the game's deposit size. Never 0: a deposit tile holds something. */
const scaledAmount = (amount: number, percent: number): number =>
  Math.min(0xffff, Math.max(1, Math.floor((amount * percent) / 100)));

/** Write a generated chunk into the layers. */
function fillChunk(state: WorldState, input: ChunkGenInput, index: number, depositPercent: number): void {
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
    const amount = scaledAmount(value & 0xffff, depositPercent);
    state.deposits.set(
      baseCol + (i & (CHUNK_SIZE - 1)),
      baseRow + (i >> CHUNK_SHIFT),
      (value & ~0xffff) | amount,
    );
  }
}

/** Whether a tile is the iron a start always sees (`Plan.iron`). */
function startHint(plan: Plan | null, col: number, row: number): boolean {
  const iron = plan?.iron;
  if (!iron) return false;
  for (let k = 0; k + 2 < iron.length; k += 3) if (iron[k] === col && iron[k + 1] === row) return true;
  return false;
}

/**
 * Whether a hidden deposit tile shows a surface hint: it is its deposit's
 * richest tile (no neighbour of the same kind in its chunk holds more; ties go
 * to the lower tile) and the map's roll for it falls under the percentage.
 * Deposits never cross a chunk edge, so only tiles of the chunk are compared.
 * A start's own iron always shows.
 */
function hintAt(state: WorldState, col: number, row: number, value: number): boolean {
  if (startHint(state.plan, col, row)) return true;
  if (hash2(state.hintSalt, col, row) % 100 >= state.hintPercent) return false;
  const kind = value >>> 16;
  const amount = value & 0xffff;
  const steps = offsetSteps(row);
  for (let d = 0; d < 6; d++) {
    const nc = col + steps[d]![0];
    const nr = row + steps[d]![1];
    if (nc >> CHUNK_SHIFT !== col >> CHUNK_SHIFT || nr >> CHUNK_SHIFT !== row >> CHUNK_SHIFT) continue;
    if (!state.layers.inBounds(nc, nr)) continue;
    const other = state.deposits.get(nc, nr);
    if (other === undefined || other >>> 16 !== kind) continue;
    const more = other & 0xffff;
    if (more > amount || (more === amount && (nr < row || (nr === row && nc < col)))) return false;
  }
  return true;
}

/** One chunk for the renderer. Generates it if needed, which never changes the state hash. */
/**
 * The worlds whose overview went out in a snapshot already. View only, so it is kept
 * outside the state: a game loaded from a save sends it again.
 */
const overviewSent = new WeakSet<WorldState>();

export function chunkData(state: WorldState, index: number): WorldChunkData {
  // Generate first: the deposits below are read tile by tile, which wouldn't.
  state.layers.ensureChunk(index);
  const width = state.layers.widthTiles;
  const baseCol = (index % state.layers.size.widthChunks) << CHUNK_SHIFT;
  const baseRow = Math.floor(index / state.layers.size.widthChunks) << CHUNK_SHIFT;
  const tiles = state.deposits.tilesInChunk(index);
  const deposits = new Int32Array(tiles.length * 2);
  const outcrops: number[] = [];
  const hints: number[] = [];
  tiles.forEach((t, k) => {
    const col = t % width;
    const row = (t - col) / width;
    const local = ((row - baseRow) << CHUNK_SHIFT) | (col - baseCol);
    const value = state.deposits.get(col, row)!;
    deposits[2 * k] = local;
    deposits[2 * k + 1] = value;
    const kind = value >>> 16;
    if (state.visibleDeposits[kind])
      outcrops.push(local, kind, depletionStage(value & 0xffff, state.depositMin[kind]!));
    if (state.hiddenDeposits[kind] && state.hintPercent > 0 && hintAt(state, col, row, value))
      hints.push(local, kind);
  });
  const layers: Record<string, LayerArray> = {};
  for (const layer of state.layers.shownLayers()) {
    const data = layer.chunk(index);
    if (data) layers[layer.id] = data.slice();
  }
  return {
    index,
    height: state.height.chunk(index)?.slice() ?? null,
    terrain: state.terrain.chunk(index)?.slice() ?? null,
    trees: state.trees.chunk(index)?.slice() ?? null,
    deposits,
    outcrops: Int32Array.from(outcrops),
    hints: Int32Array.from(hints),
    layers,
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

/** Temperature and moisture at a tile, from the plan. */
function climateAt(state: WorldState, col: number, row: number): { temperature: number; moisture: number } {
  const plan = state.plan;
  if (!plan) return { temperature: 128, moisture: 128 };
  const c =
    Math.min(plan.h - 1, Math.max(0, row) >> plan.cellShift) * plan.w +
    Math.min(plan.w - 1, Math.max(0, col) >> plan.cellShift);
  return { temperature: plan.temp[c]!, moisture: plan.moist[c]! };
}

/** A tile from console arguments at `index`, `index + 1`; it must be on the map. */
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

/**
 * World's own build rule: on the map, buildable ground, not too steep, no
 * cliff at the edge of the pad (the tile and its six neighbours), and on
 * mountain ground only the building types that belong there.
 */
function groundVeto(state: WorldState, config: WorldConfig): BuildVeto {
  const unbuildable = new Set(config.build.unbuildableTerrains.map((t) => terrainId(config, t)));
  const water = new Set(['deep-water', 'shallow-water'].map((t) => config.terrains.indexOf(t)));
  const mountain = config.build.mountain;
  const mountainTerrains = new Set(mountain.terrains.map((t) => terrainId(config, t)));
  const mountainBuildings = new Set(mountain.buildings);
  const mountainOnly = new Set(mountain.only);
  const { cliffStep } = config;
  return {
    id: 'world/ground',
    priority: 0,
    anyone: true,
    check(col, row, kind, type) {
      const { layers } = state;
      if (!layers.inBounds(col, row)) return 'off-map';
      const t = state.terrain.get(col, row);
      if (unbuildable.has(t)) return water.has(t) ? 'water' : 'bad-ground';
      let maxSlope = config.build.maxSlope;
      if (mountainTerrains.has(t)) {
        // A building, or another kind that names a mountain type (the mountain depot).
        const allowed =
          type === ANY_MOUNTAIN_BUILDING
            ? kind === 'building'
            : type !== undefined && mountainBuildings.has(type);
        if (!allowed || (kind !== 'building' && !mountainOnly.has(type!))) return 'mountain';
        maxSlope = mountain.maxSlope;
      } else if (type !== undefined && mountainOnly.has(type)) return 'not-mountain';
      const h = state.height.get(col, row);
      for (let dir = 0; dir < 6; dir++) {
        const n = neighbor(col, row, dir);
        if (!layers.inBounds(n.col, n.row)) continue;
        const nh = state.height.get(n.col, n.row);
        if (Math.abs(nh - h) > maxSlope) return 'too-steep';
        // The pad levels the neighbours too: none of them may stand at a cliff edge.
        if (water.has(state.terrain.get(n.col, n.row))) continue;
        for (let d2 = 0; d2 < 6; d2++) {
          const o = neighbor(n.col, n.row, d2);
          if (!layers.inBounds(o.col, o.row) || water.has(state.terrain.get(o.col, o.row))) continue;
          if (Math.abs(state.height.get(o.col, o.row) - nh) > cliffStep) return 'cliff';
        }
      }
      return null;
    },
  };
}

/**
 * The start zone: the HQ goes within `startZoneRadius` tiles of a start
 * position, so the fair start the map made (clay, iron, salt in reach) is the
 * one the player gets. Runs after the other rules, so "already founded" and
 * bad ground win.
 */
function startZoneVeto(state: WorldState, radius: number): BuildVeto {
  return {
    id: 'world/start-zone',
    priority: 300,
    check(col, row, kind) {
      if (kind !== 'hq' || radius <= 0 || state.starts.length === 0) return null;
      return startZoneDistance(state.starts, col, row) <= radius ? null : 'outside-start-zone';
    },
  };
}

/** Steps from a tile to the nearest start position. */
function startZoneDistance(starts: readonly Offset[], col: number, row: number): number {
  const here = offsetToAxial(col, row);
  let best = Infinity;
  for (const s of starts) best = Math.min(best, hexDistance(here, offsetToAxial(s.col, s.row)));
  return best;
}

/** A building's kind word in console queries: "building" or "building:<type>". */
function kindArg(args: readonly string[], index: number): { kind: BuildKind; type?: string } {
  const word = wordArg(args, index, 'kind');
  const [kind, type] = word.split(':', 2) as [string, string | undefined];
  if (!isBuildKind(kind))
    throw new Error(`<kind> must be ${BUILD_KINDS.join(', ')} (building:<type> for a building type)`);
  return type ? { kind, type } : { kind };
}

/** The building standing on a neighbour of this tile whose door this tile is, as true/false. */
function isDoor(state: WorldState, col: number, row: number): boolean {
  const steps = offsetSteps(row);
  for (let d = 0; d < 6; d++) {
    const nc = col + steps[d]![0];
    const nr = row + steps[d]![1];
    if (!state.layers.inBounds(nc, nr)) continue;
    const v = state.footprint.get(nc, nr);
    if (!isCentre(v)) continue;
    const back = offsetSteps(nr)[v - 1]!;
    if (nc + back[0] === col && nr + back[1] === row) return true;
  }
  return false;
}

/**
 * The doorstep of a building: the tile one step further out than its door, in
 * the same direction. It is kept free of walls, so the door always opens onto
 * open ground and no ring of buildings can close it off.
 */
function isFront(state: WorldState, col: number, row: number): boolean {
  const steps = offsetSteps(row);
  for (let d = 0; d < 6; d++) {
    // The door would be the neighbour opposite d's way back: one step from the front towards the building.
    const dc = col + steps[d]![0];
    const dr = row + steps[d]![1];
    if (!state.layers.inBounds(dc, dr)) continue;
    const back = offsetSteps(dr)[d]!;
    const cc = dc + back[0];
    const cr = dr + back[1];
    if (!state.layers.inBounds(cc, cr)) continue;
    const v = state.footprint.get(cc, cr);
    // The building's door is in direction v - 1, which points back the way we came: (d + 3) % 6.
    if (isCentre(v) && v - 1 === (d + 3) % 6) return true;
  }
  return false;
}

/**
 * Where a building on this tile would have its door: a direction from
 * DOOR_ORDER, or -1. With a rotation, only that rotation's door.
 */
function doorFor(
  state: WorldState,
  water: ReadonlySet<number>,
  col: number,
  row: number,
  rotation?: number,
): number {
  const steps = offsetSteps(row);
  for (const d of rotation === undefined ? DOOR_ORDER : [doorOfRotation(rotation)]) {
    const nc = col + steps[d]![0];
    const nr = row + steps[d]![1];
    if (!state.layers.inBounds(nc, nr)) continue;
    if (state.footprint.get(nc, nr) !== 0 || water.has(state.terrain.get(nc, nr))) continue;
    // Its doorstep, one more step out, must be open land too.
    const [fc, fr] = [nc + offsetSteps(nr)[d]![0], nr + offsetSteps(nr)[d]![1]];
    if (!state.layers.inBounds(fc, fr)) continue;
    if (state.footprint.get(fc, fr) !== 0 || water.has(state.terrain.get(fc, fr))) continue;
    return d;
  }
  return -1;
}

/** Terrain indices of water: no building, door or doorstep there. */
const waterOf = (config: WorldConfig): ReadonlySet<number> =>
  new Set([config.terrains.indexOf('deep-water'), config.terrains.indexOf('shallow-water')]);

/** The rotation a building on this tile would stand in, or -1 (see WorldService.facingFor). */
function facingAt(
  state: WorldState,
  water: ReadonlySet<number>,
  col: number,
  row: number,
  rotation?: number,
): number {
  if (!state.layers.inBounds(col, row)) return -1;
  const door = doorFor(state, water, col, row, rotation);
  return door < 0 ? -1 : rotationOfDoor(door);
}

/** In a building's yard: on a building, its walls or its door. Trees don't grow there. */
function inYard(state: WorldState, col: number, row: number): boolean {
  if (state.footprint.get(col, row) !== 0) return true;
  const steps = offsetSteps(row);
  for (let d = 0; d < 6; d++) {
    const nc = col + steps[d]![0];
    const nr = row + steps[d]![1];
    if (state.layers.inBounds(nc, nr) && isCentre(state.footprint.get(nc, nr))) return true;
  }
  return false;
}

/** Open tiles a doorstep must reach for its building to count as reachable. */
const OPEN_REACH = 40;

/**
 * Whether a building on (col, row) would shut some doorstep nearby, its own
 * included, into a pocket of fewer than OPEN_REACH open tiles. The doorstep
 * rule alone keeps a door from opening onto a wall, but a ring of walls a step
 * further out can still close a few tiles in.
 */
function sealsPocket(
  state: WorldState,
  water: ReadonlySet<number>,
  col: number,
  row: number,
  door: number,
): boolean {
  const { layers } = state;
  const w = layers.widthTiles;
  const steps = offsetSteps(row);
  const blocked = new Set<number>([row * w + col]);
  for (let d = 0; d < 6; d++) if (d !== door) blocked.add((row + steps[d]![1]) * w + col + steps[d]![0]);
  const open = (c: number, r: number) =>
    layers.inBounds(c, r) &&
    !blocked.has(r * w + c) &&
    state.footprint.get(c, r) === 0 &&
    !water.has(state.terrain.get(c, r));
  const reaches = (c: number, r: number): boolean => {
    if (!open(c, r)) return false;
    const seen = new Set<number>([r * w + c]);
    const queue = [c, r];
    for (let i = 0; i < queue.length && seen.size < OPEN_REACH; i += 2) {
      const qc = queue[i]!;
      const qr = queue[i + 1]!;
      const around = offsetSteps(qr);
      for (let d = 0; d < 6; d++) {
        const nc = qc + around[d]![0];
        const nr = qr + around[d]![1];
        if (seen.has(nr * w + nc) || !open(nc, nr)) continue;
        seen.add(nr * w + nc);
        queue.push(nc, nr);
      }
    }
    return seen.size >= OPEN_REACH;
  };
  const doorstep = (c: number, r: number, dir: number): [number, number] => {
    const s1 = offsetSteps(r)[dir]!;
    const dc = c + s1[0];
    const dr = r + s1[1];
    const s2 = offsetSteps(dr)[dir]!;
    return [dc + s2[0], dr + s2[1]];
  };
  const [oc, or] = doorstep(col, row, door);
  if (!reaches(oc, or)) return true;
  // Buildings whose walls could meet the new ones: centres up to four steps away.
  const here = offsetToAxial(col, row);
  for (let r = row - 4; r <= row + 4; r++) {
    for (let c = col - 5; c <= col + 5; c++) {
      if (!layers.inBounds(c, r) || (c === col && r === row)) continue;
      const v = state.footprint.get(c, r);
      if (!isCentre(v) || hexDistance(here, offsetToAxial(c, r)) > 4) continue;
      const [fc, fr] = doorstep(c, r, v - 1);
      if (!reaches(fc, fr)) return true;
    }
  }
  return false;
}

/** World's footprint rule: settlers must still get in and out of every building. */
function footprintVeto(state: WorldState, water: ReadonlySet<number>): BuildVeto {
  return {
    id: 'world/footprint',
    priority: 10,
    anyone: true,
    check(col, row, _kind, _type, rotation) {
      // On a building or beside one (under its walls): too close.
      if (state.footprint.get(col, row) !== 0) return 'occupied';
      if (isDoor(state, col, row) || isFront(state, col, row)) return 'doorway';
      // The walls take the six tiles around: none of them may be another building's door or doorstep.
      const steps = offsetSteps(row);
      for (let d = 0; d < 6; d++) {
        const nc = col + steps[d]![0];
        const nr = row + steps[d]![1];
        if (!state.layers.inBounds(nc, nr)) continue;
        if (isDoor(state, nc, nr) || isFront(state, nc, nr)) return 'doorway';
      }
      const door = doorFor(state, water, col, row, rotation);
      if (door < 0) return 'no-door';
      if (sealsPocket(state, water, col, row, door)) return 'seals-in';
      return null;
    },
  };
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
      depositPercent: 100,
      startStonePercent: 100,
      starts: 1,
      startIronDistance: 0,
      ruggedness: 100,
    },
    deposits: [],
    trees: { stages: 4, ticksPerStage: 3000, reseedPercent: 30 },
    fish: { stockPerTile: 2, maxStockPerBody: 20000, recoverPercentPerDay: 5 },
    build: {
      unbuildableTerrains: ['deep-water', 'shallow-water'],
      maxSlope: 3,
      mountain: { terrains: [], buildings: [], only: [], maxSlope: 3 },
      startZoneRadius: 0,
    },
    surfaceHintPercent: 0,
    cliffStep: 4,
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
      stumps: layers.registerDense({ id: 'stumps', type: 'u8', owner: 'world', shown: true }),
      visibleDeposits: config.deposits.map((d) => d.visible === true),
      depositMin: config.deposits.map((d) => scaledAmount(d.minAmount, depositPercentOf(config))),
      hiddenDeposits: config.deposits.map((d) => d.hidden === true),
      hintPercent: config.surfaceHintPercent,
      hintSalt: 0,
      plan: null,
      starts: [],
      fish: new Uint32Array(1),
      fishCap: new Uint32Array(1),
      build: new BuildRules(),
      footprint: layers.registerDense({ id: FOOTPRINT_LAYER, type: 'u8', owner: 'world', shown: true }),
    };
    state.build.add(groundVeto(state, config));
    state.build.add(startZoneVeto(state, config.build.startZoneRadius ?? 0));
    state.build.add(
      footprintVeto(
        state,
        new Set(['deep-water', 'shallow-water'].map((t) => config.terrains.indexOf(t)).filter((t) => t >= 0)),
      ),
    );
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
    const inputFor = (plan: Plan): ChunkGenInput => ({
      seed,
      plan,
      widthChunks,
      heightTiles: layers.heightTiles,
      terrain,
      deposits: config.deposits,
      depositTerrains: config.deposits.map((d) => d.terrains.map((t) => terrainId(config, t))),
      mineralScarcity: config.generation.mineralScarcity,
      startStonePercent: config.generation.startStonePercent ?? 100,
      trees: config.trees,
      cliffStep: config.cliffStep,
      ruggedness: config.generation.ruggedness,
    });
    // A start must have room to grow on the ground, not just in the plan.
    const checkStart: StartCheck = (draft, start) =>
      startHasRoom(inputFor({ ...draft, starts: [start] }), start, config.build.maxSlope);
    const ironDistance = config.generation.startIronDistance ?? 0;
    const findIron: IronFinder | undefined =
      ironDistance > 0
        ? (draft, start) => findStartIron(inputFor(draft), start, ironDistance, config.build.maxSlope)
        : undefined;
    // Made from the seed and settings, read-only afterwards: saves leave it out.
    const plan = fixedState(
      buildPlan(seed, layers.widthTiles, layers.heightTiles, config.generation, checkStart, findIron),
    );
    state.plan = plan;
    state.starts = plan.starts;
    state.hintSalt = plan.digest;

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

    const input = inputFor(plan);
    layers.setGenerator((index) => fillChunk(state, input, index, depositPercentOf(config)));
    return state;
  },

  provide: (state, ctx) => {
    const config = ctx.config;
    const { layers } = state;
    const mature = config.trees.stages;
    const bookGrowth = (col: number, row: number) => {
      const time = ctx.service('time');
      state.treeGrowth.set(col, row, 1);
      time.wakeAt(time.now() + config.trees.ticksPerStage, TREE_WAKE, row * layers.widthTiles + col);
    };
    const water = waterOf(config);
    const mountain = config.terrains.indexOf('mountain');
    /** Remove a tile's tree and stump, and stop it growing back. */
    const clear = (col: number, row: number): boolean => {
      if (!layers.inBounds(col, row)) return false;
      const had = state.trees.get(col, row) !== 0;
      if (had) state.trees.set(col, row, 0);
      if (state.stumps.get(col, row) !== 0) state.stumps.set(col, row, 0);
      // The booked wake-up still comes; it finds the cleared mark and stops.
      if (state.treeGrowth.get(col, row) === 1) state.treeGrowth.set(col, row, 0);
      return had;
    };
    return {
      world: {
        size: layers.size,
        layers,
        terrainId: (name) => terrainId(config, name),
        starts: state.starts,
        climate: (col, row) => climateAt(state, col, row),
        depositPercent: depositPercentOf(config),
        depositKinds: config.deposits.map((d) => d.name),
        hiddenDeposits: [...state.hiddenDeposits],
        // Seen on the surface, or simply on the map in a game that doesn't hide it.
        depositVisible: (kind) => state.visibleDeposits[kind] === true || state.hiddenDeposits[kind] !== true,
        deposit(col, row) {
          if (!layers.inBounds(col, row)) return null;
          const v = state.deposits.get(col, row);
          return v === undefined ? null : { kind: v >>> 16, amount: v & 0xffff };
        },
        mine(col, row, amount) {
          if (!layers.inBounds(col, row) || !(amount > 0)) return 0;
          const v = state.deposits.get(col, row);
          if (v === undefined) return 0;
          const left = v & 0xffff;
          const taken = Math.min(left, Math.floor(amount));
          if (taken === left) state.deposits.delete(col, row);
          else state.deposits.set(col, row, (v & ~0xffff) | (left - taken));
          return taken;
        },
        matureTreeStage: mature,
        takeTree(col, row) {
          if (!layers.inBounds(col, row) || state.trees.get(col, row) !== mature) return false;
          state.trees.set(col, row, 0);
          const stumpTicks = config.trees.stumpTicks ?? DEFAULT_STUMP_TICKS;
          if (stumpTicks > 0) {
            // A stump stays until it rots. Felled again before then, the older wake-up clears it early.
            const time = ctx.service('time');
            state.stumps.set(col, row, 1);
            time.wakeAt(time.now() + stumpTicks, STUMP_WAKE, row * layers.widthTiles + col);
          }
          if (ctx.rng.chance(config.trees.reseedPercent, 100) && !inYard(state, col, row))
            bookGrowth(col, row);
          return true;
        },
        clearTree: clear,
        plantTree(col, row) {
          if (!layers.inBounds(col, row) || state.trees.get(col, row) !== 0) return false;
          if (inYard(state, col, row)) return false;
          if (state.treeGrowth.get(col, row) !== undefined) return false;
          const t = state.terrain.get(col, row);
          if (water.has(t) || t === mountain) return false;
          state.trees.set(col, row, 1);
          if (state.stumps.get(col, row) !== 0) state.stumps.set(col, row, 0);
          if (mature > 1) bookGrowth(col, row);
          return true;
        },
        fishStock: (body) => state.fish[body] ?? 0,
        takeFish(body, amount) {
          const left = state.fish[body] ?? 0;
          const taken = Math.min(left, Math.max(0, Math.floor(amount)));
          if (taken > 0) state.fish[body] = left - taken;
          return taken;
        },
        addBuildVeto: (veto) => state.build.add(veto),
        occupy(col, row, rotation) {
          if (!layers.inBounds(col, row) || state.footprint.get(col, row) !== 0) return -1;
          const steps = offsetSteps(row);
          clear(col, row);
          for (let d = 0; d < 6; d++) clear(col + steps[d]![0], row + steps[d]![1]);
          // Level the ground under it before its own footprint goes down, so other buildings' pads stay put.
          levelPad(
            {
              height: (c, r) => state.height.get(c, r),
              setHeight: (c, r, h) => state.height.set(c, r, h),
              fixed: (c, r) =>
                !layers.inBounds(c, r) ||
                water.has(state.terrain.get(c, r)) ||
                state.footprint.get(c, r) !== 0 ||
                isDoor(state, c, r),
            },
            col,
            row,
            config.cliffStep,
          );
          const door = doorFor(state, water, col, row, rotation);
          if (door < 0) return -1;
          state.footprint.set(col, row, door + 1);
          // The walls: every neighbour but the door.
          for (let d = 0; d < 6; d++) {
            const nc = col + steps[d]![0];
            const nr = row + steps[d]![1];
            if (d !== door && layers.inBounds(nc, nr) && state.footprint.get(nc, nr) === 0)
              state.footprint.set(nc, nr, FOOTPRINT_WALL);
          }
          ctx.emit('world/footprint', { col, row, occupied: true });
          return door;
        },
        vacate(col, row) {
          if (!layers.inBounds(col, row) || !isCentre(state.footprint.get(col, row))) return;
          state.footprint.set(col, row, 0);
          // Walls no other building stands beside open up again.
          const steps = offsetSteps(row);
          for (let d = 0; d < 6; d++) {
            const nc = col + steps[d]![0];
            const nr = row + steps[d]![1];
            if (!layers.inBounds(nc, nr) || state.footprint.get(nc, nr) !== FOOTPRINT_WALL) continue;
            const around = offsetSteps(nr);
            let beside = false;
            for (let e = 0; e < 6 && !beside; e++) {
              const ac = nc + around[e]![0];
              const ar = nr + around[e]![1];
              beside = layers.inBounds(ac, ar) && isCentre(state.footprint.get(ac, ar));
            }
            if (!beside) state.footprint.set(nc, nr, 0);
          }
          ctx.emit('world/footprint', { col, row, occupied: false });
        },
        doorOf(col, row) {
          if (!layers.inBounds(col, row)) return null;
          const v = state.footprint.get(col, row);
          if (!isCentre(v)) return null;
          const [dc, dr] = offsetSteps(row)[v - 1]!;
          return { col: col + dc, row: row + dr };
        },
        cliffStep: config.cliffStep,
        facingFor: (col, row, rotation) => facingAt(state, water, col, row, rotation),
        canBuild: (col, row, kind, type, rotation) => state.build.check(col, row, kind, type, rotation),
        othersCanBuild: (col, row, kind, type) => state.build.check(col, row, kind, type, undefined, true),
        permitBuild(col, row, kind, type, rotation) {
          const reason = state.build.check(col, row, kind, type, rotation);
          if (reason !== null) state.build.reject(ctx.tick, kind, col, row, reason);
          return reason === null;
        },
        rejectBuild: (col, row, kind, reason) => state.build.reject(ctx.tick, kind, col, row, reason),
      },
    };
  },

  on: {
    'time/wake': (state, { topic, data }, ctx) => {
      if (topic !== TREE_WAKE && topic !== STUMP_WAKE) return;
      const width = state.layers.widthTiles;
      const col = data % width;
      const row = (data - col) / width;
      if (topic === STUMP_WAKE) {
        if (state.stumps.get(col, row) !== 0) state.stumps.set(col, row, 0);
        return;
      }
      if (state.treeGrowth.get(col, row) !== 1 || inYard(state, col, row)) {
        state.treeGrowth.delete(col, row);
        return;
      }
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
      help: "One tile's terrain, height, tree, climate, water body and fish, fertility, hidden deposit and building rotation",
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
          stump: state.stumps.get(col, row) !== 0,
          treeGrowing: state.treeGrowth.get(col, row) !== undefined,
          ...climateAt(state, col, row),
          fertility: state.fertility.get(col, row),
          // The building standing here: its rotation (0..5), from its door.
          rotation: isCentre(state.footprint.get(col, row))
            ? rotationOfDoor(state.footprint.get(col, row) - 1)
            : null,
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
    'can-build': {
      help: `Whether a tile takes a ${BUILD_KINDS.join('|')}, and the reason if not`,
      usage: '<kind>[:type] <col> <row> [type] [rotation 0..5]',
      run(state, args, ctx) {
        maxArgs(args, 5);
        const parsed = kindArg(args, 0);
        const kind = parsed.kind;
        const col = intArg(args, 1, 'col');
        const row = intArg(args, 2, 'row');
        // A fourth word that is a number is the rotation (`building:sawmill 3 4 2`).
        const typed = args[3] !== undefined && !/^\d+$/.test(args[3]);
        const type = typed ? args[3] : parsed.type;
        const { rotation } = rotationArg(args, typed ? 4 : 3);
        if (!typed) maxArgs(args, 4);
        const reason = state.build.check(col, row, kind, type, rotation);
        // The way it would stand: the player's turn, or the one World picks.
        const facing = facingAt(state, waterOf(ctx.config), col, row, rotation);
        return { kind, col, row, ok: reason === null, reason, rotation: facing };
      },
    },
    'build-spot': {
      help: 'Nearest tile that takes a thing of this kind (default: around the first start)',
      usage: '<kind>[:type] [col row] [radius=16]',
      run(state, args) {
        maxArgs(args, 4);
        const { kind, type } = kindArg(args, 0);
        const centre = tileArgs(state, args, 1, state.starts[0] ?? { col: 0, row: 0 });
        const radius = radiusArg(args, 3, 16, 64);
        const spot = tilesAround(state, centre, radius).find(
          (t) => state.build.check(t.col, t.row, kind, type) === null,
        );
        return spot ? { col: spot.col, row: spot.row } : null;
      },
    },
    rejections: {
      help: 'The most recent place commands the build rules turned down',
      run: (state, args) => (maxArgs(args, 0), state.build.rejections.map((r) => ({ ...r }))),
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
    state.build.hash(h);
  },

  snapshot(state, ctx): WorldSnapshot {
    const { widthChunks, heightChunks } = state.layers.size;
    const snapshot: WorldSnapshot = {
      widthChunks,
      heightChunks,
      chunks: state.layers.takeDirtyChunks().map((index) => chunkData(state, index)),
      rejections: state.build.rejections.map((r) => ({ ...r })),
    };
    const zone = ctx.config.build.startZoneRadius ?? 0;
    if (zone > 0 && state.starts.length > 0) {
      snapshot.startZone = { radius: zone, starts: state.starts.map((s) => ({ ...s })) };
    }
    if (!overviewSent.has(state)) {
      overviewSent.add(state);
      snapshot.terrains = [...ctx.config.terrains];
      snapshot.overview = state.plan ? overviewOf(state.plan, ctx.config) : null;
      snapshot.starts = state.starts.map((s) => ({ ...s }));
      snapshot.depositKinds = ctx.config.deposits.map((d) => d.name);
      snapshot.matureTreeStage = ctx.config.trees.stages;
    }
    return snapshot;
  },
});
