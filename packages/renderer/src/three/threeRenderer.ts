import {
  CHUNK_SHIFT,
  CHUNK_SIZE,
  CHUNK_TILES,
  offsetToWorld,
  type WorldChunkData,
  type WorldOverview,
} from '@game/world';
import * as THREE from 'three/webgpu';
import type { FrameSnapshot, Highlight, Renderer, RendererOptions } from '../renderer';
import { createHighlights, pickTile } from './highlights';

/** Placeholder colours by terrain name until terrain art comes from the base mod. */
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
const RIVER_COLOR = 0x4c8dbf;
/** Tiles at or above this height are drawn snow-capped. */
const SNOW_HEIGHT = 90;
const DEPOSIT_COLORS = [0xb0b0b0, 0x202020, 0xb5562a, 0xffffff, 0xc4793e, 0xff00ff];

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
/** Most detailed chunks kept loaded; the farthest go first. */
const MAX_LOADED_CHUNKS = 110;
const SQRT3 = 1.7320508075688772;

interface ChunkView {
  tiles: THREE.InstancedMesh;
  trees: THREE.InstancedMesh | null;
  deposits: THREE.InstancedMesh | null;
}

/**
 * three.js renderer, used as a low-level toolkit: instanced meshes per chunk,
 * filled from snapshot arrays, plus one textured plane for the whole-map
 * overview at far zoom. No Object3D per game entity.
 * Uses WebGPU where available and falls back to WebGL2 automatically.
 */
