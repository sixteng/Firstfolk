import { axialToOffset, offsetToWorld } from '@game/world';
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
  /** Height of the ground at a world point, or null off the map. */
  groundAt(x: number, z: number): number | null;
  /** Highest and lowest the ground can be anywhere, to bound the ray walk. */
  maxTop: number;
  minTop: number;
}

const ndc = new THREE.Vector3();
const origin = new THREE.Vector3();
const direction = new THREE.Vector3();

/**
 * The tile under a canvas pixel: walks the view ray down from above the
 * highest possible ground and stops where it first goes below the ground.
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
    const ground = o.groundAt(px, pz);
    if (ground !== null && py <= ground) return worldToOffset(px, pz, o.radius);
  }
  return null;
}

/** Corners of a hex of radius 1, and the edge midpoints between them, around the rim. */
const RIM: [number, number][] = [];
for (let k = 0; k < 12; k++) {
  const angle = (Math.PI / 6) * k;
  // Corners (odd k) at the full radius, edge midpoints (even k) at the inner radius.
  const r = k & 1 ? 1 : SQRT3 / 2;
  RIM.push([Math.cos(angle) * r, Math.sin(angle) * r]);
}

/**
 * Translucent hexes laid over the ground, one mesh per style. Each hex follows
 * the terrain surface (sampled at its centre and around its rim), so it lies
 * on slopes instead of cutting into them.
 */
export function createHighlights(
  scene: THREE.Scene,
  radius: number,
  groundAt: (x: number, z: number) => number,
) {
  const meshes = new Map<HighlightStyle, THREE.Mesh>();
  const inset = 0.92;

  const meshFor = (style: HighlightStyle) => {
    let mesh = meshes.get(style);
    if (!mesh) {
      const s = STYLES[style];
      const material = new THREE.MeshBasicNodeMaterial({
        color: s.color,
        transparent: true,
        opacity: s.opacity,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
      mesh.frustumCulled = false;
      mesh.renderOrder = 10 + STYLE_ORDER.indexOf(style);
      scene.add(mesh);
      meshes.set(style, mesh);
    }
    return mesh;
  };

  return {
    set(list: readonly Highlight[]) {
      for (const style of STYLE_ORDER) {
        const tiles = list.filter((h) => h.style === style);
        const mesh = meshFor(style);
        const lift = STYLES[style].lift;
        const pos = new Float32Array(tiles.length * 13 * 3);
        const index = new Uint32Array(tiles.length * 12 * 3);
        tiles.forEach((tile, n) => {
          const c = offsetToWorld(tile.col, tile.row, radius);
          const v0 = n * 13;
          pos.set([c.x, groundAt(c.x, c.y) + lift, c.y], v0 * 3);
          RIM.forEach(([dx, dz], k) => {
            const x = c.x + dx * radius * inset;
            const z = c.y + dz * radius * inset;
            pos.set([x, groundAt(x, z) + lift, z], (v0 + 1 + k) * 3);
            const t = (n * 12 + k) * 3;
            // Rim angles grow towards +z, so (centre, next, this) faces up.
            index[t] = v0;
            index[t + 1] = v0 + 1 + ((k + 1) % 12);
            index[t + 2] = v0 + 1 + k;
          });
        });
        mesh.geometry.dispose();
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        g.setIndex(new THREE.BufferAttribute(index, 1));
        mesh.geometry = g;
        mesh.visible = tiles.length > 0;
      }
    },
    dispose() {
      for (const mesh of meshes.values()) {
        scene.remove(mesh);
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
    },
  };
}
