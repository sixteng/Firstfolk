/**
 * Lanterns settlers carry at night, the plain-data half: who carries one,
 * where it hangs, how strongly lanterns show at a zoom and an hour, and which
 * lantern pools get drawn when there are too many. No three.js here, so it
 * can be tested on its own. The drawing is in lanternEffects.ts.
 */
import { LIFE_ZOOM } from './life';

export const LANTERN = {
  /** Lanterns are lit from this `night` (0 day .. 1 deepest night) and fully from `nightFull`. */
  night: 0.08,
  nightFull: 0.4,
  /** The lantern itself shows from this zoom in, fully from `meshFull`: further out it is under a pixel. */
  mesh: 0.6,
  meshFull: 1.0,
  /** Most lanterns drawn, and most light pools under them; the nearest the view centre win. */
  maxMeshes: 6000,
  maxPools: 1500,
  /** Light pool radius on the ground, in world units. */
  poolRadius: 0.55,
} as const;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * How strongly lanterns show, 0..1: `mesh` for the lanterns, `pools` for the
 * light under them. Nothing by day, at the logistics map or the map view.
 */
export function lanternLod(zoom: number, night: number): { mesh: number; pools: number } {
  const lit = smooth(LANTERN.night, LANTERN.nightFull, night);
  return {
    mesh: lit * smooth(LANTERN.mesh, LANTERN.meshFull, zoom),
    pools: lit * smooth(LIFE_ZOOM.fade, LIFE_ZOOM.full, zoom),
  };
}

/** A clip that covers ground. */
export const isWalk = (clip: string): boolean => clip.startsWith('walk') || clip === 'march';

/**
 * Does this settler carry a lantern at night? Porters always (they stand at
 * flags between legs, outdoors), everyone else while walking. Settlers at
 * work or at home are inside or at their bench, and aren't drawn walking.
 */
export function carriesLantern(role: 'porter' | 'worker', clip: string): boolean {
  return role === 'porter' || isWalk(clip);
}

/**
 * Which hand holds the lantern, as the art's `lantern` asks: walking with a
 * load (both hands on it) the left hand under the load, off the `carry`
 * socket; otherwise the right hand at the `tool` socket, unless a tool is
 * already in it, then the left hand, mirrored from the right.
 */
export function lanternHand(clip: string, carrying: boolean, tool: boolean): 'carry' | 'tool' | 'left' {
  if (carrying && clip === 'walk-carry') return 'carry';
  return tool ? 'left' : 'tool';
}

/** Kit metres are half a world unit. */
const KIT_TO_WORLD = 0.5;
/** Where the left hand holds the lantern under a load: from the `carry` socket, in kit metres, +x the settler's left. */
const UNDER_LOAD_KIT: [number, number, number] = [0.15, -0.05, -0.02];

/** The under-load offset from the `carry` socket in settler units (settlers are drawn `settlerScale` times larger). */
export function underLoad(settlerScale: number): [number, number, number] {
  const k = KIT_TO_WORLD / settlerScale;
  return [UNDER_LOAD_KIT[0] * k, UNDER_LOAD_KIT[1] * k, UNDER_LOAD_KIT[2] * k];
}

/**
 * The free hand, from the baked `tool` hand (the right one, -x): mirrored to
 * the left (+x). Walking, the left hand swings opposite the right, so the
 * caller reads the tool socket half a loop on; carrying, both hands hold the
 * good and the lantern hangs from the left one under it.
 */
export function freeHand(toolX: number, toolY: number, toolZ: number): [number, number, number] {
  return [-toolX, toolY, toolZ];
}

/** Where the free hand is when there is no bake to ask (placeholder settlers), in settler units. */
export const PLACEHOLDER_HAND: [number, number, number] = [0.1, 0.18, 0.02];

/**
 * A point in a settler's own units (x right of its left, y up, z forward)
 * to world space: turned by `yaw`, grown by `scale`, moved to (px, py, pz).
 */
export function settlerToWorld(
  lx: number,
  ly: number,
  lz: number,
  px: number,
  py: number,
  pz: number,
  yaw: number,
  scale: number,
  out: { x: number; y: number; z: number },
): void {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  out.x = px + (lx * c + lz * s) * scale;
  out.y = py + ly * scale;
  out.z = pz + (lz * c - lx * s) * scale;
}

/**
 * At most `cap` of `count` items, nearest to (cx, cz), written to `out` as
 * indices in ascending order; returns how many. Everything when it fits.
 * Linear time, no sorting of all items: the distances go into buckets, the
 * nearest whole buckets are taken and only the bucket on the edge is sorted.
 * Lanterns move every frame, so this runs every frame.
 */
export function nearestWithin(
  count: number,
  cap: number,
  xs: ArrayLike<number>,
  zs: ArrayLike<number>,
  cx: number,
  cz: number,
  out: Int32Array,
  scratch: Float32Array,
): number {
  if (count <= cap) {
    for (let i = 0; i < count; i++) out[i] = i;
    return count;
  }
  let max = 0;
  for (let i = 0; i < count; i++) {
    const dx = xs[i]! - cx;
    const dz = zs[i]! - cz;
    const d = dx * dx + dz * dz;
    scratch[i] = d;
    if (d > max) max = d;
  }
  const bins = BINS.fill(0);
  const per = max > 0 ? (BUCKETS - 1) / max : 0;
  for (let i = 0; i < count; i++) bins[Math.floor(scratch[i]! * per)]!++;
  // The first bucket that doesn't fit whole, and how many of it still do.
  let edge = 0;
  let taken = 0;
  while (edge < BUCKETS && taken + bins[edge]! <= cap) taken += bins[edge++]!;
  const room = cap - taken;
  let n = 0;
  const onEdge: number[] = [];
  for (let i = 0; i < count; i++) {
    const b = Math.floor(scratch[i]! * per);
    if (b < edge) out[n++] = i;
    else if (b === edge && room > 0) onEdge.push(i);
  }
  if (room > 0) {
    onEdge.sort((a, b) => scratch[a]! - scratch[b]! || a - b);
    for (let k = 0; k < room && k < onEdge.length; k++) out[n++] = onEdge[k]!;
    out.subarray(0, n).sort();
  }
  return n;
}

const BUCKETS = 256;
const BINS = new Int32Array(BUCKETS);
