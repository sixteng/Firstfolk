import { CHUNK_SHIFT, CHUNK_SIZE, CHUNK_TILES, offsetSteps, offsetToWorld } from '@game/world';
import * as THREE from 'three/webgpu';

const S = 0.8660254037844386;
const SQRT3 = 1.7320508075688772;

/**
 * Unit directions (x, z) from a hex centre towards its six neighbours, in the
 * world's direction order (east, then clockwise on the map: north-east first).
 */
export const DIRS: readonly (readonly [number, number])[] = [
  [1, 0],
  [0.5, -S],
  [-0.5, -S],
  [-1, 0],
  [-0.5, S],
  [0.5, S],
];

/** Corner k of a hex of radius 1: the point shared with neighbours k and k + 1. */
export const CORNERS: readonly (readonly [number, number])[] = DIRS.map((d, k) => {
  const e = DIRS[(k + 1) % 6]!;
  const x = d[0] + e[0];
  const z = d[1] + e[1];
  const l = Math.sqrt(x * x + z * z);
  return [x / l, z / l] as const;
});

/**
 * Height of the smooth terrain surface at a point inside a hex, from the
 * point's offset to the hex centre (radius 1) and the heights of the hex and
 * its six neighbours. Each hex is a fan of six triangles from its centre;
 * corner k sits at the mean of the three hexes that meet there, so the
 * surface is continuous across tiles and the centre stays at the tile's own
 * height (buildings and settlers stand where the tile says).
 */
export function surfaceHeight(lx: number, lz: number, h0: number, hn: readonly number[]): number {
  // The fan triangle facing the nearest edge: between corners k-1 and k.
  let k = 0;
  let best = -Infinity;
  for (let d = 0; d < 6; d++) {
    const dot = lx * DIRS[d]![0] + lz * DIRS[d]![1];
    if (dot > best) {
      best = dot;
      k = d;
    }
  }
  const a = CORNERS[(k + 5) % 6]!;
  const b = CORNERS[k]!;
  // p = s * a + t * b
  const det = a[0] * b[1] - a[1] * b[0];
  const s = (lx * b[1] - lz * b[0]) / det;
  const t = (a[0] * lz - a[1] * lx) / det;
  const ha = (h0 + hn[(k + 5) % 6]! + hn[k]!) / 3;
  const hb = (h0 + hn[k]! + hn[(k + 1) % 6]!) / 3;
  return h0 * (1 - s - t) + ha * s + hb * t;
}

/** What the terrain mesh builder reads about tiles, including tiles in neighbouring chunks. */
export interface TerrainSource {
  /** Map size in tiles. */
  cols: number;
  rows: number;
  /** Height of a tile's centre in world units, or null if its chunk isn't loaded. */
  height(col: number, row: number): number | null;
  /** Linear RGB of a tile, written into `out`; false if its chunk isn't loaded. */
  colour(col: number, row: number, out: THREE.Color): boolean;
}

/** Padding around a chunk: two rings, so normals at the border corners see their neighbours' neighbours. */
const PAD = 2;
const P = CHUNK_SIZE + PAD * 2;
const VERTS = 7;

export interface TerrainMesh {
  geometry: THREE.BufferGeometry;
  /** Some border tile came from a neighbouring chunk that wasn't loaded: rebuild once it is. */
  missing: boolean;
}

/**
 * One chunk of smooth terrain: every hex is a fan of six triangles around
 * its centre, with corners shared by the three hexes that meet there. Corner
 * heights, colours and normals are the mean of those hexes, so slopes and
 * biomes blend into each other. Normals come from the height field, for soft
 * shading. Per vertex: `tint` (the blended colour), `ground` (the tile's packed
 * path bands, see terrainMaterial) and `local` (offset from the tile centre).
 */
