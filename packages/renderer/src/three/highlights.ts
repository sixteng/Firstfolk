import { axialToOffset, offsetToWorld } from '@game/world';
import * as THREE from 'three/webgpu';
import type { Highlight, HighlightStyle } from '../renderer';
import { networkColour } from '../networkColours';

const SQRT3 = 1.7320508075688772;

/** Colour and opacity per highlight style. */
const STYLES: Record<HighlightStyle, { color: number; opacity: number; lift: number; rim?: number }> = {
  /** The start zone the HQ must go in, while placing it. Drawn first, under everything. */
  zone: { color: 0xffd98a, opacity: 0.16, lift: 0.025, rim: 1 },
  /** The land a guard tower would claim, while placing one. */
  claim: { color: 0xfff1c9, opacity: 0.2, lift: 0.028, rim: 1 },
  area: { color: 0x7fc4ff, opacity: 0.3, lift: 0.03, rim: 1 },
  planned: { color: 0xf4ead2, opacity: 0.12, lift: 0.035, rim: 0.4 },
  ghost: { color: 0xfff6dc, opacity: 0.32, lift: 0.04, rim: 1 },
  unserved: { color: 0x3a2a24, opacity: 0.45, lift: 0.045 },
  site: { color: 0x7a4a22, opacity: 0.85, lift: 0.05 },
  /** A known mineral find, while placing a mine. */
  find: { color: 0xffb02e, opacity: 0.55, lift: 0.06 },
  /** The way between two depots that paving would cover, or a road picked in the list. */
  route: { color: 0xffd23f, opacity: 0.45, lift: 0.065, rim: 0.9 },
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
export const RIM: [number, number][] = [];
for (let k = 0; k < 12; k++) {
  const angle = (Math.PI / 6) * k;
  // Corners (odd k) at the full radius, edge midpoints (even k) at the inner radius.
  const r = k & 1 ? 1 : SQRT3 / 2;
  RIM.push([Math.cos(angle) * r, Math.sin(angle) * r]);
}

/**
 * The sides of an area's tiles that face out of the area: tile and side
 * 0..5, side k facing the neighbour at angle k·60° (RIM index 2k).
 */
export function areaEdges(
  tiles: readonly { col: number; row: number }[],
): { col: number; row: number; side: number }[] {
  const inside = new Set(tiles.map((t) => `${t.col},${t.row}`));
  const out: { col: number; row: number; side: number }[] = [];
  for (const k of inside) {
    const [col, row] = k.split(',').map(Number) as [number, number];
    const c = offsetToWorld(col, row, 1);
    for (let side = 0; side < 6; side++) {
      const [dx, dz] = RIM[side * 2]!;
      const n = worldToOffset(c.x + dx * 2, c.y + dz * 2, 1);
      if (!inside.has(`${n.col},${n.row}`)) out.push({ col, row, side });
    }
  }
  return out;
}

/**
 * A band along sides of tiles (see `areaEdges`), between `outer` and `inner`
 * of the hexes' radius, in pieces that follow the ground.
 */
export function edgeBand(
  edges: readonly { col: number; row: number; side: number }[],
  radius: number,
  outer: number,
  inner: number,
  lift: number,
  groundAt: (x: number, z: number) => number,
): THREE.BufferGeometry {
  const PIECES = 3;
  const pos = new Float32Array(edges.length * (PIECES + 1) * 2 * 3);
  const index = new Uint32Array(edges.length * PIECES * 6);
  edges.forEach((e, n) => {
    const c = offsetToWorld(e.col, e.row, radius);
    const a = RIM[(e.side * 2 + 11) % 12]!;
    const b = RIM[e.side * 2 + 1]!;
    const v0 = n * (PIECES + 1) * 2;
    for (let p = 0; p <= PIECES; p++) {
      const f = p / PIECES;
      const dx = a[0] + (b[0] - a[0]) * f;
      const dz = a[1] + (b[1] - a[1]) * f;
      for (const [k, r] of [outer, inner].entries()) {
        const x = c.x + dx * radius * r;
        const z = c.y + dz * radius * r;
        pos.set([x, groundAt(x, z) + lift, z], (v0 + p * 2 + k) * 3);
      }
      if (p < PIECES) {
        const t = (n * PIECES + p) * 6;
        const o = v0 + p * 2;
        // Corner a to b runs counter-clockwise seen from above (+y): wind to face up.
        index.set([o, o + 2, o + 1, o + 1, o + 2, o + 3], t);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

/**
 * Translucent hexes laid over the ground, one mesh per style and network
 * colour. Each hex follows the terrain surface (sampled at its centre and
 * around its rim), so it lies on slopes instead of cutting into them. Areas
 * (depot coverage, a depot about to be placed) also get a line around their rim,
 * so the player sees where one ends even where areas overlap.
 */
export function createHighlights(
  scene: THREE.Scene,
  radius: number,
  groundAt: (x: number, z: number) => number,
) {
  const meshes = new Map<string, THREE.Mesh>();
  const inset = 0.92;

  const meshFor = (key: string, color: number, opacity: number, order: number, overAll = false) => {
    let mesh = meshes.get(key);
    if (!mesh) {
      const material = new THREE.MeshBasicNodeMaterial({
        // A marker for the player, not a thing in the world: fog never hides it.
        fog: false,
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        // Rim bands are wound either way round; drawing both faces is cheaper than caring.
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      // Rims show through trees and buildings, so an area's edge reads even in a forest.
      if (overAll) material.depthTest = false;
      mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      scene.add(mesh);
      meshes.set(key, mesh);
    }
    return mesh;
  };

  const setGeometry = (mesh: THREE.Mesh, pos: Float32Array, index: Uint32Array) => {
    mesh.geometry.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    mesh.geometry = g;
    mesh.visible = index.length > 0;
  };

  /** Hexes, one per tile. */
  function fill(mesh: THREE.Mesh, tiles: readonly Highlight[], lift: number) {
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
    setGeometry(mesh, pos, index);
  }

  /** A band just inside the outward sides of an area's tiles. */
  function outline(mesh: THREE.Mesh, tiles: readonly Highlight[], lift: number) {
    mesh.geometry.dispose();
    const edges = areaEdges(tiles);
    mesh.geometry = edgeBand(edges, radius, 0.99, 0.76, lift, groundAt);
    mesh.visible = edges.length > 0;
  }

  return {
    set(list: readonly Highlight[]) {
      const groups = new Map<string, Highlight[]>();
      for (const h of list) {
        const k = `${h.style}:${h.network ?? ''}`;
        let g = groups.get(k);
        if (!g) groups.set(k, (g = []));
        g.push(h);
      }
      const used = new Set<string>();
      for (const [k, tiles] of groups) {
        const style = tiles[0]!.style;
        const network = tiles[0]!.network;
        const s = STYLES[style];
        const color = network === undefined ? s.color : networkColour(network);
        const order = 10 + STYLE_ORDER.indexOf(style) * 2;
        fill(meshFor(`fill:${k}`, color, s.opacity, order), tiles, s.lift);
        used.add(`fill:${k}`);
        // Area styles get a rim around each area their tiles make up.
        if (s.rim !== undefined) {
          outline(meshFor(`rim:${k}`, color, s.rim, 900 + order, true), tiles, s.lift + 0.005);
          used.add(`rim:${k}`);
        }
      }
      for (const [k, mesh] of meshes) if (!used.has(k)) mesh.visible = false;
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
