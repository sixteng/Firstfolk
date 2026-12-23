/** How a building stands on uneven ground. */
export interface Footing {
  /** Floor height: the highest ground under the footprint, so no part of it sinks. */
  base: number;
  /** Lowest ground under the footprint: the foundation reaches down to here. */
  low: number;
}

/** How much of a model's bounding box is footprint: roofs and porches overhang the walls. */
export const FOOTPRINT_SHARE = 0.8;

/** Ground samples per side of the footprint: a 5 × 5 grid, corners and edges included. */
const SAMPLES = 5;

/**
 * Where a building with this footprint stands: the ground sampled on a grid
 * over it, corners and edges included. `hx` and `hz` are the footprint's half
 * size along the building's own x and z, and `yaw` turns it about y the way
 * the model is turned.
 */
export function footing(
  ground: (x: number, z: number) => number,
  x: number,
  z: number,
  yaw: number,
  hx: number,
  hz: number,
): Footing {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  let base = -Infinity;
  let low = Infinity;
  for (let i = 0; i < SAMPLES; i++) {
    for (let k = 0; k < SAMPLES; k++) {
      const lx = ((2 * i) / (SAMPLES - 1) - 1) * hx;
      const lz = ((2 * k) / (SAMPLES - 1) - 1) * hz;
      const h = ground(x + lx * c + lz * s, z + lz * c - lx * s);
      if (h > base) base = h;
      if (h < low) low = h;
    }
  }
  return { base, low };
}

/** How steeply the ground around (x, z) rises along the world's x and z, measured `reach` to either side. */
export function groundLean(
  ground: (x: number, z: number) => number,
  x: number,
  z: number,
  reach: number,
): { gx: number; gz: number } {
  return {
    gx: (ground(x + reach, z) - ground(x - reach, z)) / (2 * reach),
    gz: (ground(x, z + reach) - ground(x, z - reach)) / (2 * reach),
  };
}

/** Height of one dry-stone course of a terrace (the foundation-* props), world units. */
export const COURSE_HEIGHT = 0.15;
/** Each lower course is this much wider than the one above (in x and z)... */
export const BATTER = 0.04;
/** ...up to this much in all, so a tall mountain terrace doesn't spread onto the neighbours' tiles. */
export const MAX_BATTER = 0.4;
/** Depth of one step (the foundation-steps prop) out from the terrace, world units. */
export const TREAD = 0.13;
/** Most steps down from a door: on ground steeper than the stair, the last one stands on a pier. */
const MAX_STEPS = 12;

/** Courses a terrace needs to fill a drop of `depth` and reach `sink` into the ground. */
export function courseCount(depth: number, sink: number): number {
  return Math.max(1, Math.ceil((depth + sink) / COURSE_HEIGHT - 1e-9));
}

/** How much wider than the footprint course `k` is (0 = the cap under the floor). */
export function courseScale(k: number): number {
  return 1 + Math.min(k * BATTER, MAX_BATTER);
}

/** One block of the stair: in the building's own frame (front = +z), `y` its bottom. */
export interface StepBlock {
  /** Which step out from the terrace, 0 = the first one under the door. */
  step: number;
  lx: number;
  lz: number;
  y: number;
}

/**
 * The stair down from a door on a terrace: one column of step blocks per step,
 * each one course lower and one tread further out than the last, filled down
 * into the ground. Stops when a step would sit less than a third of a course
 * above the ground there (so a door facing uphill gets none). `doorX` is the
 * door socket's x and `hz` the footprint's half depth, both in the building's
 * own frame; `x`, `z` and `yaw` place and turn it as in `footing`.
 */
export function terraceSteps(
  ground: (x: number, z: number) => number,
  x: number,
  z: number,
  yaw: number,
  doorX: number,
  hz: number,
  base: number,
  sink: number,
): StepBlock[] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const edge = hz * courseScale(1);
  const out: StepBlock[] = [];
  for (let k = 0; k < MAX_STEPS; k++) {
    const lz = edge + k * TREAD;
    const mid = lz + TREAD / 2;
    const g = ground(x + doorX * c + mid * s, z + mid * c - doorX * s);
    const top = base - (k + 1) * COURSE_HEIGHT;
    if (top <= g + COURSE_HEIGHT / 3) break;
    for (let y = top - COURSE_HEIGHT; y + COURSE_HEIGHT > g - sink; y -= COURSE_HEIGHT)
      out.push({ step: k, lx: doorX, lz, y });
  }
  return out;
}
