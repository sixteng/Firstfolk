/**
 * Hex grid maths. Pointy-top hexes.
 *
 * - Axial (q, r) is used for maths: neighbours, distance.
 * - Offset (col, row), "odd-r" layout, is used for storage: rows are shifted
 *   right by half a hex on odd rows, so the map is a plain rectangle.
 *
 * All integer, so safe in the simulation.
 */

export interface Axial {
  q: number;
  r: number;
}

export interface Offset {
  col: number;
  row: number;
}

/** The six neighbours in axial coordinates, clockwise starting east. */
export const AXIAL_DIRECTIONS: readonly Axial[] = [
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 },
];

export function offsetToAxial(col: number, row: number): Axial {
  return { q: col - ((row - (row & 1)) >> 1), r: row };
}

export function axialToOffset(q: number, r: number): Offset {
  return { col: q + ((r - (r & 1)) >> 1), row: r };
}

/** Number of steps between two hexes. */
export function hexDistance(a: Axial, b: Axial): number {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  return (Math.abs(dq) + Math.abs(dq + dr) + Math.abs(dr)) / 2;
}

/** Neighbour of an offset tile in direction 0..5. May be off the map. */
export function neighbor(col: number, row: number, dir: number): Offset {
  const a = offsetToAxial(col, row);
  const d = AXIAL_DIRECTIONS[dir]!;
  return axialToOffset(a.q + d.q, a.r + d.r);
}

const SQRT3 = 1.7320508075688772;

/**
 * Centre of a tile in world units for a hex of the given outer radius.
 * x runs east, y runs south. For the renderer and UI, not the simulation.
 */
export function offsetToWorld(col: number, row: number, radius = 1): { x: number; y: number } {
  return { x: radius * SQRT3 * (col + 0.5 * (row & 1)), y: radius * 1.5 * row };
}

/**
 * Neighbour steps in offset coordinates, by row parity, in the same order as
 * AXIAL_DIRECTIONS. Faster than `neighbor` in hot loops: no allocation.
 * Each entry is [dCol, dRow].
 */
export const OFFSET_STEPS_EVEN_ROW: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, -1],
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
];
export const OFFSET_STEPS_ODD_ROW: readonly (readonly [number, number])[] = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [0, 1],
  [1, 1],
];

/** Offset steps for a tile's row. */
export function offsetSteps(row: number): readonly (readonly [number, number])[] {
  return row & 1 ? OFFSET_STEPS_ODD_ROW : OFFSET_STEPS_EVEN_ROW;
}
