/**
 * Integer hash noise for world generation. Only integer maths and exact float
 * division, so every engine gives bit-identical maps from the same seed.
 *
 * Values are 0..65535 ("u16 range") unless stated otherwise.
 */

export const NOISE_MAX = 65535;

/** 32-bit hash of a seed and two integer coordinates. */
export function hash2(seed: number, x: number, y: number): number {
  let h = seed ^ Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 16), 0x9e3779b1);
  return (h ^ (h >>> 15)) >>> 0;
}

/** A 32-bit sub-seed for one purpose ("salt"), so fields don't share noise. */
export function subSeed(seed: number, salt: number): number {
  return hash2(seed, salt, 0x5eed);
}

/** Smoothstep on a 0..256 fraction, result 0..256. */
function smooth(f: number): number {
  return (f * f * (768 - 2 * f)) >> 16;
}

/**
 * Value noise with lattice spacing 2^shift tiles, smoothly interpolated.
 * Works for negative coordinates too.
 */
export function valueNoise(seed: number, x: number, y: number, shift: number): number {
  const mask = (1 << shift) - 1;
  const xi = x >> shift;
  const yi = y >> shift;
  let fx = x & mask;
  let fy = y & mask;
  // Fraction to 0..256.
  if (shift >= 8) {
    fx >>= shift - 8;
    fy >>= shift - 8;
  } else {
    fx <<= 8 - shift;
    fy <<= 8 - shift;
  }
  const sx = smooth(fx);
  const sy = smooth(fy);
  const v00 = hash2(seed, xi, yi) & 0xffff;
  const v10 = hash2(seed, xi + 1, yi) & 0xffff;
  const v01 = hash2(seed, xi, yi + 1) & 0xffff;
  const v11 = hash2(seed, xi + 1, yi + 1) & 0xffff;
  const a = v00 + (((v10 - v00) * sx) >> 8);
  const b = v01 + (((v11 - v01) * sx) >> 8);
  return a + (((b - a) * sy) >> 8);
}

/**
 * Fractal noise: `octaves` layers of value noise from spacing 2^shift down,
 * each half the weight of the one before. Result 0..65535, clustered near the middle.
 */
export function fbm(seed: number, x: number, y: number, shift: number, octaves: number): number {
  let sum = 0;
  let total = 0;
  let weight = 1 << (octaves - 1);
  for (let o = 0; o < octaves && shift - o >= 0; o++) {
    sum += valueNoise(seed + o * 0x9e37, x, y, shift - o) * weight;
    total += weight;
    weight >>= 1;
  }
  return Math.floor(sum / total);
}

/** Ridged noise: high along the lines where fbm crosses its middle. 0..65535. */
export function ridged(seed: number, x: number, y: number, shift: number, octaves: number): number {
  const n = fbm(seed, x, y, shift, octaves);
  return NOISE_MAX - Math.abs(2 * n - NOISE_MAX);
}

/** Integer log2, rounded down. For spacing choices. */
export function log2Floor(n: number): number {
  let s = 0;
  while (1 << (s + 1) <= n) s++;
  return s;
}

/** Clamp an integer to a range. */
export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
