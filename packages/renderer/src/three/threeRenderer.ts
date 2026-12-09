import {
  CHUNK_SHIFT,
  CHUNK_SIZE,
  CHUNK_TILES,
  neighbor,
  offsetToWorld,
  type WorldChunkData,
  type WorldOverview,
} from '@game/world';
import * as THREE from 'three/webgpu';
import { colourOf, EMPTY_MANIFEST, modelPath, type AssetManifest } from '../assets';
import type { FrameSnapshot, Highlight, Renderer, RendererOptions, ViewOverrides } from '../renderer';
import { Entities, tileHash } from './entities';
import { Lighting, skyAt } from './lighting';
import { LogisticsMap } from './logisticsMap';
import {
  FLAG_LAND,
  FLAG_VEGETATED,
  GROUND_BASE,
  GROUND_FLAGS,
  INST_ITEM_SIZE,
  modelMaterial,
  sharedUniforms,
  terrainMaterial,
} from './materials';
import { ModelLibrary, type Model } from './models';
import { releaseGeometry } from './pool';
import { FINISHED, NEVER } from './soup';
import { createHighlights, pickTile } from './highlights';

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
/** Tiles at or above this height are drawn snow-capped. */
const SNOW_HEIGHT = 90;
const DEPOSIT_COLORS = [0xb0b0b0, 0x202020, 0xb5562a, 0xffffff, 0xc4793e, 0xff00ff];
const WATER = new Set(['deep-water', 'shallow-water']);
/** The logistics module's wear layer: band per tile, muddy bands offset (see the manifest's `paths`). */
const PATH_LAYER = 'path-band';

const HEX_RADIUS = 1;
const HEIGHT_STEP = 0.2;
/** Hex columns reach down to here, below the deepest sea floor, so cliffs have no gaps. */
const COLUMN_BOTTOM = -12;
/** World units visible top to bottom at zoom 1. */
const VIEW_HEIGHT = 60;
/** Fixed camera angle: offset from the point the camera looks at. No rotation for now. */
// Far back along the view direction, so the whole map stays in front of the camera at any zoom.
const CAMERA_OFFSET = new THREE.Vector3(0, 80, 60).setLength(12000);
const MIN_ZOOM = 0.004;
const MAX_ZOOM = 8;
/** Below this zoom only the overview is drawn: terrain colour, no tiles. */
const DETAIL_ZOOM = 0.15;
/** Below this zoom the logistics map replaces settlers and buildings. */
const MAP_ZOOM = 0.4;
/** Most detailed chunks kept loaded; the farthest go first. */
const MAX_LOADED_CHUNKS = 110;
/** Chunks whose trees are rebuilt per frame after a model or season change. */
const TREE_REBUILDS_PER_FRAME = 6;
const SQRT3 = 1.7320508075688772;

