import { CHUNK_SIZE, CHUNK_TILES, offsetToWorld, type WorldChunkData } from '@game/world';
import * as THREE from 'three/webgpu';
import type { FrameSnapshot, Renderer } from '../renderer';

/** Placeholder colours by terrain index until terrain art comes from the base mod. */
const TERRAIN_COLORS = [0x86b35a, 0x3f7a3a];
const MISSING_COLOR = 0xff00ff;

const HEX_RADIUS = 1;
const HEIGHT_STEP = 0.25;
/** World units visible top to bottom at zoom 1. */
const VIEW_HEIGHT = 60;
/** Fixed camera angle: offset from the point the camera looks at. No rotation for now. */
const CAMERA_OFFSET = new THREE.Vector3(0, 80, 60);
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 8;

/**
 * three.js renderer, used as a low-level toolkit: one instanced mesh per chunk
 * (and later per model), filled from snapshot arrays. No Object3D per game entity.
 * Uses WebGPU where available and falls back to WebGL2 automatically.
 */
export async function createThreeRenderer(canvas: HTMLCanvasElement): Promise<Renderer> {
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: true });
  await renderer.init();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xa9cfe6);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x4a5a3a, 1.4));
  const sun = new THREE.DirectionalLight(0xfff4e0, 2.2);
  sun.position.set(-40, 80, 30);
  scene.add(sun);

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 2000);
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

  // One hex column; its top face sits at y = 0.
  const tileGeometry = new THREE.CylinderGeometry(HEX_RADIUS * 0.97, HEX_RADIUS * 0.97, 1, 6);
  tileGeometry.translate(0, -0.5, 0);
  const tileMaterial = new THREE.MeshStandardNodeMaterial({ flatShading: true, roughness: 0.95 });
  const chunkMeshes = new Map<number, THREE.InstancedMesh>();
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  let widthChunks = 0;
  let centred = false;

  const applyChunk = (chunk: WorldChunkData) => {
    let mesh = chunkMeshes.get(chunk.index);
    if (!mesh) {
      mesh = new THREE.InstancedMesh(tileGeometry, tileMaterial, CHUNK_TILES);
      chunkMeshes.set(chunk.index, mesh);
      scene.add(mesh);
    }
    const baseCol = (chunk.index % widthChunks) * CHUNK_SIZE;
    const baseRow = Math.floor(chunk.index / widthChunks) * CHUNK_SIZE;
    for (let i = 0; i < CHUNK_TILES; i++) {
      const p = offsetToWorld(baseCol + (i % CHUNK_SIZE), baseRow + Math.floor(i / CHUNK_SIZE), HEX_RADIUS);
      const height = (chunk.height?.[i] ?? 0) * HEIGHT_STEP;
      matrix.makeTranslation(p.x, height, p.y);
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, color.setHex(TERRAIN_COLORS[chunk.terrain?.[i] ?? 0] ?? MISSING_COLOR));
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  };

  const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL2';

  return {
    backend,

    update(snapshot: FrameSnapshot) {
      const world = snapshot.world;
      if (!world) return;
      widthChunks = world.widthChunks;
      for (const chunk of world.chunks) applyChunk(chunk);
      if (!centred) {
        const far = offsetToWorld(
          world.widthChunks * CHUNK_SIZE,
          world.heightChunks * CHUNK_SIZE,
          HEX_RADIUS,
        );
        target.set(far.x / 2, 0, far.y / 2);
        placeCamera();
        centred = true;
      }
    },

    render(_alpha: number) {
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
      camera.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, camera.zoom * factor));
      camera.updateProjectionMatrix();
    },

    dispose() {
      for (const mesh of chunkMeshes.values()) mesh.dispose();
      tileGeometry.dispose();
      tileMaterial.dispose();
      renderer.dispose();
    },
  };
}