export function buildTerrain(
  base: { col: number; row: number },
  src: TerrainSource,
  ground: (i: number) => number,
): TerrainMesh {
  const h = new Float32Array(P * P);
  const cr = new Float32Array(P * P);
  const cg = new Float32Array(P * P);
  const cb = new Float32Array(P * P);
  const col3 = new THREE.Color();
  let missing = false;

  for (let pr = 0; pr < P; pr++) {
    for (let pc = 0; pc < P; pc++) {
      const p = pr * P + pc;
      // Off the map: borrow the nearest edge tile.
      let col = Math.min(src.cols - 1, Math.max(0, base.col + pc - PAD));
      let row = Math.min(src.rows - 1, Math.max(0, base.row + pr - PAD));
      let height = src.height(col, row);
      const known = height !== null && src.colour(col, row, col3);
      if (!known) {
        // A chunk that isn't loaded: borrow the nearest tile of our own chunk for now.
        missing = true;
        col = Math.min(base.col + CHUNK_SIZE - 1, Math.max(base.col, col));
        row = Math.min(base.row + CHUNK_SIZE - 1, Math.max(base.row, row));
        height = src.height(col, row) ?? 0;
        src.colour(col, row, col3);
      }
      h[p] = height ?? 0;
      cr[p] = col3.r;
      cg[p] = col3.g;
      cb[p] = col3.b;
    }
  }

  // Normal at every centre but the outermost ring: the least-squares slope through the six neighbours.
  const nx = new Float32Array(P * P);
  const ny = new Float32Array(P * P).fill(1);
  const nz = new Float32Array(P * P);
  const neighbourIndex = (p: number, row: number, dir: number): number => {
    const step = offsetSteps(row)[dir]!;
    return p + step[1] * P + step[0];
  };
  for (let pr = 1; pr < P - 1; pr++) {
    for (let pc = 1; pc < P - 1; pc++) {
      const p = pr * P + pc;
      let gx = 0;
      let gz = 0;
      for (let d = 0; d < 6; d++) {
        const dh = h[neighbourIndex(p, pr, d)]! - h[p]!;
        gx += dh * DIRS[d]![0];
        gz += dh * DIRS[d]![1];
      }
      gx /= 3 * SQRT3;
      gz /= 3 * SQRT3;
      const l = Math.sqrt(gx * gx + 1 + gz * gz);
      nx[p] = -gx / l;
      ny[p] = 1 / l;
      nz[p] = -gz / l;
    }
  }

  const position = new Float32Array(CHUNK_TILES * VERTS * 3);
  const normal = new Float32Array(CHUNK_TILES * VERTS * 3);
  const tint = new Float32Array(CHUNK_TILES * VERTS * 3);
  const local = new Float32Array(CHUNK_TILES * VERTS * 2);
  const groundAttr = new Float32Array(CHUNK_TILES * VERTS);
  const index = new Uint16Array(CHUNK_TILES * 18);
  const n = [0, 0, 0, 0, 0, 0];

  for (let i = 0; i < CHUNK_TILES; i++) {
    const lc = i & (CHUNK_SIZE - 1);
    const lr = i >> CHUNK_SHIFT;
    const pr = lr + PAD;
    const p = pr * P + lc + PAD;
    const centre = offsetToWorld(base.col + lc, base.row + lr, 1);
    for (let d = 0; d < 6; d++) n[d] = neighbourIndex(p, pr, d);
    const g = ground(i);
    const v0 = i * VERTS;
    const put = (v: number, x: number, z: number, y: number, r: number, gg: number, b: number) => {
      position[v * 3] = centre.x + x;
      position[v * 3 + 1] = y;
      position[v * 3 + 2] = centre.y + z;
      tint[v * 3] = r;
      tint[v * 3 + 1] = gg;
      tint[v * 3 + 2] = b;
      local[v * 2] = x;
      local[v * 2 + 1] = z;
      groundAttr[v] = g;
    };
    put(v0, 0, 0, h[p]!, cr[p]!, cg[p]!, cb[p]!);
    normal[v0 * 3] = nx[p]!;
    normal[v0 * 3 + 1] = ny[p]!;
    normal[v0 * 3 + 2] = nz[p]!;
    for (let k = 0; k < 6; k++) {
      const a = n[k]!;
      const b = n[(k + 1) % 6]!;
      const v = v0 + 1 + k;
      put(
        v,
        CORNERS[k]![0],
        CORNERS[k]![1],
        (h[p]! + h[a]! + h[b]!) / 3,
        (cr[p]! + cr[a]! + cr[b]!) / 3,
        (cg[p]! + cg[a]! + cg[b]!) / 3,
        (cb[p]! + cb[a]! + cb[b]!) / 3,
      );
      let x = nx[p]! + nx[a]! + nx[b]!;
      let y = ny[p]! + ny[a]! + ny[b]!;
      let z = nz[p]! + nz[a]! + nz[b]!;
      const l = Math.sqrt(x * x + y * y + z * z) || 1;
      x /= l;
      y /= l;
      z /= l;
      normal[v * 3] = x;
      normal[v * 3 + 1] = y;
      normal[v * 3 + 2] = z;
      // Fan triangle: centre, corner k-1, corner k (faces up).
      const t = i * 18 + k * 3;
      index[t] = v0;
      index[t + 1] = v0 + 1 + ((k + 5) % 6);
      index[t + 2] = v;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
  geometry.setAttribute('local', new THREE.BufferAttribute(local, 2));
  geometry.setAttribute('ground', new THREE.BufferAttribute(groundAttr, 1));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.computeBoundingSphere();
  return { geometry, missing };
}

/** A water tile's surface for the water mesh: its height in world units. */
export interface WaterTile {
  y: number;
}

/**
 * The water surface of one chunk: a flat hex at the water level over every
 * water tile and every land tile next to one, so the surface runs on under the
 * shore and the terrain itself draws the waterline where it rises out of the
 * water. Corners take the mean level of the water tiles that meet there, so
 * rivers slope instead of stepping. Per vertex: `floor`, the height of the
 * terrain below (the same corner means the terrain mesh uses), so the water
 * knows how deep it is: clear in the shallows, foam where it meets the land.
 */
export function buildWater(
  base: { col: number; row: number },
  water: (col: number, row: number) => WaterTile | null | undefined,
  ground: (col: number, row: number) => number | null,
): THREE.BufferGeometry | null {
  const position: number[] = [];
  const floor: number[] = [];
  const groundNear = [0, 0, 0, 0, 0, 0];
  const index: number[] = [];
  const near: (WaterTile | null | undefined)[] = [null, null, null, null, null, null];
  for (let i = 0; i < CHUNK_TILES; i++) {
    const col = base.col + (i & (CHUNK_SIZE - 1));
    const row = base.row + (i >> CHUNK_SHIFT);
    const own = water(col, row);
    const steps = offsetSteps(row);
    let any = own ?? null;
    for (let d = 0; d < 6; d++) {
      near[d] = water(col + steps[d]![0], row + steps[d]![1]);
      if (!any && near[d]) any = near[d]!;
    }
    if (!any) continue;
    const g0 = ground(col, row) ?? 0;
    for (let d = 0; d < 6; d++) groundNear[d] = ground(col + steps[d]![0], row + steps[d]![1]) ?? g0;
    // A land tile by the water: its hex sits at the highest neighbouring water level, under the land.
    let level = own?.y ?? -Infinity;
    if (!own) for (const n of near) if (n) level = Math.max(level, n.y);
    const c = offsetToWorld(col, row, 1);
    const v0 = position.length / 3;
    position.push(c.x, level, c.y);
    floor.push(g0);
    for (let k = 0; k < 6; k++) {
      const tiles = [own, near[k], near[(k + 1) % 6]];
      let sum = 0;
      let n = 0;
      for (const t of tiles) {
        // Land and unknown tiles don't set the level.
        if (!t) continue;
        sum += t.y;
        n++;
      }
      position.push(c.x + CORNERS[k]![0], n > 0 ? sum / n : level, c.y + CORNERS[k]![1]);
      floor.push((g0 + groundNear[k]! + groundNear[(k + 1) % 6]!) / 3);
      index.push(v0, v0 + 1 + ((k + 5) % 6), v0 + 1 + k);
    }
  }
  if (index.length === 0) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(position), 3));
  g.setAttribute(
    'normal',
    new THREE.BufferAttribute(
      new Float32Array(position.length).fill(0).map((_, k) => (k % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  g.setAttribute('floor', new THREE.BufferAttribute(Float32Array.from(floor), 1));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}
