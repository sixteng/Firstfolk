const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

const f64 = new Float64Array(1);
const f64Bytes = new Uint8Array(f64.buffer);

/**
 * Incremental FNV-1a (32-bit) hash over simulation state.
 * Used every N ticks to catch determinism bugs in tests and desyncs in multiplayer.
 * Typed arrays are hashed by their bytes (all supported platforms are little-endian).
 */
export class Hasher {
  private h = FNV_OFFSET;

  private byte(b: number): void {
    this.h = Math.imul(this.h ^ b, FNV_PRIME);
  }

  u32(v: number): this {
    this.byte(v & 0xff);
    this.byte((v >>> 8) & 0xff);
    this.byte((v >>> 16) & 0xff);
    this.byte((v >>> 24) & 0xff);
    return this;
  }

  i32(v: number): this {
    return this.u32(v >>> 0);
  }

  f64(v: number): this {
    f64[0] = v;
    for (let i = 0; i < 8; i++) this.byte(f64Bytes[i]!);
    return this;
  }

  bool(v: boolean): this {
    this.byte(v ? 1 : 0);
    return this;
  }

  string(s: string): this {
    this.u32(s.length);
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      this.byte(c & 0xff);
      this.byte(c >>> 8);
    }
    return this;
  }

  bytes(view: ArrayBufferView): this {
    const b = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    this.u32(b.length);
    for (let i = 0; i < b.length; i++) this.byte(b[i]!);
    return this;
  }

  digest(): number {
    return this.h >>> 0;
  }
}

/** Hash a string to a 32-bit integer, e.g. to derive a per-module seed. */
export function hashString(s: string, seed = 0): number {
  return new Hasher().u32(seed).string(s).digest();
}
