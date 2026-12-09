import { axialToOffset } from '@game/world';
import * as THREE from 'three/webgpu';
import type { Highlight, HighlightStyle } from '../renderer';

const SQRT3 = 1.7320508075688772;

/** Colour and opacity per highlight style. */
const STYLES: Record<HighlightStyle, { color: number; opacity: number; lift: number }> = {
  area: { color: 0x7fc4ff, opacity: 0.2, lift: 0.03 },
  site: { color: 0x7a4a22, opacity: 0.85, lift: 0.05 },
  hover: { color: 0xffffff, opacity: 0.35, lift: 0.07 },
  valid: { color: 0x48d266, opacity: 0.6, lift: 0.07 },
  invalid: { color: 0xe0443a, opacity: 0.6, lift: 0.07 },
  selected: { color: 0xffd23f, opacity: 0.7, lift: 0.09 },
};
const STYLE_ORDER = Object.keys(STYLES) as HighlightStyle[];

/** The tile under a point on the ground plane, for hexes of the given outer radius. */
export function worldToOffset(x: number, z: number, radius: number): { col: number; row: number } {
  // Fractional axial, then cube rounding.
  const q = ((SQRT3 / 3) * x - z / 3) / radius;
  const r = ((2 / 3) * z) / radius;
  const s = -q - r;
  let rq = Math.round(q);
  let rr = Math.round(r);
  const rs = Math.round(s);
  const dq = Math.abs(rq - q);
  const dr = Math.abs(rr - r);
  const ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  // + 0 turns -0 into 0.
  return axialToOffset(rq + 0, rr + 0);
}

export interface PickOptions {
  camera: THREE.Camera;
  canvas: HTMLCanvasElement;
  radius: number;
  /** Top of a tile's column in world units, or null if the tile is off the map. */
  tileTop(col: number, row: number): number | null;
  /** Highest and lowest tile tops anywhere, to bound the ray walk. */
  maxTop: number;
  minTop: number;
}

const ndc = new THREE.Vector3();
const origin = new THREE.Vector3();
const direction = new THREE.Vector3();

/**
 * The tile under a canvas pixel: walks the view ray down from above the
 * highest possible tile and stops at the first hex column it enters.
 */
export function pickTile(x: number, y: number, o: PickOptions): { col: number; row: number } | null {
  const w = Math.max(1, o.canvas.clientWidth);
  const h = Math.max(1, o.canvas.clientHeight);
  ndc.set((x / w) * 2 - 1, -(y / h) * 2 + 1, -1);
  origin.copy(ndc).unproject(o.camera);
  o.camera.getWorldDirection(direction);
  if (direction.y >= 0) return null;
  // Start where the ray crosses the highest tile top, end below the lowest.
  let t = (o.maxTop - origin.y) / direction.y;
  const tEnd = (o.minTop - origin.y) / direction.y;
  // Small steps along the ground, so the walk can't skip a tile.
  const horizontal = Math.hypot(direction.x, direction.z);
  const dt = horizontal > 1e-6 ? (0.2 * o.radius) / horizontal : tEnd - t;
  for (; t <= tEnd; t += dt) {
    const px = origin.x + direction.x * t;
    const py = origin.y + direction.y * t;
    const pz = origin.z + direction.z * t;
    const tile = worldToOffset(px, pz, o.radius);
    const top = o.tileTop(tile.col, tile.row);
    if (top !== null && py <= top) return tile;
  }
  return null;
}

/** Flat translucent hexes drawn on top of tiles, one instanced mesh per style. */
export function createHighlights(
  scene: THREE.Scene,
  radius: number,
  centre: (col: number, row: number) => { x: number; y: number; z: number },
) {
  const geometry = new THREE.CylinderGeometry(radius * 0.92, radius * 0.92, 0.04, 6);
  const meshes = new Map<HighlightStyle, { mesh: THREE.InstancedMesh; material: THREE.Material }>();
  const matrix = new THREE.Matrix4();

  const meshFor = (style: HighlightStyle, count: number) => {
    const existing = meshes.get(style);
    if (existing && existing.mesh.instanceMatrix.count >= count) return existing.mesh;
    let material = existing?.material;
    if (existing) {
      scene.remove(existing.mesh);
      existing.mesh.dispose();
    }
    if (!material) {
      const s = STYLES[style];
      material = new THREE.MeshBasicNodeMaterial({
        color: s.color,
        transparent: true,
        opacity: s.opacity,
        depthWrite: false,
      });
    }
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(16, count * 2));
    mesh.frustumCulled = false;
    mesh.renderOrder = 10 + STYLE_ORDER.indexOf(style);
    scene.add(mesh);
    meshes.set(style, { mesh, material });
    return mesh;
  };

  return {
    set(list: readonly Highlight[]) {
      for (const style of STYLE_ORDER) {
        const tiles = list.filter((h) => h.style === style);
        const mesh = meshFor(style, tiles.length);
        tiles.forEach((tile, i) => {
          const p = centre(tile.col, tile.row);
          matrix.makeTranslation(p.x, p.y + STYLES[style].lift, p.z);
          mesh.setMatrixAt(i, matrix);
        });
        mesh.count = tiles.length;
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
    dispose() {
      for (const { mesh, material } of meshes.values()) {
        scene.remove(mesh);
        mesh.dispose();
        material.dispose();
      }
      geometry.dispose();
    },
  };
}