export async function createThreeRenderer(
  canvas: HTMLCanvasElement,
  options: RendererOptions = {},
): Promise<Renderer> {
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: true });
  await renderer.init();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xa9cfe6);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x4a5a3a, 1.4));
  const sun = new THREE.DirectionalLight(0xfff4e0, 2.2);
  sun.position.set(-40, 80, 30);
  scene.add(sun);

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 100, 30000);
  const target = new THREE.Vector3();
  // Moving the target one unit along the ground's depth axis moves it this much on screen.
  const depthForeshortening = CAMERA_OFFSET.y / CAMERA_OFFSET.length();
  let aspect = 1;

  const placeCamera = () => {
    camera.position.copy(target).add(CAMERA_OFFSET);
    camera.lookAt(target);
    sun.position.copy(target).add(new THREE.Vector3(-40, 80, 30));
    sun.target.position.copy(target);
    sun.target.updateMatrixWorld();
  };
  const updateProjection = () => {
    const h = VIEW_HEIGHT / 2;
    camera.left = -h * aspect;
    camera.right = h * aspect;
    camera.top = h;
    camera.bottom = -h;
    camera.updateProjectionMatrix();
  };

  // One hex column of height 1 from y = 0 down to y = -1; scaled per tile to reach COLUMN_BOTTOM.
  const tileGeometry = new THREE.CylinderGeometry(HEX_RADIUS * 0.985, HEX_RADIUS * 0.985, 1, 6);
  tileGeometry.translate(0, -0.5, 0);
  const tileMaterial = new THREE.MeshStandardNodeMaterial({ flatShading: true, roughness: 0.95 });
  const treeGeometry = new THREE.ConeGeometry(0.55, 2.2, 5);
  treeGeometry.translate(0, 1.1, 0);
  const treeMaterial = new THREE.MeshStandardNodeMaterial({ flatShading: true, roughness: 0.9 });
  const depositGeometry = new THREE.OctahedronGeometry(0.45);
  const depositMaterial = new THREE.MeshStandardNodeMaterial({ roughness: 0.5 });

  const chunks = new Map<number, ChunkView>();
  /** Height layer per loaded chunk, for picking and highlights. */
  const heights = new Map<number, ArrayLike<number> | null>();
  const overlays: Record<string, boolean> = { deposits: options.showDeposits ?? false };
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const rotation = new THREE.Quaternion();

  let widthChunks = 0;
  let heightChunks = 0;
  let terrainColors: number[] = [];
  let terrainNames: string[] = [];
  let matureStage = 1;
  let overview: THREE.Mesh | null = null;
  let centred = false;

  const tileColor = (terrain: number, height: number): number => {
    if (terrainNames[terrain] === 'mountain' && height >= SNOW_HEIGHT) return SNOW_COLOR;
    return terrainColors[terrain] ?? MISSING_COLOR;
  };

  const removeChunk = (index: number) => {
    const view = chunks.get(index);
    if (!view) return;
    for (const mesh of [view.tiles, view.trees, view.deposits]) {
      if (!mesh) continue;
      scene.remove(mesh);
      mesh.dispose();
    }
    chunks.delete(index);
    heights.delete(index);
  };

  const applyChunk = (chunk: WorldChunkData) => {
    removeChunk(chunk.index);
    const baseCol = (chunk.index % widthChunks) * CHUNK_SIZE;
    const baseRow = Math.floor(chunk.index / widthChunks) * CHUNK_SIZE;

    const tiles = new THREE.InstancedMesh(tileGeometry, tileMaterial, CHUNK_TILES);
    let treeCount = 0;
    for (let i = 0; i < CHUNK_TILES; i++) {
      const p = offsetToWorld(baseCol + (i & (CHUNK_SIZE - 1)), baseRow + (i >> CHUNK_SHIFT), HEX_RADIUS);
      const h = chunk.height?.[i] ?? 0;
      const top = h * HEIGHT_STEP;
      matrix.compose(position.set(p.x, top, p.y), rotation, scale.set(1, top - COLUMN_BOTTOM, 1));
      tiles.setMatrixAt(i, matrix);
      tiles.setColorAt(i, color.setHex(tileColor(chunk.terrain?.[i] ?? 0, h)));
      if (chunk.trees?.[i]) treeCount++;
    }
    tiles.instanceMatrix.needsUpdate = true;
    if (tiles.instanceColor) tiles.instanceColor.needsUpdate = true;
    tiles.computeBoundingSphere();
    scene.add(tiles);

    let trees: THREE.InstancedMesh | null = null;
    if (treeCount > 0) {
      trees = new THREE.InstancedMesh(treeGeometry, treeMaterial, treeCount);
      let n = 0;
      for (let i = 0; i < CHUNK_TILES; i++) {
        const stage = chunk.trees![i]!;
        if (!stage) continue;
        const col = baseCol + (i & (CHUNK_SIZE - 1));
        const row = baseRow + (i >> CHUNK_SHIFT);
        const p = offsetToWorld(col, row, HEX_RADIUS);
        const s = 0.35 + (0.65 * stage) / matureStage;
        // A little per-tile jitter so forests don't look planted on a grid.
        const jx = (((col * 73856093) ^ (row * 19349663)) & 255) / 255 - 0.5;
        const jz = (((col * 83492791) ^ (row * 2654435)) & 255) / 255 - 0.5;
        matrix.compose(
          position.set(p.x + jx * 0.5, (chunk.height?.[i] ?? 0) * HEIGHT_STEP, p.y + jz * 0.5),
          rotation,
          scale.set(s, s, s),
        );
        trees.setMatrixAt(n, matrix);
        const cold = terrainNames[chunk.terrain?.[i] ?? 0] === 'tundra';
        trees.setColorAt(n, color.setHex(cold ? 0x2f5a3c : 0x2f6b25));
        n++;
      }
      trees.instanceMatrix.needsUpdate = true;
      if (trees.instanceColor) trees.instanceColor.needsUpdate = true;
      trees.computeBoundingSphere();
      scene.add(trees);
    }

    let deposits: THREE.InstancedMesh | null = null;
    if (chunk.deposits.length > 0) {
      const count = chunk.deposits.length / 2;
      deposits = new THREE.InstancedMesh(depositGeometry, depositMaterial, count);
      for (let k = 0; k < count; k++) {
        const i = chunk.deposits[2 * k]!;
        const kind = chunk.deposits[2 * k + 1]! >>> 16;
        const p = offsetToWorld(baseCol + (i & (CHUNK_SIZE - 1)), baseRow + (i >> CHUNK_SHIFT), HEX_RADIUS);
        matrix.makeTranslation(p.x, (chunk.height?.[i] ?? 0) * HEIGHT_STEP + 0.6, p.y);
        deposits.setMatrixAt(k, matrix);
        deposits.setColorAt(k, color.setHex(DEPOSIT_COLORS[kind] ?? MISSING_COLOR));
      }
      deposits.instanceMatrix.needsUpdate = true;
      if (deposits.instanceColor) deposits.instanceColor.needsUpdate = true;
      deposits.computeBoundingSphere();
      scene.add(deposits);
    }
    chunks.set(chunk.index, { tiles, trees, deposits });
    heights.set(chunk.index, chunk.height);
  };

  /** The whole map as one textured plane, one texel per plan cell, under the chunk tiles. */
  const buildOverview = (data: WorldOverview) => {
    const pixels = new Uint8Array(data.w * data.h * 4);
    for (let y = 0; y < data.h; y++) {
      for (let x = 0; x < data.w; x++) {
        const c = y * data.w + x;
        const height = data.height[c]!;
        let hex = data.river[c] ? RIVER_COLOR : tileColor(data.terrain[c]!, height);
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

  /** Top of a tile in world units: 0 where its chunk isn't loaded, null off the map. */
  const tileTop = (col: number, row: number): number | null => {
    if (col < 0 || row < 0 || col >= widthChunks * CHUNK_SIZE || row >= heightChunks * CHUNK_SIZE)
      return null;
    const index = (row >> CHUNK_SHIFT) * widthChunks + (col >> CHUNK_SHIFT);
    const layer = heights.get(index);
    if (!layer) return 0;
    return (layer[((row & (CHUNK_SIZE - 1)) << CHUNK_SHIFT) | (col & (CHUNK_SIZE - 1))] ?? 0) * HEIGHT_STEP;
  };
  const highlights = createHighlights(scene, HEX_RADIUS, (col, row) => {
    const p = offsetToWorld(col, row, HEX_RADIUS);
    return { x: p.x, y: tileTop(col, row) ?? 0, z: p.y };
  });

  const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL2';

  const api: Renderer = {
    backend,

    update(snapshot: FrameSnapshot) {
      const world = snapshot.world;
      if (!world) return;
      widthChunks = world.widthChunks;
      heightChunks = world.heightChunks;
      if (world.terrains) {
        terrainNames = world.terrains;
        terrainColors = world.terrains.map((name) => TERRAIN_COLORS[name] ?? MISSING_COLOR);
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

    render(_alpha: number) {
      const detail = camera.zoom >= DETAIL_ZOOM;
      for (const view of chunks.values()) {
        view.tiles.visible = detail;
        if (view.trees) view.trees.visible = detail;
        if (view.deposits) view.deposits.visible = detail && overlays['deposits']!;
      }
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

    zoomRange: { min: MIN_ZOOM, max: MAX_ZOOM, detail: DETAIL_ZOOM },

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

    pickTile(x: number, y: number) {
      return pickTile(x, y, {
        camera,
        canvas,
        radius: HEX_RADIUS,
        tileTop,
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
      highlights.dispose();
      tileGeometry.dispose();
      tileMaterial.dispose();
      treeGeometry.dispose();
      treeMaterial.dispose();
      depositGeometry.dispose();
      depositMaterial.dispose();
      renderer.dispose();
    },
  };
  return api;
}
