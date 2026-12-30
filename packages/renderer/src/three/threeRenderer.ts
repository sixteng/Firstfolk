import {
  CHUNK_SHIFT,
  CHUNK_SIZE,
  CHUNK_TILES,
  neighbor,
  offsetSteps,
  offsetToWorld,
  type WorldChunkData,
  type WorldOverview,
} from '@game/world';
import { fog } from 'three/tsl';
import * as THREE from 'three/webgpu';
import { colourOf, EMPTY_MANIFEST, modelPath, type AssetManifest } from '../assets';
import type {
  FrameSnapshot,
  FrameStats,
  Highlight,
  MapImage,
  Renderer,
  RendererOptions,
  SeenWorker,
  ViewOverrides,
} from '../renderer';
import { TilePaths } from './tilePaths';
import { Entities, tileHash } from './entities';
import { Lighting, skyAt, type Sky } from './lighting';
import { LifeEffects } from './lifeEffects';
import { Borders } from './borders';
import { Flags } from './flags';
import { LogisticsMap, type MineralMark } from './logisticsMap';
import {
  FLAG_LAND,
  FLAG_VEGETATED,
  GROUND_BASE,
  GROUND_FLAGS,
  modelMaterial,
  sharedUniforms,
  terrainMaterial,
  waterMaterial,
} from './materials';
import { steadyShadows } from './uniforms';
import { localTile, mineralColour, MineralStandIns, mineralItems, type MineralView } from './minerals';
import { CHUNK_PIXELS, chunkPixels, overviewPixels, type MapColours } from './mapImage';
import { ModelLibrary, type Model } from './models';
import { InstancePool, PoolSet, releaseGeometry } from './pool';
import { FINISHED, NEVER } from './soup';
import { PostEffects } from './postEffects';
import { Birds, Fireflies, MAX_FIREFLIES } from './smallLife';
import { CLEAR, easeWeather, lightningAt, WEATHERS } from './weather';
import { weatherOf } from './weatherCalendar';
import { Precipitation, valleyFog } from './weatherEffects';
import { createHighlights, pickTile, worldToOffset } from './highlights';
import { buildTerrain, buildWater, surfaceHeight, type TerrainSource } from './terrain';

/** Placeholder colours by terrain name when the manifest has none. */
const TERRAIN_COLORS: Record<string, number> = {
  'deep-water': 0x2c5d8a,
  'shallow-water': 0x4c8dbf,
  sand: 0xd8c88e,
  grass: 0x86b35a,
  forest: 0x55833f,
  swamp: 0x657553,
  tundra: 0xa9ac94,
  mountain: 0x8b8580,
};
const MISSING_COLOR = 0xff00ff;
const SNOW_COLOR = 0xf2f2f2;
/** Ground over a visible deposit with no model of its own (clay): tinted towards this. */
const DEPOSIT_GROUND: Record<string, number> = { clay: 0xb0683f };
/** How far the deposit tint goes over the terrain's colour, 0..1. */
const DEPOSIT_TINT = 0.75;
const SEABED_SHALLOW = 0xbfae7c;
const SEABED_DEEP = 0x5f6f62;
/** Tiles at or above this height are drawn snow-capped. */
const SNOW_HEIGHT = 90;
const DEPOSIT_COLORS = [0xb0b0b0, 0x202020, 0xb5562a, 0xffffff, 0xc4793e, 0xff00ff];
const WATER = new Set(['deep-water', 'shallow-water']);
/** The logistics module's wear layer: band per tile, muddy bands offset (see the manifest's `paths`). */
const PATH_LAYER = 'path-band';
const ROAD_LAYER = 'road';
/** World's stump layer: 1 where a felled tree's stump stands. */
const STUMP_LAYER = 'stumps';
/** World's building footprints: 1..6 = a building whose door is in direction value - 1. */
const FOOTPRINT_LAYER = 'footprint';
/** Stone outcrops are drawn a little larger than their model, so a quarry's stone reads from afar. */
const OUTCROP_SCALE = 1.5;
/** Nature models the game itself places (not decor): stumps and stone outcrops by depletion stage. */
const GAME_NATURE = ['stump', 'stone-outcrop-0', 'stone-outcrop-1', 'stone-outcrop-2', 'stone-outcrop-3'];

const HEX_RADIUS = 1;
/** World units per height step. More than true scale, so hills read from above. */
const HEIGHT_STEP = 0.42;
/**
 * Mountains rise above their height in the game, by this much give or take a
 * third per tile, so ranges read as rock masses rather than grey ground. Looks only.
 */
const MOUNTAIN_LIFT = 1.6;
/** How far the ground under shallow and deep water sits below the surface, in world units. */
const SHALLOW_DEPTH = 0.5;
const DEEP_DEPTH = 1.4;
/** Lowest and highest the terrain can be, in world units (heights are i16 steps). */
const LOWEST = -40;
const HIGHEST = 256 * HEIGHT_STEP;
/** World units visible top to bottom at zoom 1. */
const VIEW_HEIGHT = 60;
/** Fixed camera angle: offset from the point the camera looks at. No rotation for now. */
// Far back along the view direction, so the whole map stays in front of the camera at any zoom.
const CAMERA_OFFSET = new THREE.Vector3(0, 62, 72).setLength(12000);
const MIN_ZOOM = 0.004;
/** Zoom at the start of a game: close enough to see settlers at work. */
const START_ZOOM = 1.8;
const MAX_ZOOM = 8;
/** Below this zoom only the overview is drawn: terrain colour, no tiles. */
const DETAIL_ZOOM = 0.15;
/**
 * Nature lower than this (world units, after scaling) casts no shadow: grass,
 * flowers, small bushes, stones and stumps. Their shadows are a few pixels,
 * but drawing them again into the shadow map doubled the draw calls and the
 * triangles of a forest view.
 */
const SHADOW_MIN_HEIGHT = 0.3;
/** Nature that bends in the wind, by its key: trees, and decor that isn't stone. */
const PLANT = /^(t:|old:|d:(?!.*(rock|stone|log)))/;

/** Whether a group of nature instances (x, z, yaw, scale per item) is tall enough to cast a shadow. */
function castsShadow(model: Model, items: number[]): boolean {
  const g = model.geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  const height = g.boundingBox!.max.y - g.boundingBox!.min.y;
  let scale = 0;
  for (let k = 3; k < items.length; k += 4) scale = Math.max(scale, items[k]!);
  return height * scale >= SHADOW_MIN_HEIGHT;
}

/** Below this zoom shadows are off: they would be too coarse to help. */
const SHADOW_ZOOM = 0.7;
/** Below this zoom the logistics map replaces settlers and buildings. */
const MAP_ZOOM = 0.4;
/** `surroundings` looks at this many tiles across the view, and as many down it. */
const SAMPLES = 12;
/** Most detailed chunks kept loaded; the farthest go first. */
const MAX_LOADED_CHUNKS = 110;
/** Chunks whose trees are rebuilt per frame after a model or season change. */
const TREE_REBUILDS_PER_FRAME = 6;
/** Chunks whose terrain is rebuilt per frame once a neighbouring chunk arrives. */
const TERRAIN_REBUILDS_PER_FRAME = 3;
const SQRT3 = 1.7320508075688772;
/** Tiles this close to a chunk's edge share terrain corners with the neighbouring chunk. */
const EDGE_TILES = 2;

/** True if any height within EDGE_TILES of the chunk's edge differs. */
export function changedNearEdge(before: ArrayLike<number> | null, after: ArrayLike<number> | null): boolean {
  if (!before || !after) return before !== after;
  for (let i = 0; i < CHUNK_TILES; i++) {
    const c = i & (CHUNK_SIZE - 1);
    const r = i >> CHUNK_SHIFT;
    const edge =
      c < EDGE_TILES || r < EDGE_TILES || c >= CHUNK_SIZE - EDGE_TILES || r >= CHUNK_SIZE - EDGE_TILES;
    if (edge && before[i] !== after[i]) return true;
  }
  return false;
}

interface ChunkView {
  data: WorldChunkData;
  terrain: THREE.Mesh;
  water: THREE.Mesh | null;
  /** The terrain borrowed heights for a neighbouring chunk that wasn't loaded. */
  missing: boolean;
  /** Rebuild the terrain: a neighbour it was missing has arrived. */
  stale: boolean;
  /** Trees and decor, by model: drawn by the shared nature pools (see refillNature). */
  trees: NatureGroup[];
  /** Which tree models the trees were built with. */
  treeKey: string;
  deposits: THREE.InstancedMesh | null;
}

/** One chunk's instances of one nature model: x, z and a full matrix each. */
interface NatureGroup {
  key: string;
  model: Model;
  casts: boolean;
  xz: Float32Array;
  matrices: Float32Array;
}

/**
 * Nature is drawn from one instanced mesh per model for the whole view, not
 * one per chunk and model (that was hundreds of draw calls, twice with
 * shadows). Instances within this many world units round the view are kept,
 * and the pools are refilled when the view moves by NATURE_STEP.
 */
const NATURE_MARGIN = 14;
const NATURE_STEP = 6;

