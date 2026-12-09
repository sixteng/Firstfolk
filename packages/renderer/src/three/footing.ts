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