interface ChunkView {
  data: WorldChunkData;
  tiles: THREE.InstancedMesh;
  trees: THREE.InstancedMesh[];
  /** Which tree models the trees were built with. */
  treeKey: string;
  deposits: THREE.InstancedMesh | null;
}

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
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: options.antialias ?? true });
  await renderer.init();
  renderer.setPixelRatio(options.pixelRatio ?? Math.min(window.devicePixelRatio, 2));

  const manifest: AssetManifest = options.assets ?? EMPTY_MANIFEST;
  const library = new ModelLibrary(manifest, options.assetUrl ?? (() => null));
  library.preload();

  const scene = new THREE.Scene();
  const lighting = new Lighting(scene);
  const uniforms = sharedUniforms();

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

  // One hex column of height 1 from y = 0 down to y = -1; scaled per tile to reach COLUMN_BOTTOM.
  const tileGeometry = new THREE.CylinderGeometry(HEX_RADIUS * 0.985, HEX_RADIUS * 0.985, 1, 6);
  tileGeometry.translate(0, -0.5, 0);
  const tileMaterial = terrainMaterial(uniforms, {
    bands: pathBands,
    mud: pal(manifest.paths.mud, 0x5a4230),
    mudFrom: manifest.paths.mudFrom,
    snow: pal('snow', 0xeef3f7),
    slush: pal('slush', 0x8f8577),
  });
  const objectMaterial = modelMaterial(uniforms, pal('snow', 0xeef3f7));
  const depositGeometry = new THREE.OctahedronGeometry(0.45);
  const depositMaterial = new THREE.MeshStandardNodeMaterial({ roughness: 0.5 });
  const fallbackTree = fallbackTreeModel();

  const chunks = new Map<number, ChunkView>();
  const overlays: Record<string, boolean> = { deposits: options.showDeposits ?? false, areas: false };
  const overrides: ViewOverrides = { construction: null, hour: null, season: null };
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
  let terrainFlags: number[] = [];
  let pineTerrains = new Set<number>();
  let matureStage = 1;
  let overview: THREE.Mesh | null = null;
  let centred = false;
  let frame: FrameSnapshot | null = null;
  let artSeason = 'summer';

  /** Height of a tile's top in world units; 0 where the chunk isn't loaded. */
  const tileTop = (col: number, row: number): number => {
    if (widthChunks === 0 || col < 0 || row < 0) return 0;
    const view = chunks.get((row >> CHUNK_SHIFT) * widthChunks + (col >> CHUNK_SHIFT));
    const h = view?.data.height?.[((row & (CHUNK_SIZE - 1)) << CHUNK_SHIFT) | (col & (CHUNK_SIZE - 1))] ?? 0;
    return h * HEIGHT_STEP;
  };

  /** Path band of a tile, from this chunk or whichever loaded chunk holds it. */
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
    return Math.min(GROUND_BASE - 1, data?.layers?.[PATH_LAYER]?.[i] ?? 0);
  };

  const tileColor = (terrain: number, height: number): number => {
    if (terrainNames[terrain] === 'mountain' && height >= SNOW_HEIGHT) return SNOW_COLOR;
    return terrainColors[terrain] ?? MISSING_COLOR;
  };

  /** Remove a mesh and free its own per-instance buffers, leaving the shared shape alone. */
  const disposeMesh = (mesh: THREE.InstancedMesh) => {
    scene.remove(mesh);
    mesh.dispose();
    if (mesh.geometry !== depositGeometry) releaseGeometry(mesh.geometry);
  };

  const disposeTrees = (view: ChunkView) => {
    for (const t of view.trees) disposeMesh(t);
    view.trees = [];
  };

  const removeChunk = (index: number) => {
    const view = chunks.get(index);
    if (!view) return;
    disposeMesh(view.tiles);
    disposeTrees(view);
    if (view.deposits) disposeMesh(view.deposits);
    chunks.delete(index);
  };

  const treeModels = (): { leafy: Model; pine: Model; key: string } => {
    const s = manifest.scale * (manifest.trees.scale ?? 1);
    const leafy = library.plain(modelPath(manifest, manifest.trees.leafy, artSeason), s) ?? fallbackTree;
    const pine = library.plain(modelPath(manifest, manifest.trees.pine, artSeason), s) ?? fallbackTree;
    return { leafy, pine, key: `${artSeason}:${leafy.final}:${pine.final}` };
  };

  /** Trees of a chunk as two instanced meshes, leafy and pine, sized by growth stage. */
  const buildTrees = (view: ChunkView) => {
    disposeTrees(view);
    const chunk = view.data;
    const models = treeModels();
    view.treeKey = models.key;
    if (!chunk.trees) return;
    const baseCol = (chunk.index % widthChunks) * CHUNK_SIZE;
    const baseRow = Math.floor(chunk.index / widthChunks) * CHUNK_SIZE;
    const kinds: { model: Model; tiles: number[] }[] = [
      { model: models.leafy, tiles: [] },
      { model: models.pine, tiles: [] },
    ];
    for (let i = 0; i < CHUNK_TILES; i++) {
      if (!chunk.trees[i]) continue;
      const col = baseCol + (i & (CHUNK_SIZE - 1));
      const row = baseRow + (i >> CHUNK_SHIFT);
      const pine = pineTerrains.has(chunk.terrain?.[i] ?? 0) || (tileHash(col, row) & 7) === 0;
      kinds[pine ? 1 : 0]!.tiles.push(i);
    }
    for (const kind of kinds) {
      if (kind.tiles.length === 0) continue;
      const g = new THREE.BufferGeometry();
      for (const [name, attr] of Object.entries(kind.model.geometry.attributes)) g.setAttribute(name, attr);
      const inst = new Float32Array(kind.tiles.length * INST_ITEM_SIZE);
      for (let k = 0; k < kind.tiles.length; k++) inst[k * INST_ITEM_SIZE] = FINISHED;
      g.setAttribute('inst', new THREE.InstancedBufferAttribute(inst, INST_ITEM_SIZE));
      const mesh = new THREE.InstancedMesh(g, objectMaterial, kind.tiles.length);
      kind.tiles.forEach((i, n) => {
        const stage = chunk.trees![i]!;
        const col = baseCol + (i & (CHUNK_SIZE - 1));
        const row = baseRow + (i >> CHUNK_SHIFT);
        const p = offsetToWorld(col, row, HEX_RADIUS);
        const hash = tileHash(col, row);
        const s = (0.35 + (0.65 * stage) / matureStage) * (0.85 + ((hash >> 16) & 255) / 900);
        // A little per-tile jitter and turn so forests don't look planted on a grid.
        const jx = (hash & 255) / 255 - 0.5;
        const jz = ((hash >> 8) & 255) / 255 - 0.5;
        rotation.setFromAxisAngle(yAxis, ((hash >> 4) & 255) / 40);
        matrix.compose(
          position.set(p.x + jx * 0.6, (chunk.height?.[i] ?? 0) * HEIGHT_STEP, p.y + jz * 0.6),
          rotation,
          scale.set(s, s, s),
        );
        mesh.setMatrixAt(n, matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      scene.add(mesh);
      view.trees.push(mesh);
    }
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

  const applyChunk = (chunk: WorldChunkData) => {
    removeChunk(chunk.index);
    const base = {
      col: (chunk.index % widthChunks) * CHUNK_SIZE,
      row: Math.floor(chunk.index / widthChunks) * CHUNK_SIZE,
    };

    // The column shape is shared; colour and ground are per tile.
    const g = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(tileGeometry.attributes)) g.setAttribute(name, attr);
    g.setIndex(tileGeometry.index);
    const tint = new Float32Array(CHUNK_TILES * 3);
    const ground = new Float32Array(CHUNK_TILES);
    const tiles = new THREE.InstancedMesh(g, tileMaterial, CHUNK_TILES);
    for (let i = 0; i < CHUNK_TILES; i++) {
      const p = offsetToWorld(base.col + (i & (CHUNK_SIZE - 1)), base.row + (i >> CHUNK_SHIFT), HEX_RADIUS);
      const h = chunk.height?.[i] ?? 0;
      const top = h * HEIGHT_STEP;
      matrix.compose(position.set(p.x, top, p.y), rotation.identity(), scale.set(1, top - COLUMN_BOTTOM, 1));
      tiles.setMatrixAt(i, matrix);
      color.setHex(tileColor(chunk.terrain?.[i] ?? 0, h));
      tint[i * 3] = color.r;
      tint[i * 3 + 1] = color.g;
      tint[i * 3 + 2] = color.b;
      ground[i] = groundValue(chunk, base, i);
    }
    g.setAttribute('tint', new THREE.InstancedBufferAttribute(tint, 3));
    g.setAttribute('ground', new THREE.InstancedBufferAttribute(ground, 1));
    tiles.instanceMatrix.needsUpdate = true;
    tiles.computeBoundingSphere();
    scene.add(tiles);

    let deposits: THREE.InstancedMesh | null = null;
    if (chunk.deposits.length > 0) {
      const count = chunk.deposits.length / 2;
      deposits = new THREE.InstancedMesh(depositGeometry, depositMaterial, count);
      for (let k = 0; k < count; k++) {
        const i = chunk.deposits[2 * k]!;
        const kind = chunk.deposits[2 * k + 1]! >>> 16;
        const p = offsetToWorld(base.col + (i & (CHUNK_SIZE - 1)), base.row + (i >> CHUNK_SHIFT), HEX_RADIUS);
        matrix.makeTranslation(p.x, (chunk.height?.[i] ?? 0) * HEIGHT_STEP + 0.6, p.y);
        deposits.setMatrixAt(k, matrix);
        deposits.setColorAt(k, color.setHex(DEPOSIT_COLORS[kind] ?? MISSING_COLOR));
      }
      deposits.instanceMatrix.needsUpdate = true;
      if (deposits.instanceColor) deposits.instanceColor.needsUpdate = true;
      deposits.computeBoundingSphere();
      scene.add(deposits);
    }
    const view: ChunkView = { data: chunk, tiles, trees: [], treeKey: '', deposits };
    chunks.set(chunk.index, view);
    buildTrees(view);
  };

  /** The whole map as one textured plane, one texel per plan cell, under the chunk tiles. */
  const buildOverview = (data: WorldOverview) => {
    const pixels = new Uint8Array(data.w * data.h * 4);
    // Rivers take the shallow water's colour, so they match the sea and lakes.
    const shallow = terrainNames.indexOf('shallow-water');
    const riverColor = shallow >= 0 ? tileColor(shallow, 0) : TERRAIN_COLORS['shallow-water']!;
    for (let y = 0; y < data.h; y++) {
      for (let x = 0; x < data.w; x++) {
        const c = y * data.w + x;
        const height = data.height[c]!;
        let hex = data.river[c] ? riverColor : tileColor(data.terrain[c]!, height);
        if (!data.river[c] && height > 0) {
          // Lighten with height so mountain ranges read from far away.
          const lift = Math.min(60, height);
          color.setHex(hex).lerp(new THREE.Color(0xffffff), lift / 200);
          hex = color.getHex();
        }
        // Texture rows run south to north on the plane.
        const p = ((data.h - 1 - y) * data.w + x) * 4;
        pixels[p] = (hex >> 16) & 255;
        pixels[p + 1] = (hex >> 8) & 255;
        pixels[p + 2] = hex & 255;
        pixels[p + 3] = 255;
      }
    }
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
    plane.position.set(width / 2, -0.4, depth / 2);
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

  const entities = new Entities(scene, objectMaterial, library, manifest, tileTop);
  const logisticsMap = new LogisticsMap(scene);
  /** Top of a tile for picking: null off the map, 0 where its chunk isn't loaded. */
  const pickTop = (col: number, row: number): number | null =>
    col < 0 || row < 0 || col >= widthChunks * CHUNK_SIZE || row >= heightChunks * CHUNK_SIZE
      ? null
      : tileTop(col, row);
  const highlights = createHighlights(scene, HEX_RADIUS, (col, row) => {
    const p = offsetToWorld(col, row, HEX_RADIUS);
    return { x: p.x, y: tileTop(col, row), z: p.y };
  });

  const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL2';

  const api: Renderer = {
    backend,

    update(snapshot: FrameSnapshot) {
      frame = snapshot;
      const now = performance.now();
      entities.update(snapshot, now);
      logisticsMap.track(entities.walkerPositions(now));
      const world = snapshot.world;
      if (!world) return;
      widthChunks = world.widthChunks;
      heightChunks = world.heightChunks;
      uniforms.mapDepth.value = heightChunks * CHUNK_SIZE * 1.5 * HEX_RADIUS;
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
        pineTerrains = new Set(
          world.terrains.flatMap((name, i) => (manifest.trees.pineTerrains.includes(name) ? [i] : [])),
        );
      }
      if (world.matureTreeStage) matureStage = world.matureTreeStage;
      if (world.overview && !overview) buildOverview(world.overview);
      // Changes the game made. Chunks we don't hold are fetched fresh when the camera gets there.
      for (const chunk of world.chunks) if (chunks.has(chunk.index)) applyChunk(chunk);
      if (!centred && world.starts) {
        const start = world.starts[0] ?? {
          col: (widthChunks * CHUNK_SIZE) >> 1,
          row: (heightChunks * CHUNK_SIZE) >> 1,
        };
        const p = offsetToWorld(start.col, start.row, HEX_RADIUS);
        target.set(p.x, 0, p.y);
        placeCamera();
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
      const now = performance.now();
      const detail = camera.zoom >= DETAIL_ZOOM;
      const map = camera.zoom < MAP_ZOOM;
      const sky = skyAt(frame?.time, overrides, alpha);
      lighting.apply(sky, uniforms, target);
      artSeason = Lighting.artSeason(sky);
      uniforms.mapMode.value = Math.min(1, Math.max(0, (MAP_ZOOM - camera.zoom) / (MAP_ZOOM * 0.3)));

      // Trees follow model loads and season changes, a few chunks per frame.
      const key = treeModels().key;
      let rebuilt = 0;
      for (const view of chunks.values()) {
        if (rebuilt >= TREE_REBUILDS_PER_FRAME) break;
        if (view.treeKey !== key) {
          buildTrees(view);
          rebuilt++;
        }
      }

      for (const view of chunks.values()) {
        view.tiles.visible = detail;
        for (const t of view.trees) t.visible = detail;
        if (view.deposits) view.deposits.visible = detail && overlays['deposits']!;
      }
      entities.draw(now, artSeason, overrides, map);
      const pixel = VIEW_HEIGHT / camera.zoom / Math.max(1, canvas.clientHeight);
      const goods = frame?.goods ?? [];
      logisticsMap.draw(
        frame,
        map ? entities.walkerPositions(now) : [],
        map,
        overlays['areas']!,
        pixel,
        tileTop,
        (good) => entities.goodColour(goods[good]),
      );
      renderer.render(scene, camera);
    },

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
      const p = offsetToWorld(col, row, HEX_RADIUS);
      target.set(p.x, 0, p.y);
      placeCamera();
      centred = true;
    },

    camera() {
      const row = Math.round(target.z / (1.5 * HEX_RADIUS));
      const col = Math.round(target.x / (SQRT3 * HEX_RADIUS) - 0.5 * (row & 1));
      return { col, row, zoom: camera.zoom };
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

    pickTile(x: number, y: number) {
      return pickTile(x, y, {
        camera,
        canvas,
        radius: HEX_RADIUS,
        tileTop: pickTop,
        maxTop: 256 * HEIGHT_STEP,
        minTop: COLUMN_BOTTOM,
      });
    },

    setHighlights(list: readonly Highlight[]) {
      highlights.set(list);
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
      entities.dispose();
      logisticsMap.dispose();
      lighting.dispose();
      library.dispose();
      highlights.dispose();
      tileGeometry.dispose();
      tileMaterial.dispose();
      objectMaterial.dispose();
      fallbackTree.geometry.dispose();
      depositGeometry.dispose();
      depositMaterial.dispose();
      renderer.dispose();
    },
  };
  return api;
}