/** A dark cone, for trees until their model loads. */
function fallbackTreeModel(): Model {
  const g = new THREE.ConeGeometry(0.55, 2.2, 5).translate(0, 1.1, 0).toNonIndexed();
  const n = g.getAttribute('position').count;
  const colours = new Float32Array(n * 3);
  const stage = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    colours.set([0.03, 0.15, 0.02], i * 3);
    stage.set([0, NEVER, 0], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  g.setAttribute('stage', new THREE.BufferAttribute(stage, 3));
  g.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(n), 1));
  return { geometry: g, height: 2.2, final: false };
}

/**
 * three.js renderer, used as a low-level toolkit: instanced meshes per chunk
 * and per model, filled from snapshot arrays, plus one textured plane for the
 * whole-map overview at far zoom. No Object3D per game entity.
 * Uses WebGPU where available and falls back to WebGL2 automatically.
 */
export async function createThreeRenderer(
  canvas: HTMLCanvasElement,
  options: RendererOptions = {},
): Promise<Renderer> {
  steadyShadows();
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: options.antialias ?? true });
  await renderer.init();
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setPixelRatio(options.pixelRatio ?? Math.min(window.devicePixelRatio, 2));

  const manifest: AssetManifest = options.assets ?? EMPTY_MANIFEST;
  const animClock = options.clock ?? (() => performance.now());
  const library = new ModelLibrary(manifest, options.assetUrl ?? (() => null));
  library.preload();

  const scene = new THREE.Scene();
  const uniforms = sharedUniforms();
  const lighting = new Lighting(scene, uniforms);
  scene.fogNode = fog(uniforms.weather.fogColour, valleyFog(uniforms.weather));
  const precipitation = new Precipitation(scene, uniforms.weather, uniforms.night);
  const birds = new Birds(scene, uniforms.seconds, uniforms.night);
  const fireflies = new Fireflies(scene, uniforms.seconds);
  let post: PostEffects | null = null;

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 100, 30000);
  const target = new THREE.Vector3();
  // Moving the target one unit along the ground's depth axis moves it this much on screen.
  const depthForeshortening = CAMERA_OFFSET.y / CAMERA_OFFSET.length();
  let aspect = 1;

  const placeCamera = () => {
    camera.position.copy(target).add(CAMERA_OFFSET);
    camera.lookAt(target);
  };
  const updateProjection = () => {
    const h = VIEW_HEIGHT / 2;
    camera.left = -h * aspect;
    camera.right = h * aspect;
    camera.top = h;
    camera.bottom = -h;
    camera.updateProjectionMatrix();
  };

  const pal = (name: string, fallback: number) =>
    new THREE.Color().setHex(colourOf(manifest, name, fallback));
  const pathBands = manifest.paths.bands.map((name) => pal(name, 0xa07c4c));
  while (pathBands.length < 3) pathBands.push(pathBands[pathBands.length - 1] ?? pal('', 0xa07c4c));

  const tileMaterial = terrainMaterial(uniforms, {
    bands: pathBands,
    mud: pal(manifest.paths.mud, 0x5a4230),
    mudFrom: manifest.paths.mudFrom,
    paved: pal(manifest.paths.paved ?? '', 0xa69d8e),
    snow: pal('snow', 0xeef3f7),
    slush: pal('slush', 0x8f8577),
  });
  const objectMaterial = modelMaterial(uniforms, pal('snow', 0xeef3f7));
  // Trees, bushes and grass bend in the wind; rocks and stumps don't.
  const plantMaterial = modelMaterial(uniforms, pal('snow', 0xeef3f7), 'plant');
  const fieldMaterial = modelMaterial(uniforms, pal('snow', 0xeef3f7), 'field');
  // The placement ghost: the same models, see-through.
  const ghostMaterial = modelMaterial(uniforms, pal('snow', 0xeef3f7));
  ghostMaterial.transparent = true;
  // Depth still written, so its own back walls stay hidden and it reads as one building.
  ghostMaterial.opacity = 0.72;
  const waterSurface = waterMaterial(uniforms, {
    shallow: pal(manifest.terrain['shallow-water'] ?? '', TERRAIN_COLORS['shallow-water']!),
    deep: pal(manifest.terrain['deep-water'] ?? '', TERRAIN_COLORS['deep-water']!),
    foam: pal('foam', 0xf2f6f4),
  });
  const depositGeometry = new THREE.OctahedronGeometry(0.45);
  const depositMaterial = new THREE.MeshStandardNodeMaterial({ roughness: 0.5 });
  const fallbackTree = fallbackTreeModel();
  const mineralStandIns = new MineralStandIns(manifest);
  /** Finds and surface hints in the loaded chunks, for the Minerals layer; rebuilt when a chunk arrives. */
  let mineralCache: MineralMark[] | null = null;
  const mineralMarks = () => {
    if (mineralCache) return mineralCache;
    const out: MineralMark[] = [];
    for (const index of [...chunks.keys()].sort((a, b) => a - b)) {
      const view = chunks.get(index)!;
      for (const item of mineralItems(view.data, mineralView)) {
        const hint = item.standIn.startsWith('hint:');
        if (!hint && !item.standIn.startsWith('stake:')) continue;
        out.push({
          ...localTile(view.data, widthChunks, item.local),
          colour: mineralColour(manifest, item.standIn.split(':')[1]!),
          hint,
        });
      }
    }
    return (mineralCache = out);
  };
  /** Prospecting as the game shows it: deposit kinds, which are hidden, and the reveal-all setting. */
  let mineralView: MineralView = { kinds: [], hidden: [], revealAll: false };

  const chunks = new Map<number, ChunkView>();
  const overlays: Record<string, boolean> = {
    deposits: options.showDeposits ?? false,
    areas: false,
    grid: false,
    /** Life effects: fire flicker, moving parts, smoke, light pools, sparks. Off for comparisons. */
    life: true,
    /** Lanterns settlers carry at night (with life effects on). Off for comparisons. */
    lanterns: true,
    /** Cloud shadows, wind in trees and wheat, falling leaves, birds, fireflies. A player setting; off for comparisons. */
    atmosphere: false,
    /** Rain, storms, snow and fog as the map's calendar has them. A player setting; off, the sky stays clear. */
    weather: false,
    /** Effects over the picture: glow, close-up blur, season colours. A player setting. */
    picture: false,
    /**
     * Prospecting markers: stakes, find chips and searched dots on the ground,
     * and the logistics map's Minerals layer. Surface hints are part of the
     * ground and always show. The player toggles it (M, or the HUD button).
     */
    minerals: true,
  };
  const overrides: ViewOverrides = { construction: null, hour: null, season: null, weather: null };
  /** The weather as it looks now, on its way to the one chosen. */
  const weather = { ...CLEAR };
  /** When it was last moved on, in seconds of animation time; null before the first frame of a game. */
  let weatherAt: number | null = null;
  /** The latest lightning, for the thunder, and which strike it was. */
  const lightning = { count: 0, distance: 0 };
  let struck = -1;
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const yAxis = new THREE.Vector3(0, 1, 0);

  let widthChunks = 0;
  let heightChunks = 0;
  let terrainColors: number[] = [];
  let terrainNames: string[] = [];
  /** Deposit kind names, by kind index (from the world's first snapshot). */
  let depositNames: string[] = [];
  /** Per chunk: visible deposit kind by local tile index. */
  const depositTiles = new WeakMap<WorldChunkData, Map<number, number>>();
  const depositsOf = (data: WorldChunkData): Map<number, number> => {
    let m = depositTiles.get(data);
    if (!m) {
      m = new Map();
      const oc = data.outcrops ?? new Int32Array(0);
      for (let k = 0; k + 2 < oc.length; k += 3) m.set(oc[k]!, oc[k + 1]!);
      depositTiles.set(data, m);
    }
    return m;
  };
  const tintColor = new THREE.Color();
  let terrainFlags: number[] = [];
  /** Per terrain: how far below the water surface its ground lies (0 for land). */
  let waterDepth: number[] = [];
  /** Per terrain: how far tiles rise above their game height (mountains). */
  let terrainLift: number[] = [];
  let pineTerrains = new Set<number>();
  let matureStage = 1;
  let overview: THREE.Mesh | null = null;
  /** The minimap's picture: the overview, and a sharper square per chunk seen so far. */
  let mapPicture: Omit<MapImage, 'chunks' | 'chunkPixels' | 'version'> | null = null;
  const mapChunks = new Map<number, Uint8ClampedArray<ArrayBuffer>>();
  /** Chunks that arrived or changed since the picture was last asked for. */
  const mapDirty = new Set<number>();
  let mapVersion = 0;
  let mapPalette: MapColours | null = null;
  let centred = false;
  let frame: FrameSnapshot | null = null;
  let artSeason = 'summer';

  /** Height of a tile's top in world units; 0 where the chunk isn't loaded. */
  const tileTop = (col: number, row: number): number => {
    if (widthChunks === 0 || col < 0 || row < 0) return 0;
    const view = chunks.get((row >> CHUNK_SHIFT) * widthChunks + (col >> CHUNK_SHIFT));
    return view
      ? heightOf(view.data, ((row & (CHUNK_SIZE - 1)) << CHUNK_SHIFT) | (col & (CHUNK_SIZE - 1)))
      : 0;
  };

  /** The ground of a tile in world units; under water, the lake or sea floor below the surface. */
  function heightOf(data: WorldChunkData, i: number): number {
    const terrain = data.terrain?.[i] ?? 0;
    let h = (data.height?.[i] ?? 0) * HEIGHT_STEP - (waterDepth[terrain] ?? 0);
    const lift = terrainLift[terrain] ?? 0;
    if (lift > 0) {
      const col = (data.index % widthChunks) * CHUNK_SIZE + (i & (CHUNK_SIZE - 1));
      const row = Math.floor(data.index / widthChunks) * CHUNK_SIZE + (i >> CHUNK_SHIFT);
      h += lift * (0.67 + ((tileHash(col, row) >>> 8) & 255) / 384);
    }
    return h;
  }

  /** Counts changes to the ground (chunks loaded, dropped or rebuilt): buildings stand anew when it moves. */
  let groundVersion = 0;
  /** Neighbour heights for groundAt, reused: it runs for every settler and draped vertex. */
  const groundNeighbours = [0, 0, 0, 0, 0, 0];
  /** The tile groundNeighbours belong to, and the ground version they were read at. */
  const groundTile = { col: -1, row: -1, version: -1, h0: 0 };
  /** Height of the terrain surface at a world point; null off the map. Smooth across tiles. */
  const groundAt = (x: number, z: number): number | null => {
    const { col, row } = worldToOffset(x, z, HEX_RADIUS);
    const cols = widthChunks * CHUNK_SIZE;
    const rows = heightChunks * CHUNK_SIZE;
    if (col < 0 || row < 0 || col >= cols || row >= rows) return null;
    // Calls come in runs on one tile (a draped field, a walking settler): its heights are kept.
    if (col !== groundTile.col || row !== groundTile.row || groundTile.version !== groundVersion) {
      groundTile.col = col;
      groundTile.row = row;
      groundTile.version = groundVersion;
      const h0 = tileTop(col, row);
      groundTile.h0 = h0;
      const steps = offsetSteps(row);
      for (let d = 0; d < 6; d++) {
        const c = col + steps[d]![0];
        const r = row + steps[d]![1];
        const known =
          c >= 0 &&
          r >= 0 &&
          c < cols &&
          r < rows &&
          chunks.has((r >> CHUNK_SHIFT) * widthChunks + (c >> CHUNK_SHIFT));
        groundNeighbours[d] = known ? tileTop(c, r) : h0;
      }
    }
    const h0 = groundTile.h0;
    const cx = HEX_RADIUS * SQRT3 * (col + 0.5 * (row & 1));
    const cz = HEX_RADIUS * 1.5 * row;
    return surfaceHeight((x - cx) / HEX_RADIUS, (z - cz) / HEX_RADIUS, h0, groundNeighbours);
  };

  // The camera looks at a point on the ground, so the tile it centres on sits in the middle
  // of the screen on high land too. Until that tile's chunk is loaded it keeps the last height.
  let groundPending = false;
  const settleTarget = () => {
    const { col, row } = worldToOffset(target.x, target.z, HEX_RADIUS);
    const loaded =
      widthChunks > 0 &&
      col >= 0 &&
      row >= 0 &&
      chunks.has((row >> CHUNK_SHIFT) * widthChunks + (col >> CHUNK_SHIFT));
    groundPending = !loaded;
    if (loaded) target.y = groundAt(target.x, target.z) ?? target.y;
    placeCamera();
  };
  const centreOn = (col: number, row: number) => {
    const p = offsetToWorld(col, row, HEX_RADIUS);
    target.set(p.x, target.y, p.y);
    settleTarget();
  };

  /** Path band of a tile (`mudFrom` = paved), from this chunk or whichever loaded chunk holds it. */
  const bandAt = (
    col: number,
    row: number,
    own: WorldChunkData,
    base: { col: number; row: number },
  ): number => {
    const lc = col - base.col;
    const lr = row - base.row;
    let data: WorldChunkData | undefined = own;
    let i = (lr << CHUNK_SHIFT) | lc;
    if (lc < 0 || lr < 0 || lc >= CHUNK_SIZE || lr >= CHUNK_SIZE) {
      if (col < 0 || row < 0) return 0;
      data = chunks.get((row >> CHUNK_SHIFT) * widthChunks + (col >> CHUNK_SHIFT))?.data;
      i = ((row & (CHUNK_SIZE - 1)) << CHUNK_SHIFT) | (col & (CHUNK_SIZE - 1));
    }
    // Mud only ever lies on worn paths, so "mud on unworn ground" is free to mean paved.
    if ((data?.layers?.[ROAD_LAYER]?.[i] ?? 0) > 0) return manifest.paths.mudFrom;
    return Math.min(GROUND_BASE - 1, data?.layers?.[PATH_LAYER]?.[i] ?? 0);
  };

  const tileColor = (terrain: number, height: number): number => {
    if (terrainNames[terrain] === 'mountain' && height >= SNOW_HEIGHT) return SNOW_COLOR;
    // Under water the ground is sand and silt: the water above gives it its colour.
    if (terrainNames[terrain] === 'shallow-water') return SEABED_SHALLOW;
    if (terrainNames[terrain] === 'deep-water') return SEABED_DEEP;
    return terrainColors[terrain] ?? MISSING_COLOR;
  };

  const paintMapChunk = (chunk: WorldChunkData) => {
    mapDirty.delete(chunk.index);
    mapChunks.set(chunk.index, chunkPixels(chunk, (mapPalette ??= mapColours())));
    mapVersion++;
  };

  /** Remove a mesh and free its own per-instance buffers, leaving the shared shape alone. */
  const disposeMesh = (mesh: THREE.InstancedMesh) => {
    scene.remove(mesh);
    mesh.dispose();
    if (mesh.geometry !== depositGeometry) releaseGeometry(mesh.geometry);
  };

  /** Nature pools for the whole view, and what they were last filled for. */
  const naturePools = new PoolSet(scene, objectMaterial);
  let natureVersion = 0;
  let natureFill = '';
  const natureMatrix = new THREE.Matrix4();

  const disposeTrees = (view: ChunkView) => {
    if (view.trees.length > 0) natureVersion++;
    view.trees = [];
  };

  /** Fill the nature pools with the instances in and round the view (hx, hz: half its size). */
  const refillNature = (cx: number, cz: number, hx: number, hz: number, visible: boolean): void => {
    const key = `${natureVersion}:${Math.round(cx / NATURE_STEP)}:${Math.round(cz / NATURE_STEP)}:${Math.ceil(hx / NATURE_STEP)}:${Math.ceil(hz / NATURE_STEP)}:${visible}`;
    if (key === natureFill) return;
    natureFill = key;
    naturePools.begin();
    if (visible) {
      // The rectangle kept: the view rounded out to whole steps, plus the margin.
      const sx = Math.round(cx / NATURE_STEP) * NATURE_STEP;
      const sz = Math.round(cz / NATURE_STEP) * NATURE_STEP;
      const rx = Math.ceil(hx / NATURE_STEP) * NATURE_STEP + NATURE_STEP + NATURE_MARGIN;
      const rz = Math.ceil(hz / NATURE_STEP) * NATURE_STEP + NATURE_STEP + NATURE_MARGIN;
      const chunkW = CHUNK_SIZE * SQRT3 * HEX_RADIUS;
      const chunkD = CHUNK_SIZE * 1.5 * HEX_RADIUS;
      for (const view of chunks.values()) {
        // Chunks wholly outside the rectangle (with a tile to spare for jitter) are skipped.
        const x0 = (view.data.index % widthChunks) * chunkW;
        const z0 = Math.floor(view.data.index / widthChunks) * chunkD;
        if (x0 - 2 > sx + rx || x0 + chunkW + 2 < sx - rx || z0 - 2 > sz + rz || z0 + chunkD + 2 < sz - rz)
          continue;
        for (const g of view.trees) {
          let pool: InstancePool | null = null;
          const n = g.xz.length / 2;
          for (let k = 0; k < n; k++) {
            if (Math.abs(g.xz[k * 2]! - sx) > rx || Math.abs(g.xz[k * 2 + 1]! - sz) > rz) continue;
            pool ??= naturePools.pool(
              g.key,
              g.model,
              g.casts,
              PLANT.test(g.key) ? plantMaterial : objectMaterial,
            );
            pool.add(natureMatrix.fromArray(g.matrices, k * 16), FINISHED);
          }
        }
      }
    }
    naturePools.end();
  };

  const removeChunk = (index: number) => {
    const view = chunks.get(index);
    if (!view) return;
    // Leaving the view: keep how it looked on the minimap.
    if (mapDirty.has(index)) paintMapChunk(view.data);
    groundVersion++;
    scene.remove(view.terrain);
    view.terrain.geometry.dispose();
    if (view.water) {
      scene.remove(view.water);
      view.water.geometry.dispose();
    }
    disposeTrees(view);
    if (view.deposits) disposeMesh(view.deposits);
    chunks.delete(index);
    mineralCache = null;
  };

  /** Catalog model files still loading: trees and decor are rebuilt once they arrive. */
  const pendingNature = (): number => {
    let n = 0;
    const check = (paths: readonly string[] | undefined) => {
      for (const path of paths ?? []) if (!library.plain(modelPath(manifest, path, artSeason), 1)) n++;
    };
    for (const stages of Object.values(manifest.trees.models ?? {})) for (const v of stages) check(v);
    for (const rule of manifest.decor ?? []) check(manifest.nature?.[rule.model]);
    for (const id of GAME_NATURE) check(manifest.nature?.[id]);
    for (const id of Object.keys(manifest.nature ?? {}).sort())
      if (/^(stake-|hint-|searched-dot|find-dot-)/.test(id)) check(manifest.nature?.[id]);
    return n;
  };

  /** What decides the trees and decor of a chunk: the season and which models have loaded. */
  const natureKey = (): string => {
    const minerals = (mineralView.revealAll ? ':all' : '') + (overlays['minerals'] ? '' : ':nomarks');
    if (manifest.trees.models) return `${artSeason}:${pendingNature()}${minerals}`;
    const s = manifest.scale * (manifest.trees.scale ?? 1);
    const leafy = library.plain(modelPath(manifest, manifest.trees.leafy, artSeason), s);
    const pine = library.plain(modelPath(manifest, manifest.trees.pine, artSeason), s);
    return `${artSeason}:${leafy !== null}:${pine !== null}${minerals}`;
  };

  /** Which tree species grows on a tile: by terrain, with a sprinkling of a second species. */
  const speciesAt = (terrain: number, hash: number): string => {
    const rule = manifest.trees.species;
    const name = terrainNames[terrain] ?? '';
    if (!rule) return pineTerrains.has(terrain) || (hash & 7) === 0 ? 'pine' : 'leafy';
    const own = rule.terrains?.[name];
    if (own) return own;
    if (rule.mix && (hash >>> 20) % 100 < rule.mix.percent) return rule.mix.species;
    return rule.default;
  };

  /**
   * Trees and decor of a chunk, one instanced mesh per model. Catalog trees
   * have a model per growth stage; the older single-model trees are scaled
   * by stage instead. Decor (grass, flowers, bushes, reeds, rocks) is looks
   * only: a stable tile hash decides it, never the game.
   */
  const buildTrees = (view: ChunkView) => {
    disposeTrees(view);
    const chunk = view.data;
    view.treeKey = natureKey();
    const baseCol = (chunk.index % widthChunks) * CHUNK_SIZE;
    const baseRow = Math.floor(chunk.index / widthChunks) * CHUNK_SIZE;
    const groups = new Map<string, { model: Model; items: number[] }>();
    const add = (key: string, model: Model, x: number, z: number, yaw: number, s: number) => {
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { model, items: [] }));
      g.items.push(x, z, yaw, s);
    };
    const oldScale = manifest.scale * (manifest.trees.scale ?? 1);
    const nature = (path: string) => library.plain(modelPath(manifest, path, artSeason), 1);
    /** A catalog nature model by id, its variant picked by the tile hash. */
    const natureModel = (id: string, hash: number): { path: string; model: Model } | null => {
      const variants = manifest.nature?.[id] ?? [];
      const path = variants[hash % Math.max(1, variants.length)];
      const model = path ? nature(path) : null;
      return path && model ? { path, model } : null;
    };
    // Visible deposits, by local tile index: their model id by depletion stage.
    // Stone has outcrop models; another kind uses "<kind>-outcrop-<stage>" if
    // the art has one, else only its ground tint shows it (see DEPOSIT_GROUND).
    const outcrops = new Map<number, string>();
    const oc = chunk.outcrops ?? new Int32Array(0);
    for (let k = 0; k + 2 < oc.length; k += 3) {
      const name = depositNames[oc[k + 1]!] ?? 'stone';
      outcrops.set(oc[k]!, `${name}-outcrop-${oc[k + 2]!}`);
    }
    const stumps = chunk.layers?.[STUMP_LAYER];
    const roads = chunk.layers?.[ROAD_LAYER];
    for (let i = 0; i < CHUNK_TILES; i++) {
      const col = baseCol + (i & (CHUNK_SIZE - 1));
      const row = baseRow + (i >> CHUNK_SHIFT);
      const p = offsetToWorld(col, row, HEX_RADIUS);
      const hash = tileHash(col, row);
      const terrain = chunk.terrain?.[i] ?? 0;
      // A little per-tile jitter and turn so nothing looks planted on a grid.
      const jx = ((hash & 255) / 255 - 0.5) * 0.6;
      const jz = (((hash >> 8) & 255) / 255 - 0.5) * 0.6;
      const yaw = ((hash >> 4) & 255) / 40;
      const stage = chunk.trees?.[i] ?? 0;
      if (stage > 0) {
        const species = speciesAt(terrain, hash);
        const stages = manifest.trees.models?.[species];
        if (stages && stages.length > 0) {
          const variants = stages[Math.min(stages.length - 1, Math.max(0, stage - 1))] ?? [];
          const path = variants[(hash >>> 12) % Math.max(1, variants.length)];
          const model = (path && nature(path)) || fallbackTree;
          const s = (manifest.trees.modelScale ?? 1) * (0.85 + ((hash >> 16) & 255) / 850);
          add(`t:${path}`, model, p.x + jx, p.y + jz, yaw, model === fallbackTree ? s * 0.3 * stage : s);
        } else {
          const pine = species === 'pine' || species === 'spruce';
          const file = pine ? manifest.trees.pine : manifest.trees.leafy;
          const model = library.plain(modelPath(manifest, file, artSeason), oldScale) ?? fallbackTree;
          const s = (0.35 + (0.65 * stage) / matureStage) * (0.85 + ((hash >> 16) & 255) / 900);
          add(`old:${file}`, model, p.x + jx, p.y + jz, yaw, s);
        }
        continue;
      }
      const outcrop = outcrops.get(i);
      if (outcrop !== undefined) {
        const found = natureModel(outcrop, hash >>> 12);
        if (found) {
          add(`o:${found.path}`, found.model, p.x + jx * 0.5, p.y + jz * 0.5, yaw, OUTCROP_SCALE);
          continue;
        }
      }
      // Nothing small grows or lies on a paved road.
      if (roads?.[i]) continue;
      if (stumps?.[i]) {
        const found = natureModel('stump', hash >>> 12);
        if (found) {
          add(`s:${found.path}`, found.model, p.x + jx, p.y + jz, yaw, manifest.trees.modelScale ?? 1);
          continue;
        }
      }
      // Decor: first rule whose roll succeeds.
      const name = terrainNames[terrain] ?? '';
      let roll = (hash >>> 9) % 1000;
      for (const rule of manifest.decor ?? []) {
        if (!rule.terrains.includes(name)) continue;
        const chance = rule.percent * 10;
        if (roll >= chance) {
          roll -= chance;
          continue;
        }
        if (rule.shore) {
          let wet = false;
          for (const [dc, dr] of offsetSteps(row)) {
            const t = tileOf(col + dc, row + dr);
            if (t && (waterDepth[t.data.terrain?.[t.i] ?? 0] ?? 0) > 0) wet = true;
          }
          if (!wet) break;
        }
        const variants = manifest.nature?.[rule.model] ?? [];
        const path = variants[(hash >>> 13) % Math.max(1, variants.length)];
        const model = path ? nature(path) : null;
        if (model)
          add(
            `d:${path}`,
            model,
            p.x + jx * 1.2,
            p.y + jz * 1.2,
            yaw,
            (rule.scale ?? 1) * (0.8 + ((hash >> 18) & 63) / 160),
          );
        break;
      }
    }
    // Prospecting: marker stakes on finds, grey dots on searched rock, surface hints.
    for (const item of mineralItems(chunk, mineralView)) {
      if (!overlays['minerals'] && !item.standIn.startsWith('hint:')) continue;
      const { col, row } = localTile(chunk, widthChunks, item.local);
      const p = offsetToWorld(col, row, HEX_RADIUS);
      const hash = tileHash(col + 11, row + 5);
      const found = natureModel(item.id, hash >>> 12);
      const model = found?.model ?? mineralStandIns.get(item.standIn);
      // A little off-centre, so a stake doesn't stand inside an outcrop on the same tile,
      // but well inside its hex, so a click on it picks its tile.
      const flat = item.standIn === 'dot' || item.standIn.startsWith('fdot');
      const jx = flat ? 0 : 0.2 + ((hash & 63) / 63) * 0.1;
      const jz = flat ? 0 : 0.1 - (((hash >> 6) & 63) / 63) * 0.2;
      add(`m:${found?.path ?? item.standIn}`, model, p.x + jx, p.y + jz, ((hash >> 4) & 255) / 40, 1);
    }
    for (const [key, g] of groups) {
      const count = g.items.length / 4;
      const xz = new Float32Array(count * 2);
      const matrices = new Float32Array(count * 16);
      for (let k = 0; k < count; k++) {
        const x = g.items[k * 4]!;
        const z = g.items[k * 4 + 1]!;
        const s = g.items[k * 4 + 3]!;
        rotation.setFromAxisAngle(yAxis, g.items[k * 4 + 2]!);
        matrix.compose(position.set(x, groundAt(x, z) ?? 0, z), rotation, scale.set(s, s, s));
        matrix.toArray(matrices, k * 16);
        xz[k * 2] = x;
        xz[k * 2 + 1] = z;
      }
      view.trees.push({ key, model: g.model, casts: castsShadow(g.model, g.items), xz, matrices });
    }
    natureVersion++;
  };

  /** A tile's path band, its six neighbours' bands and its land flags, packed into one exact float. */
  const groundValue = (chunk: WorldChunkData, base: { col: number; row: number }, i: number): number => {
    const col = base.col + (i & (CHUNK_SIZE - 1));
    const row = base.row + (i >> CHUNK_SHIFT);
    let v = bandAt(col, row, chunk, base);
    let digit = GROUND_BASE;
    for (let dir = 0; dir < 6; dir++) {
      const n = neighbor(col, row, dir);
      v += bandAt(n.col, n.row, chunk, base) * digit;
      digit *= GROUND_BASE;
    }
    return v + GROUND_FLAGS * (terrainFlags[chunk.terrain?.[i] ?? 0] ?? 0);
  };

  const tileOf = (col: number, row: number): { data: WorldChunkData; i: number } | null => {
    const view = chunks.get((row >> CHUNK_SHIFT) * widthChunks + (col >> CHUNK_SHIFT));
    return view
      ? { data: view.data, i: ((row & (CHUNK_SIZE - 1)) << CHUNK_SHIFT) | (col & (CHUNK_SIZE - 1)) }
      : null;
  };
  /** Tiles as the terrain builder sees them: this chunk, and whatever neighbouring chunks are loaded. */
  const terrainSource = (own: WorldChunkData, base: { col: number; row: number }): TerrainSource => {
    const find = (col: number, row: number) => {
      const lc = col - base.col;
      const lr = row - base.row;
      if (lc >= 0 && lr >= 0 && lc < CHUNK_SIZE && lr < CHUNK_SIZE)
        return { data: own, i: (lr << CHUNK_SHIFT) | lc };
      return tileOf(col, row);
    };
    return {
      cols: widthChunks * CHUNK_SIZE,
      rows: heightChunks * CHUNK_SIZE,
      height(col, row) {
        const t = find(col, row);
        return t ? heightOf(t.data, t.i) : null;
      },
      colour(col, row, out) {
        const t = find(col, row);
        if (!t) return false;
        out.setHex(tileColor(t.data.terrain?.[t.i] ?? 0, t.data.height?.[t.i] ?? 0));
        const kind = depositsOf(t.data).get(t.i);
        const tint = kind === undefined ? undefined : DEPOSIT_GROUND[depositNames[kind] ?? ''];
        if (tint !== undefined) out.lerp(tintColor.setHex(tint), DEPOSIT_TINT);
        return true;
      },
    };
  };

  const makeTerrain = (chunk: WorldChunkData, base: { col: number; row: number }) => {
    const source = terrainSource(chunk, base);
    const built = buildTerrain(base, source, (i) => groundValue(chunk, base, i));
    const mesh = new THREE.Mesh(built.geometry, tileMaterial);
    mesh.receiveShadow = true;
    // Water: null for land, undefined where the chunk isn't loaded.
    const waterGeometry = buildWater(
      base,
      (col, row) => {
        if (col < 0 || row < 0 || col >= widthChunks * CHUNK_SIZE || row >= heightChunks * CHUNK_SIZE)
          return undefined;
        const lc = col - base.col;
        const lr = row - base.row;
        const t =
          lc >= 0 && lr >= 0 && lc < CHUNK_SIZE && lr < CHUNK_SIZE
            ? { data: chunk, i: (lr << CHUNK_SHIFT) | lc }
            : tileOf(col, row);
        if (!t) return undefined;
        const depth = waterDepth[t.data.terrain?.[t.i] ?? 0] ?? 0;
        if (depth <= 0) return null;
        return { y: (t.data.height?.[t.i] ?? 0) * HEIGHT_STEP };
      },
      source.height,
    );
    const water = waterGeometry ? new THREE.Mesh(waterGeometry, waterSurface) : null;
    return { mesh, water, missing: built.missing };
  };

  const applyChunk = (chunk: WorldChunkData) => {
    groundVersion++;
    const old = chunks.get(chunk.index);
    // The game reshaped ground near the chunk's edge (a building's pad): the neighbours
    // share those corners, so their terrain and trees are rebuilt too.
    const reshaped = old !== undefined && changedNearEdge(old.data.height, chunk.height);
    // A road over the edge: the neighbour's half of its joint is drawn from this chunk's tiles.
    const repaved =
      old !== undefined &&
      changedNearEdge(old.data.layers?.[ROAD_LAYER] ?? null, chunk.layers?.[ROAD_LAYER] ?? null);
    // Its minimap square is painted from the new data, not once more from the old.
    mapDirty.delete(chunk.index);
    removeChunk(chunk.index);
    mapDirty.add(chunk.index);
    const base = {
      col: (chunk.index % widthChunks) * CHUNK_SIZE,
      row: Math.floor(chunk.index / widthChunks) * CHUNK_SIZE,
    };

    const terrain = makeTerrain(chunk, base);
    scene.add(terrain.mesh);
    if (terrain.water) scene.add(terrain.water);

    let deposits: THREE.InstancedMesh | null = null;
    if (chunk.deposits.length > 0) {
      const count = chunk.deposits.length / 2;
      deposits = new THREE.InstancedMesh(depositGeometry, depositMaterial, count);
      for (let k = 0; k < count; k++) {
        const i = chunk.deposits[2 * k]!;
        const kind = chunk.deposits[2 * k + 1]! >>> 16;
        const p = offsetToWorld(base.col + (i & (CHUNK_SIZE - 1)), base.row + (i >> CHUNK_SHIFT), HEX_RADIUS);
        matrix.makeTranslation(p.x, heightOf(chunk, i) + 0.6, p.y);
        deposits.setMatrixAt(k, matrix);
        deposits.setColorAt(k, color.setHex(DEPOSIT_COLORS[kind] ?? MISSING_COLOR));
      }
      deposits.instanceMatrix.needsUpdate = true;
      if (deposits.instanceColor) deposits.instanceColor.needsUpdate = true;
      deposits.computeBoundingSphere();
      scene.add(deposits);
    }
    const view: ChunkView = {
      data: chunk,
      terrain: terrain.mesh,
      water: terrain.water,
      missing: terrain.missing,
      stale: false,
      trees: [],
      treeKey: '',
      deposits,
    };
    chunks.set(chunk.index, view);
    mineralCache = null;
    buildTrees(view);
    // Neighbours that drew this chunk's edge from borrowed heights can now join up.
    const cx = chunk.index % widthChunks;
    const cz = Math.floor(chunk.index / widthChunks);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0) continue;
        const x = cx + dx;
        const z = cz + dz;
        if (x < 0 || z < 0 || x >= widthChunks || z >= heightChunks) continue;
        const n = chunks.get(z * widthChunks + x);
        if (!n) continue;
        if (n.missing || reshaped || repaved) n.stale = true;
        if (reshaped) n.treeKey = '';
      }
    }
  };

  /** Rebuild a chunk's terrain mesh in place, keeping its trees (a reshape clears treeKey to rebuild them). */
  const rebuildTerrain = (view: ChunkView) => {
    groundVersion++;
    const base = {
      col: (view.data.index % widthChunks) * CHUNK_SIZE,
      row: Math.floor(view.data.index / widthChunks) * CHUNK_SIZE,
    };
    scene.remove(view.terrain);
    view.terrain.geometry.dispose();
    if (view.water) {
      scene.remove(view.water);
      view.water.geometry.dispose();
    }
    const terrain = makeTerrain(view.data, base);
    scene.add(terrain.mesh);
    if (terrain.water) scene.add(terrain.water);
    view.terrain = terrain.mesh;
    view.water = terrain.water;
    view.missing = terrain.missing;
    view.stale = false;
  };

  /** Colours seen from far above, for the overview plane and the minimap. */
  const mapColours = (): MapColours => {
    // Rivers take the shallow water's colour, so they match the sea and lakes.
    const shallow = terrainNames.indexOf('shallow-water');
    const river = shallow >= 0 ? (terrainColors[shallow] ?? MISSING_COLOR) : TERRAIN_COLORS['shallow-water']!;
    const forest = terrainNames.indexOf('forest');
    const white = new THREE.Color(0xffffff);
    const water = terrainNames.map((name) => WATER.has(name));
    const isWater = (t: number) => water[t] === true;
    /** By terrain and height: a chunk asks for thousands of tiles, mostly the same few. */
    const seen = new Map<number, number>();
    return {
      river,
      trees: forest >= 0 ? (terrainColors[forest] ?? MISSING_COLOR) : TERRAIN_COLORS['forest']!,
      isWater,
      ground(t, height) {
        const key = height * 256 + t;
        let hex = seen.get(key);
        if (hex !== undefined) return hex;
        hex = isWater(t) ? (terrainColors[t] ?? MISSING_COLOR) : tileColor(t, height);
        if (height > 0) {
          // Lighten with height so mountain ranges read from far away.
          hex = color
            .setHex(hex)
            .lerp(white, Math.min(60, height) / 200)
            .getHex();
        }
        seen.set(key, hex);
        return hex;
      },
    };
  };

  /** The whole map as one textured plane, one texel per plan cell, under the chunk tiles. */
  const buildOverview = (data: WorldOverview) => {
    mapPalette = mapColours();
    const picture = overviewPixels(data, mapPalette);
    mapPicture = { cellTiles: data.cellTiles, w: data.w, h: data.h, pixels: picture };
    // Texture rows run south to north on the plane.
    const pixels = new Uint8Array(picture.length);
    for (let y = 0; y < data.h; y++)
      pixels.set(picture.subarray(y * data.w * 4, (y + 1) * data.w * 4), (data.h - 1 - y) * data.w * 4);
    const texture = new THREE.DataTexture(pixels, data.w, data.h, THREE.RGBAFormat);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    const width = data.w * data.cellTiles * SQRT3 * HEX_RADIUS;
    const depth = data.h * data.cellTiles * 1.5 * HEX_RADIUS;
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(width, depth),
      new THREE.MeshStandardNodeMaterial({ map: texture, roughness: 1 }),
    );
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(width / 2, -DEEP_DEPTH - 0.5, depth / 2);
    scene.add(plane);
    overview = plane;
  };

  /** Chunk index range the camera can see, with a margin of one chunk. */
  const visibleChunks = () => {
    const halfH = VIEW_HEIGHT / 2 / camera.zoom;
    const halfW = halfH * aspect;
    const halfD = halfH / depthForeshortening;
    const chunkW = CHUNK_SIZE * SQRT3 * HEX_RADIUS;
    const chunkD = CHUNK_SIZE * 1.5 * HEX_RADIUS;
    return {
      x0: Math.max(0, Math.floor((target.x - halfW) / chunkW) - 1),
      x1: Math.min(widthChunks - 1, Math.floor((target.x + halfW) / chunkW) + 1),
      z0: Math.max(0, Math.floor((target.z - halfD) / chunkD) - 1),
      z1: Math.min(heightChunks - 1, Math.floor((target.z + halfD) / chunkD) + 1),
      cx: target.x / chunkW - 0.5,
      cz: target.z / chunkD - 0.5,
    };
  };

  /** Land, as settlers see it: false over water and off the map. */
  const walkable = (x: number, z: number): boolean => {
    const { col, row } = worldToOffset(x, z, HEX_RADIUS);
    if (col < 0 || row < 0 || widthChunks === 0) return false;
    const t = tileOf(col, row);
    return t !== null && ((terrainFlags[t.data.terrain?.[t.i] ?? 0] ?? 0) & FLAG_LAND) !== 0;
  };
  /** Open, vegetated land with no tree, stump, rock, building or worn path: room for a farm's field. */
  const fieldable = (col: number, row: number): boolean => {
    if (widthChunks === 0 || col < 0 || row < 0) return false;
    const t = tileOf(col, row);
    if (!t) return false;
    const flags = terrainFlags[t.data.terrain?.[t.i] ?? 0] ?? 0;
    if ((flags & FLAG_LAND) === 0 || (flags & FLAG_VEGETATED) === 0) return false;
    if ((t.data.trees?.[t.i] ?? 0) > 0 || (t.data.layers?.[STUMP_LAYER]?.[t.i] ?? 0) > 0) return false;
    // Not under a building or its walls: the game sows no field there either.
    if ((t.data.layers?.[FOOTPRINT_LAYER]?.[t.i] ?? 0) !== 0) return false;
    return (t.data.layers?.[PATH_LAYER]?.[t.i] ?? 0) === 0 && (t.data.layers?.[ROAD_LAYER]?.[t.i] ?? 0) === 0;
  };
  const paths = new TilePaths(
    (col, row) => {
      if (widthChunks === 0 || col < 0 || row < 0) return false;
      const t = tileOf(col, row);
      return t !== null && ((terrainFlags[t.data.terrain?.[t.i] ?? 0] ?? 0) & FLAG_LAND) !== 0;
    },
    (col, row) => {
      if (col < 0 || row < 0) return 0;
      const t = tileOf(col, row);
      return t?.data.layers?.[FOOTPRINT_LAYER]?.[t.i] ?? 0;
    },
  );
  const life = new LifeEffects(scene, uniforms, manifest, (x, z) => groundAt(x, z) ?? 0);
  const entities = new Entities(
    scene,
    objectMaterial,
    library,
    manifest,
    tileTop,
    (x, z) => groundAt(x, z) ?? 0,
    walkable,
    fieldable,
    paths,
    uniforms,
    options.assetUrl ?? (() => null),
    life,
    () => groundVersion,
    ghostMaterial,
    fieldMaterial,
  );
  const logisticsMap = new LogisticsMap(scene);
  const borders = new Borders(scene, (x, z) => groundAt(x, z) ?? 0);
  const flags = new Flags(scene, (x, z) => groundAt(x, z) ?? 0);
  const highlights = createHighlights(scene, HEX_RADIUS, (x, z) => groundAt(x, z) ?? 0);
  /** The highlights shown, and the ground they were laid on: laid again when chunks arrive. */
  let shownHighlights: readonly Highlight[] = [];
  let highlightGround = -1;

  /** Falls to 0 as the view zooms out to the logistics map, so nothing jumps where the map takes over. */
  const nearMap = () => Math.min(1, Math.max(0, (camera.zoom - MAP_ZOOM) / 0.25));
  /** Whether the air is drawn at all: the player's setting, or a weather asked for by a debug view. */
  const weatherOn = () => overlays['atmosphere']! || overlays['weather']! || overrides.weather !== null;
  /** The weather to go towards: the one a debug view asks for, else the map's own at this date. */
  const weatherNow = (sky: Sky): string => {
    if (overrides.weather !== null) return overrides.weather;
    const time = frame?.time;
    if (!overlays['weather'] || !time || frame?.seed === undefined) return 'clear';
    // Days here run from midnight; the game's run from dawn, so its nights belong to the next.
    const gameDay = Math.floor(frame.tick / time.ticksPerDay);
    const day = gameDay + (time.tickOfDay >= time.ticksPerDay * 0.75 ? 1 : 0);
    const { seasons } = time;
    const seasonAt = (d: number) => Math.floor(Math.max(0, d) / time.daysPerSeason);
    return weatherOf(frame.seed, day, sky.hour, (d) => {
      if (overrides.season !== null || !seasons) return sky.bad ?? sky.season;
      // Only the days of the season the game is in are known to be bad ones.
      if (sky.bad && seasonAt(d) === seasonAt(gameDay)) return sky.bad;
      return seasons[seasonAt(d) % seasons.length]!;
    });
  };
  /** How much of the view is water, and how much is wooded, 0..1. */
  const landInView = (): { water: number; trees: number } => {
    const { width, depth } = api.viewSize();
    let water = 0;
    let trees = 0;
    for (let i = 0; i < SAMPLES * SAMPLES; i++) {
      const x = target.x + (((i % SAMPLES) + 0.5) / SAMPLES - 0.5) * width * HEX_RADIUS;
      const z = target.z + ((Math.floor(i / SAMPLES) + 0.5) / SAMPLES - 0.5) * depth * HEX_RADIUS;
      const { col, row } = worldToOffset(x, z, HEX_RADIUS);
      const inside = col >= 0 && row >= 0 && col < widthChunks * CHUNK_SIZE;
      const t = inside ? tileOf(col, row) : null;
      if (!t) continue;
      if ((waterDepth[t.data.terrain?.[t.i] ?? 0] ?? 0) > 0) water++;
      else if ((t.data.trees?.[t.i] ?? 0) > 0) trees++;
    }
    return { water: water / SAMPLES ** 2, trees: trees / SAMPLES ** 2 };
  };

  /** What small life has seen of the land: looked at again about once a second, as the view moves. */
  const seen = { at: -Infinity, frame: 0, birds: 0, flocks: 0, sky: 0, spotsAt: '' };
  const updateSmallLife = (
    seconds: number,
    sky: { hour: number; season: string },
    on: boolean,
    hx: number,
    hz: number,
    pixel: number,
  ) => {
    if (!on) {
      birds.update(0, 0, 0, 0);
      fireflies.update(0, 1);
      return;
    }
    const day = 1 - uniforms.night.value;
    const passed = seconds - seen.at;
    if (passed > 1 || passed < 0) {
      const { water, trees } = landInView();
      seen.at = seconds;
      seen.birds = Math.min(1, (water + trees) / 0.25) * (sky.season === 'winter' ? 0.35 : 1);
      let top = target.y;
      for (let i = 0; i < 25; i++)
        top = Math.max(
          top,
          groundAt(target.x + ((i % 5) / 2 - 1) * hx, target.z + (Math.floor(i / 5) / 2 - 1) * hz) ?? top,
        );
      // Clear of the hills in view.
      if (passed > 5 || passed < 0) seen.sky = top + 6;
      seen.sky += (top + 6 - seen.sky) * 0.3;
    }
    // Birds stay down at night and in rain and snow.
    const flying = seen.birds * day * Math.max(0, 1 - 1.6 * Math.max(weather.rain, weather.snowfall));
    seen.flocks += (flying - seen.flocks) * Math.min(1, Math.max(0, seconds - seen.frame) * 0.5);
    seen.frame = seconds;
    birds.update(seen.flocks, target.x, seen.sky, target.z);

    // Fireflies: summer nights, up close, over grass by the trees and the water.
    const glow =
      sky.season === 'summer' && weather.rain === 0
        ? Math.max(0, uniforms.night.value * 2 - 1) * uniforms.weather.near.value
        : 0;
    if (glow > 0) {
      const now = [Math.round(target.x / 3), Math.round(target.z / 3), Math.round(hx), groundVersion].join();
      if (now !== seen.spotsAt) {
        seen.spotsAt = now;
        placeFireflies(hx, hz);
      }
    }
    fireflies.update(glow, pixel);
  };

  /** Give the fireflies their spots in and just round the view. The same spots each time for the same land. */
  const placeFireflies = (hx: number, hz: number) => {
    const alive = (col: number, row: number) => {
      const t = tileOf(col, row);
      return !!t && ((t.data.trees?.[t.i] ?? 0) > 0 || (waterDepth[t.data.terrain?.[t.i] ?? 0] ?? 0) > 0);
    };
    let n = 0;
    const cell = 2.4;
    const x0 = Math.floor((target.x - hx - 4) / cell);
    const x1 = Math.ceil((target.x + hx + 4) / cell);
    const z1 = Math.ceil((target.z + hz + 4) / cell);
    for (let cz = Math.floor((target.z - hz - 4) / cell); cz <= z1; cz++)
      for (let cx = x0; cx <= x1; cx++) {
        const roll = tileHash(cx, cz);
        if (roll % 100 >= 35) continue;
        const x = (cx + ((roll >>> 8) & 255) / 255) * cell;
        const z = (cz + ((roll >>> 16) & 255) / 255) * cell;
        const { col, row } = worldToOffset(x, z, HEX_RADIUS);
        const t = tileOf(col, row);
        if (!t || (waterDepth[t.data.terrain?.[t.i] ?? 0] ?? 0) > 0) continue;
        if (!alive(col, row) && !offsetSteps(row).some(([dc, dr]) => alive(col + dc, row + dr))) continue;
        const y = groundAt(x, z);
        if (y === null || n === MAX_FIREFLIES) continue;
        fireflies.spots.set([x, y, z], n++ * 3);
      }
    fireflies.placed(n);
  };

  /** Heights round the view, lowest first, for where fog lies. */
  const heights: number[] = [];
  /** Move the weather on and hand it to the materials. Returns how bright lightning is now, 0..1. */
  const updateWeather = (seconds: number, sky: Sky, map: boolean, halfH: number): number => {
    const w = uniforms.weather;
    // A loaded game opens in the weather it has, rather than under a clear sky.
    const first = weatherAt === null && frame !== null;
    const passed = Math.min(1, Math.max(0, seconds - (weatherAt ?? seconds)));
    if (frame) weatherAt = seconds;
    const on = weatherOn() && !map;
    easeWeather(weather, WEATHERS[weatherNow(sky)] ?? CLEAR, first ? Infinity : passed);
    // Clouds, wind and leaves of a clear day are a setting of their own.
    const airy = on && (overlays['atmosphere']! || overrides.weather !== null);
    w.seconds.value = seconds;
    w.drift.value += passed * (0.5 + 2 * weather.wind);
    w.rain.value = on ? weather.rain : 0;
    w.wet.value = on ? weather.wet : 0;
    w.freshSnow.value = on ? weather.freshSnow : 0;
    w.fog.value = on ? weather.fog : 0;
    w.clouds.value = airy ? weather.clouds * nearMap() : 0;
    w.sway.value = airy ? 0.35 + 1.3 * weather.wind : 0;
    w.near.value = Math.min(1, Math.max(0, camera.zoom - 0.8));
    const hx = halfH * aspect;
    const hz = halfH / depthForeshortening;
    if (on && weather.fog > 0) {
      heights.length = 0;
      for (let i = 0; i < 49; i++) {
        const x = target.x + ((i % 7) / 3 - 1) * hx;
        const z = target.z + (Math.floor(i / 7) / 3 - 1) * hz;
        const h = groundAt(x, z);
        if (h !== null) heights.push(h);
      }
      heights.sort((a, b) => a - b);
      const low = heights[Math.floor(heights.length / 5)] ?? target.y;
      // Follows the view slowly, so the fog doesn't jump as it pans.
      w.fogLow.value += (low - w.fogLow.value) * Math.min(1, passed * 1.5);
    }
    precipitation.update(
      on ? weather.rain : 0,
      on ? weather.snowfall : 0,
      airy && sky.season === 'autumn' && weather.snowfall === 0 ? 0.4 + 0.6 * weather.wind : 0,
      { target, hx, hz, pixel: (2 * halfH) / Math.max(1, canvas.clientHeight) },
    );
    w.frost.value = overlays['weather']! || overrides.weather !== null ? 1 : 0;
    updateSmallLife(seconds, sky, airy, hx, hz, (2 * halfH) / Math.max(1, canvas.clientHeight));
    const strike = weatherOn() ? lightningAt(seconds, weather.lightning) : null;
    if (strike && strike.id !== struck) {
      struck = strike.id;
      lightning.count++;
      lightning.distance = strike.distance;
    }
    return strike && on ? strike.light : 0;
  };

  let stats: FrameStats = {
    cpu: { terrain: 0, buildings: 0, settlers: 0, effects: 0, overlays: 0, submit: 0 },
    drawCalls: 0,
    triangles: 0,
    counts: { buildings: 0, walkers: 0, chunks: 0 },
  };
  const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL2';

  const api: Renderer = {
    backend,

    update(snapshot: FrameSnapshot) {
      frame = snapshot;
      const now = animClock();
      entities.update(snapshot, now);
      borders.set(snapshot.borders ?? []);
      flags.set(snapshot.buildings ?? []);
      logisticsMap.track(entities.walkerPositions(now));
      const world = snapshot.world;
      if (!world) return;
      widthChunks = world.widthChunks;
      heightChunks = world.heightChunks;
      uniforms.mapDepth.value = heightChunks * CHUNK_SIZE * 1.5 * HEX_RADIUS;
      if (world.depositKinds) depositNames = world.depositKinds;
      if (world.terrains) {
        terrainNames = world.terrains;
        terrainColors = world.terrains.map((name) =>
          manifest.terrain[name]
            ? colourOf(manifest, manifest.terrain[name])
            : (TERRAIN_COLORS[name] ?? MISSING_COLOR),
        );
        terrainFlags = world.terrains.map(
          (name) =>
            (WATER.has(name) ? 0 : FLAG_LAND) | (manifest.vegetated.includes(name) ? FLAG_VEGETATED : 0),
        );
        waterDepth = world.terrains.map((name) =>
          name === 'deep-water' ? DEEP_DEPTH : name === 'shallow-water' ? SHALLOW_DEPTH : 0,
        );
        terrainLift = world.terrains.map((name) => (name === 'mountain' ? MOUNTAIN_LIFT : 0));
        pineTerrains = new Set(
          world.terrains.flatMap((name, i) => (manifest.trees.pineTerrains.includes(name) ? [i] : [])),
        );
      }
      if (world.matureTreeStage) matureStage = world.matureTreeStage;
      if (world.depositKinds) {
        mineralView = { ...mineralView, kinds: world.depositKinds };
        mineralCache = null;
      }
      if (snapshot.minerals) {
        const m = snapshot.minerals;
        if (m.revealAll !== mineralView.revealAll || m.hidden.join() !== mineralView.hidden.join()) {
          mineralView = { ...mineralView, hidden: [...m.hidden], revealAll: m.revealAll };
          mineralCache = null;
        }
      }
      if (world.overview && !overview) buildOverview(world.overview);
      // Changes the game made. Chunks we don't hold are fetched fresh when the camera gets there.
      for (const chunk of world.chunks) if (chunks.has(chunk.index)) applyChunk(chunk);
      if (!centred && world.starts) {
        const start = world.starts[0] ?? {
          col: (widthChunks * CHUNK_SIZE) >> 1,
          row: (heightChunks * CHUNK_SIZE) >> 1,
        };
        centreOn(start.col, start.row);
        api.setZoom(START_ZOOM);
        centred = true;
      }
    },

    wantedChunks(max: number): number[] {
      if (widthChunks === 0 || camera.zoom < DETAIL_ZOOM) return [];
      const v = visibleChunks();
      const wanted: { index: number; d: number }[] = [];
      for (let z = v.z0; z <= v.z1; z++) {
        for (let x = v.x0; x <= v.x1; x++) {
          const index = z * widthChunks + x;
          if (!chunks.has(index)) wanted.push({ index, d: (x - v.cx) ** 2 + (z - v.cz) ** 2 });
        }
      }
      wanted.sort((a, b) => a.d - b.d || a.index - b.index);
      return wanted.slice(0, max).map((w) => w.index);
    },

    loadChunks(loaded: readonly WorldChunkData[]) {
      for (const chunk of loaded) applyChunk(chunk);
      if (groundPending) settleTarget();
      if (chunks.size <= MAX_LOADED_CHUNKS) return;
      // Drop the chunks farthest from the camera.
      const v = visibleChunks();
      const byDistance = [...chunks.keys()].sort((a, b) => {
        const da = ((a % widthChunks) - v.cx) ** 2 + (Math.floor(a / widthChunks) - v.cz) ** 2;
        const db = ((b % widthChunks) - v.cx) ** 2 + (Math.floor(b / widthChunks) - v.cz) ** 2;
        return db - da;
      });
      for (const index of byDistance.slice(0, chunks.size - MAX_LOADED_CHUNKS)) removeChunk(index);
    },

    render(alpha: number) {
      const tStart = performance.now();
      const now = animClock();
      uniforms.seconds.value = now / 1000;
      const detail = camera.zoom >= DETAIL_ZOOM;
      const map = camera.zoom < MAP_ZOOM;
      const sky = skyAt(frame?.time, overrides, alpha);
      const halfH = VIEW_HEIGHT / 2 / camera.zoom;
      const flash = updateWeather(now / 1000, sky, map, halfH);
      lighting.apply(sky, uniforms, target, weatherOn() ? weather : null, flash);
      lighting.fitShadows(halfH * aspect, halfH / depthForeshortening, camera.zoom >= SHADOW_ZOOM);
      artSeason = Lighting.artSeason(sky);
      uniforms.mapMode.value = Math.min(1, Math.max(0, (MAP_ZOOM - camera.zoom) / (MAP_ZOOM * 0.3)));

      // Highlights set before their chunks arrived lie at height 0, under the ground.
      if (highlightGround !== groundVersion && shownHighlights.length > 0) {
        highlights.set(shownHighlights);
        highlightGround = groundVersion;
      }

      // Trees follow model loads and season changes, a few chunks per frame.
      const key = natureKey();
      let rebuilt = 0;
      for (const view of chunks.values()) {
        if (rebuilt >= TREE_REBUILDS_PER_FRAME) break;
        if (view.treeKey !== key) {
          buildTrees(view);
          rebuilt++;
        }
      }

      // Terrain joins up with neighbours that arrived after it, a few chunks per frame.
      let joined = 0;
      for (const view of chunks.values()) {
        if (joined >= TERRAIN_REBUILDS_PER_FRAME) break;
        if (view.stale) {
          rebuildTerrain(view);
          joined++;
        }
      }
      uniforms.grid.value = overlays['grid'] ? 1 : 0;

      for (const view of chunks.values()) {
        view.terrain.visible = detail;
        if (view.water) view.water.visible = detail;
        if (view.deposits) view.deposits.visible = detail && overlays['deposits']!;
      }
      refillNature(target.x, target.z, halfH * aspect, halfH / depthForeshortening, detail);
      const tTerrain = performance.now();
      const time = frame?.time;
      const clock = time
        ? {
            // The hour override moves commuters too; the day starts at dawn (06:00).
            tickOfDay:
              overrides.hour !== null
                ? ((((overrides.hour - 6 + 24) % 24) / 24) * time.ticksPerDay) | 0
                : time.tickOfDay + alpha,
            ticksPerDay: time.ticksPerDay,
          }
        : null;
      uniforms.life.value = overlays['life'] ? 1 : 0;
      const view = {
        cx: target.x,
        cz: target.z,
        hx: halfH * aspect,
        hz: halfH / depthForeshortening,
        zoom: camera.zoom,
      };
      life.begin(view, overlays['life']! && !map, overlays['lanterns']!);
      const tLife = performance.now();
      entities.draw(now, artSeason, overrides, map, clock, view);
      const tEntities = performance.now();
      life.end();
      const tEffects = performance.now();
      const pixel = VIEW_HEIGHT / camera.zoom / Math.max(1, canvas.clientHeight);
      const goods = frame?.goods ?? [];
      borders.draw(!map, groundVersion);
      flags.draw(!map, groundVersion);
      logisticsMap.draw(
        frame,
        map ? entities.walkerPositions(now) : [],
        map,
        overlays['areas']!,
        pixel,
        tileTop,
        (good) => entities.goodColour(goods[good]),
        // Surface hints are part of the ground: they show even with the Minerals layer off.
        map ? (overlays['minerals'] ? mineralMarks() : mineralMarks().filter((m) => m.hint)) : null,
        borders.edges,
      );
      const tOverlays = performance.now();
      if (overlays['picture']! && !map) {
        post ??= new PostEffects(renderer, scene, camera);
        post.render(sky.bad ?? sky.season, uniforms.night.value, weather.overcast, camera.zoom, nearMap());
      } else renderer.render(scene, camera);
      const tEnd = performance.now();
      const info = (renderer as unknown as { info?: { render?: { drawCalls?: number; triangles?: number } } })
        .info?.render;
      stats = {
        cpu: {
          terrain: tTerrain - tStart,
          buildings: entities.timing.buildings,
          settlers: entities.timing.settlers,
          effects: tLife - tTerrain + entities.timing.effects + (tEffects - tEntities),
          overlays: tOverlays - tEffects,
          submit: tEnd - tOverlays,
        },
        drawCalls: info?.drawCalls ?? 0,
        triangles: info?.triangles ?? 0,
        counts: { ...entities.counts, chunks: chunks.size },
      };
    },

    frameStats: () => stats,

    resize(width: number, height: number) {
      renderer.setSize(width, height, false);
      aspect = width / Math.max(1, height);
      updateProjection();
    },

    panBy(dx: number, dy: number) {
      const unitsPerPixel = VIEW_HEIGHT / camera.zoom / Math.max(1, canvas.clientHeight);
      target.x -= dx * unitsPerPixel;
      target.z -= (dy * unitsPerPixel) / depthForeshortening;
      placeCamera();
    },

    zoomBy(factor: number) {
      api.setZoom(camera.zoom * factor);
    },

    zoomRange: { min: MIN_ZOOM, max: MAX_ZOOM, detail: DETAIL_ZOOM, map: MAP_ZOOM },

    setZoom(zoom: number) {
      camera.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
      camera.updateProjectionMatrix();
    },

    lookAt(col: number, row: number) {
      centreOn(col, row);
      centred = true;
    },

    camera() {
      const row = Math.round(target.z / (1.5 * HEX_RADIUS));
      const col = Math.round(target.x / (SQRT3 * HEX_RADIUS) - 0.5 * (row & 1));
      return { col, row, zoom: camera.zoom };
    },

    viewSize() {
      const height = VIEW_HEIGHT / camera.zoom;
      return { width: (height * aspect) / HEX_RADIUS, depth: height / depthForeshortening / HEX_RADIUS };
    },

    workersInView() {
      const seen: SeenWorker[] = [];
      for (const w of entities.atWork) {
        position.set(w.x, w.y, w.z).project(camera);
        const { x, y } = position;
        if (Math.abs(x) <= 1 && Math.abs(y) <= 1)
          seen.push({ id: w.id, job: w.job, clip: w.clip, phase: w.phase, x, y });
      }
      return seen;
    },

    surroundings() {
      const { hour, season } = skyAt(frame?.time, overrides, 0);
      const air = weatherOn() ? weather : CLEAR;
      return {
        hour,
        season,
        ...landInView(),
        rain: air.rain,
        snowfall: air.snowfall,
        wind: air.wind,
        lightning: { ...lightning },
      };
    },

    mapImage() {
      if (!mapPicture) return null;
      for (const index of [...mapDirty]) {
        const view = chunks.get(index);
        if (view) paintMapChunk(view.data);
        else mapDirty.delete(index);
      }
      return { ...mapPicture, chunks: mapChunks, chunkPixels: CHUNK_PIXELS, version: mapVersion };
    },

    overlays: () => ({ ...overlays }),

    setOverlay(name: string, on: boolean) {
      if (!(name in overlays))
        throw new Error(`No overlay "${name}". Overlays: ${Object.keys(overlays).join(', ')}`);
      overlays[name] = on;
    },

    overrides: () => ({ ...overrides }),

    setOverride(name, value) {
      if (!(name in overrides)) throw new Error(`No view override "${String(name)}"`);
      overrides[name] = value;
    },

    assetStatus: () => ({ loading: library.loading, failed: [...library.failed] }),

    tileToScreen(col: number, row: number) {
      if (!tileOf(col, row) || col < 0 || row < 0) return null;
      const p = offsetToWorld(col, row, HEX_RADIUS);
      position.set(p.x, groundAt(p.x, p.y) ?? 0, p.y).project(camera);
      return {
        x: ((position.x + 1) / 2) * canvas.clientWidth,
        y: ((1 - position.y) / 2) * canvas.clientHeight,
      };
    },

    pickTile(x: number, y: number) {
      return pickTile(x, y, {
        camera,
        canvas,
        radius: HEX_RADIUS,
        groundAt,
        maxTop: HIGHEST,
        minTop: LOWEST,
      });
    },

    setHighlights(list: readonly Highlight[]) {
      highlights.set(list);
      shownHighlights = list;
      highlightGround = groundVersion;
    },

    setGhost(ghost) {
      entities.setGhost(ghost);
    },

    capture() {
      api.render(1);
      return canvas.toDataURL('image/png');
    },

    dispose() {
      for (const index of [...chunks.keys()]) removeChunk(index);
      if (overview) {
        overview.geometry.dispose();
        (overview.material as THREE.Material).dispose();
      }
      naturePools.dispose();
      entities.dispose();
      life.dispose();
      logisticsMap.dispose();
      borders.dispose();
      flags.dispose();
      lighting.dispose();
      library.dispose();
      highlights.dispose();
      tileMaterial.dispose();
      waterSurface.dispose();
      objectMaterial.dispose();
      plantMaterial.dispose();
      fieldMaterial.dispose();
      precipitation.dispose();
      birds.dispose();
      fireflies.dispose();
      post?.dispose();
      fallbackTree.geometry.dispose();
      mineralStandIns.dispose();
      depositGeometry.dispose();
      depositMaterial.dispose();
      renderer.dispose();
    },
  };
  return api;
}
