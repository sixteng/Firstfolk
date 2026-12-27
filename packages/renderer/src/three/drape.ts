import * as THREE from 'three/webgpu';

/**
 * Laying flat ground cover (wheat fields) over uneven terrain. The terrain is
 * smooth between tile centres, so a flat model at one height sinks into the
 * rising side of a slope or a hilltop. A draped model instead follows the
 * ground under every vertex: its triangles are first cut small enough to bend
 * with the terrain, then each vertex keeps its height above the ground there.
 */

/** Longest edge across the ground (x, z) a draped triangle may have. */
export const DRAPE_EDGE = 0.25;
/** Draped models ride this much above the ground, against z-fighting and crease error. */
export const DRAPE_LIFT = 0.012;

/**
 * Split a non-indexed geometry's triangles until no edge is longer than
 * `max` across the ground, interpolating every attribute along the cut edges.
 * Vertical edges (wheat curtains) stay whole.
 */
export function subdivideGround(g: THREE.BufferGeometry, max = DRAPE_EDGE): THREE.BufferGeometry {
  if (g.index) g = g.toNonIndexed();
  const names = Object.keys(g.attributes);
  const sources = names.map((n) => g.getAttribute(n) as THREE.BufferAttribute);
  const sizes = sources.map((a) => a.itemSize);
  const pos = names.indexOf('position');
  let posAt = 0;
  for (let k = 0; k < pos; k++) posAt += sizes[k]!;
  // One flat record per vertex: every attribute's components in turn.
  const vertex = (i: number): number[] => {
    const v: number[] = [];
    for (const a of sources) for (let c = 0; c < a.itemSize; c++) v.push(a.array[i * a.itemSize + c]!);
    return v;
  };
  const mid = (a: number[], b: number[]): number[] => a.map((x, k) => (x + b[k]!) / 2);
  const reach = (a: number[], b: number[]): number =>
    Math.hypot(a[posAt]! - b[posAt]!, a[posAt + 2]! - b[posAt + 2]!);
  const out: number[][] = [];
  const split = (a: number[], b: number[], c: number[], depth: number): void => {
    const ab = reach(a, b);
    const bc = reach(b, c);
    const ca = reach(c, a);
    const longest = Math.max(ab, bc, ca);
    if (longest <= max || depth > 12) {
      out.push(a, b, c);
      return;
    }
    // Halve the longest edge: keeps winding, and slivers don't multiply.
    if (longest === ab) {
      const m = mid(a, b);
      split(a, m, c, depth + 1);
      split(m, b, c, depth + 1);
    } else if (longest === bc) {
      const m = mid(b, c);
      split(a, b, m, depth + 1);
      split(a, m, c, depth + 1);
    } else {
      const m = mid(c, a);
      split(a, b, m, depth + 1);
      split(m, b, c, depth + 1);
    }
  };
  const count = sources[0]!.count;
  for (let i = 0; i + 2 < count; i += 3) split(vertex(i), vertex(i + 1), vertex(i + 2), 0);
  const result = new THREE.BufferGeometry();
  let offset = 0;
  names.forEach((name, k) => {
    const size = sizes[k]!;
    const array = new Float32Array(out.length * size);
    for (let v = 0; v < out.length; v++)
      for (let c = 0; c < size; c++) array[v * size + c] = out[v]![offset + c]!;
    offset += size;
    result.setAttribute(name, new THREE.BufferAttribute(array, size));
  });
  const normal = result.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (normal) {
    const n = normal.array as Float32Array;
    for (let i = 0; i < n.length; i += 3) {
      const l = Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!) || 1;
      n[i]! /= l;
      n[i + 1]! /= l;
      n[i + 2]! /= l;
    }
  }
  return result;
}

/** One copy of a model to drape: where its origin stands on the ground, and its turn about y. */
export interface DrapeItem {
  geometry: THREE.BufferGeometry;
  x: number;
  z: number;
  yaw: number;
}

/**
 * Many models draped over the ground as one geometry, in coordinates relative
 * to `origin` (place it there with a plain translation). Each vertex is turned
 * by its item's yaw (as a y rotation by that angle), moved to the item's spot,
 * and lifted to the ground there plus its own height. Normals lean with the
 * slope, so the cover is lit like the ground under it. The added attribute
 * `stand` is each vertex's own height over the ground, for the wind to bend.
 */
export function drape(
  items: readonly DrapeItem[],
  ground: (x: number, z: number) => number,
  origin: { x: number; y: number; z: number },
): THREE.BufferGeometry {
  const first = items[0]?.geometry;
  const result = new THREE.BufferGeometry();
  if (!first) return result;
  const names = Object.keys(first.attributes);
  let total = 0;
  for (const it of items) total += it.geometry.getAttribute('position').count;
  const arrays = new Map<string, Float32Array>();
  for (const name of names) arrays.set(name, new Float32Array(total * first.getAttribute(name).itemSize));
  const pos = arrays.get('position')!;
  const nor = arrays.get('normal');
  const stand = new Float32Array(total);
  const eps = 0.05;
  let at = 0;
  for (const it of items) {
    const g = it.geometry;
    const n = g.getAttribute('position').count;
    for (const name of names) {
      const src = g.getAttribute(name);
      if (!src) continue;
      arrays.get(name)!.set((src.array as Float32Array).subarray(0, n * src.itemSize), at * src.itemSize);
    }
    const c = Math.cos(it.yaw);
    const s = Math.sin(it.yaw);
    for (let v = at; v < at + n; v++) {
      const lx = pos[v * 3]!;
      const ly = pos[v * 3 + 1]!;
      const lz = pos[v * 3 + 2]!;
      // Same turn as Matrix4.makeRotationY(yaw).
      const wx = it.x + lx * c + lz * s;
      const wz = it.z - lx * s + lz * c;
      const h = ground(wx, wz);
      stand[v] = ly;
      pos[v * 3] = wx - origin.x;
      pos[v * 3 + 1] = h + ly + DRAPE_LIFT - origin.y;
      pos[v * 3 + 2] = wz - origin.z;
      if (nor) {
        const nx0 = nor[v * 3]!;
        const ny = nor[v * 3 + 1]!;
        const nz0 = nor[v * 3 + 2]!;
        const nx = nx0 * c + nz0 * s;
        const nz = -nx0 * s + nz0 * c;
        // Normals of y' = y + h(x, z): (nx - hx·ny, ny, nz - hz·ny). One-sided slopes: the
        // ground is flat within each terrain triangle, so two more samples do.
        const hx = (ground(wx + eps, wz) - h) / eps;
        const hz = (ground(wx, wz + eps) - h) / eps;
        const ox = nx - hx * ny;
        const oz = nz - hz * ny;
        const l = Math.hypot(ox, ny, oz) || 1;
        nor[v * 3] = ox / l;
        nor[v * 3 + 1] = ny / l;
        nor[v * 3 + 2] = oz / l;
      }
    }
    at += n;
  }
  for (const name of names)
    result.setAttribute(
      name,
      new THREE.BufferAttribute(arrays.get(name)!, first.getAttribute(name).itemSize),
    );
  result.setAttribute('stand', new THREE.BufferAttribute(stand, 1));
  result.computeBoundingSphere();
  return result;
}
