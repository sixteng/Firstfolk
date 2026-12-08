const TWO_32 = 0x100000000;

/** splitmix32 step, used only to spread a seed over the generator state. */
function splitmix32(x: number): number {
  x = (x + 0x9e3779b9) | 0;
  let z = x;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
  return (z ^ (z >>> 16)) >>> 0;
}

/**
 * Seeded random generator (sfc32). Integer-only, so identical on every engine.
 * Its whole state is one Uint32Array, so it saves and hashes like any other module state.
 * Each module gets its own instance from the simulation; never use Math.random in sim code.
 */
export class Rng {
  readonly state: Uint32Array;

  constructor(seed: number) {
    this.state = new Uint32Array(4);
    let s = seed | 0;
    for (let i = 0; i < 4; i++) {
      s = splitmix32(s + i);
      this.state[i] = s;
    }
    for (let i = 0; i < 12; i++) this.nextU32();
  }

  /** Uniform integer in [0, 2^32). */
  nextU32(): number {
    const s = this.state;
    let a = s[0]!;
    let b = s[1]!;
    let c = s[2]!;
    let d = s[3]!;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    s[0] = a;
    s[1] = b;
    s[2] = c;
    s[3] = d;
    return t >>> 0;
  }

  /** Uniform integer in [0, max). Unbiased. */
  nextInt(max: number): number {
    if (!Number.isInteger(max) || max <= 0 || max > TWO_32) {
      throw new RangeError(`nextInt: max must be an integer in 1..2^32, got ${max}`);
    }
    const limit = TWO_32 - (TWO_32 % max);
    let x = this.nextU32();
    while (x >= limit) x = this.nextU32();
    return x % max;
  }

  /** Uniform integer in [min, max], both inclusive. */
  nextRange(min: number, max: number): number {
    return min + this.nextInt(max - min + 1);
  }

  /** True with probability numerator / denominator. */
  chance(numerator: number, denominator: number): boolean {
    return this.nextInt(denominator) < numerator;
  }
}
