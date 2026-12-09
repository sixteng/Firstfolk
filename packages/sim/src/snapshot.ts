/// Saving and restoring module state as JSON-safe data.
///
/// Module state is plain data (objects, arrays, Maps, Sets, typed arrays) plus
/// a few class instances. A restore writes the saved data *into* the state of
/// a freshly made simulation, so services and handlers that closed over that
/// state keep working, and functions (which are never saved) stay as they are.
///
/// - Objects reached twice are saved once and restored as the same object.
/// - An object with `saveState()` and `loadState(data)` saves itself (the map
///   layers use this to leave out chunks the generator can make again).
/// - Instances of other classes are restored in place when the fresh state has
///   one at the same spot; ones made during play (a porter's cost field) need
///   their class in the `classes` table, by a stable name.

const FIXED = new WeakSet<object>();

/**
 * Mark state a module makes at init from the seed and config and never changes
 * (the world's coarse plan). Saves leave it out; a load keeps the fresh one.
 */
export function fixedState<T extends object>(value: T): T {
  FIXED.add(value);
  return value;
}

/** Classes whose instances may be made during play, by a stable name (class names don't survive minifying). */
export type SnapshotClasses = Readonly<Record<string, abstract new (...args: never[]) => object>>;

/** An object that saves and restores itself. */
export interface SelfSaving {
  saveState(): unknown;
  loadState(data: unknown): void;
}

type Encoded = null | boolean | number | string | Encoded[] | { [key: string]: Encoded };

const TYPED = {
  Int8Array,
  Uint8Array,
  Uint8ClampedArray,
  Int16Array,
  Uint16Array,
  Int32Array,
  Uint32Array,
  Float32Array,
  Float64Array,
} as const;
type TypedName = keyof typeof TYPED;
type Typed = InstanceType<(typeof TYPED)[TypedName]>;

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    out += B64[a >> 2]! + B64[((a & 3) << 4) | (b >> 4)]!;
    out += i + 1 < bytes.length ? B64[((b & 15) << 2) | (c >> 6)]! : '=';
    out += i + 2 < bytes.length ? B64[c & 63]! : '=';
  }
  return out;
}

const B64_INDEX = new Map([...B64].map((c, i) => [c, i]));

function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/=+$/, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0;
  let value = 0;
  let o = 0;
  for (const ch of clean) {
    const v = B64_INDEX.get(ch);
    if (v === undefined) throw new Error('Bad base64 in saved state');
    value = (value << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (value >> bits) & 0xff;
    }
  }
  return out;
}

function typedName(value: ArrayBufferView): TypedName | null {
  for (const name of Object.keys(TYPED) as TypedName[]) if (value instanceof TYPED[name]) return name;
  return null;
}

function isSelfSaving(value: object): value is SelfSaving {
  const v = value as Partial<SelfSaving>;
  return typeof v.saveState === 'function' && typeof v.loadState === 'function';
}

const isPlain = (value: object) => {
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
};

/** Turn state into JSON-safe data. Throws for things it cannot save (functions are skipped). */
export function encodeState(root: unknown, classes: SnapshotClasses = {}): Encoded {
  const ids = new Map<object, number>();
  const names = new Map<unknown, string>();
  for (const name of Object.keys(classes).sort()) names.set(classes[name], name);

  const encode = (value: unknown, path: string): Encoded => {
    switch (typeof value) {
      case 'undefined':
        return { $u: 1 };
      case 'boolean':
      case 'string':
        return value;
      case 'number':
        if (Number.isNaN(value)) return { $n: 'NaN' };
        if (value === Infinity) return { $n: 'Inf' };
        if (value === -Infinity) return { $n: '-Inf' };
        if (Object.is(value, -0)) return { $n: '-0' };
        return value;
      case 'bigint':
      case 'symbol':
        throw new Error(`Cannot save a ${typeof value} at ${path}`);
      case 'function':
        throw new Error(`Cannot save a function at ${path}`);
    }
    if (value === null) return null;
    const obj = value as object;
    const seen = ids.get(obj);
    if (seen !== undefined) return { $r: seen };
    const id = ids.size;
    ids.set(obj, id);

    if (FIXED.has(obj)) return { $i: id, $k: 1 };
    if (ArrayBuffer.isView(obj)) {
      const name = typedName(obj);
      if (!name) throw new Error(`Cannot save a DataView at ${path}`);
      const bytes = new Uint8Array(obj.buffer, obj.byteOffset, obj.byteLength);
      return { $i: id, $t: name, b: toBase64(bytes) };
    }
    if (isSelfSaving(obj)) return { $i: id, $h: encode(obj.saveState(), `${path}.saveState()`) };
    if (Array.isArray(obj)) {
      return { $i: id, $a: obj.map((v, i) => (typeof v === 'function' ? null : encode(v, `${path}[${i}]`))) };
    }
    if (obj instanceof Map) {
      const entries: Encoded[] = [];
      for (const [k, v] of obj)
        entries.push([encode(k, `${path} key`), encode(v, `${path}.get(${String(k)})`)]);
      return { $i: id, $m: entries };
    }
    if (obj instanceof Set) {
      return { $i: id, $s: [...obj].map((v) => encode(v, `${path} item`)) };
    }
    const fields: { [key: string]: Encoded } = {};
    for (const key of Object.keys(obj)) {
      const v = (obj as Record<string, unknown>)[key];
      if (typeof v === 'function') continue;
      fields[key] = encode(v, `${path}.${key}`);
    }
    const out: { [key: string]: Encoded } = { $i: id, $o: fields };
    if (!isPlain(obj)) {
      const name = names.get(obj.constructor);
      // Unnamed classes can only be restored onto an instance the fresh state already has.
      out['$c'] = name ?? null;
    }
    return out;
  };
  return encode(root, 'state');
}

/**
 * Restore encoded data, writing it into `target` where it can. Returns the
 * value to use (the target itself when restored in place).
 */
export function decodeState(data: Encoded, target: unknown, classes: SnapshotClasses = {}): unknown {
  const byId = new Map<number, unknown>();

  const decode = (d: Encoded, into: unknown, path: string): unknown => {
    if (d === null || typeof d !== 'object' || Array.isArray(d)) return d;
    if ('$u' in d) return undefined;
    if ('$n' in d) {
      const n = d['$n'];
      return n === 'NaN' ? NaN : n === 'Inf' ? Infinity : n === '-Inf' ? -Infinity : -0;
    }
    if ('$r' in d) {
      const ref = d['$r'] as number;
      if (!byId.has(ref)) throw new Error(`Saved state refers to an unknown object at ${path}`);
      return byId.get(ref);
    }
    const id = d['$i'] as number;
    const existing = typeof into === 'object' && into !== null ? into : null;

    if ('$k' in d) {
      if (!existing) throw new Error(`Fixed state missing in the fresh game at ${path}`);
      byId.set(id, existing);
      return existing;
    }
    if ('$t' in d) {
      const ctor = TYPED[d['$t'] as TypedName];
      if (!ctor) throw new Error(`Unknown array type ${String(d['$t'])} at ${path}`);
      const bytes = fromBase64(d['b'] as string);
      const fresh = new ctor(
        bytes.buffer as ArrayBuffer,
        0,
        bytes.byteLength / ctor.BYTES_PER_ELEMENT,
      ) as Typed;
      const reuse = existing instanceof ctor && (existing as Typed).length === fresh.length;
      if (reuse) (existing as Typed).set(fresh as never);
      // A copy, so the array owns its buffer (the decoded bytes may be a larger one).
      const result = reuse ? (existing as Typed) : (fresh.slice() as Typed);
      byId.set(id, result);
      return result;
    }
    if ('$h' in d) {
      if (!existing || !isSelfSaving(existing))
        throw new Error(`Nothing to restore saved state into at ${path}`);
      byId.set(id, existing);
      existing.loadState(decode(d['$h'] as Encoded, undefined, `${path}.loadState()`));
      return existing;
    }
    if ('$a' in d) {
      const items = d['$a'] as Encoded[];
      const arr: unknown[] = Array.isArray(existing) ? (existing as unknown[]) : [];
      byId.set(id, arr);
      const old = arr.slice();
      arr.length = items.length;
      for (let i = 0; i < items.length; i++) {
        // A function the fresh state has at this index stays (functions are never saved).
        arr[i] = typeof old[i] === 'function' ? old[i] : decode(items[i]!, old[i], `${path}[${i}]`);
      }
      return arr;
    }
    if ('$m' in d) {
      const map = existing instanceof Map ? (existing as Map<unknown, unknown>) : new Map<unknown, unknown>();
      byId.set(id, map);
      const old = new Map(map);
      map.clear();
      for (const pair of d['$m'] as Encoded[][]) {
        const key = decode(pair[0]!, undefined, `${path} key`);
        map.set(key, decode(pair[1]!, old.get(key), `${path}.get(${String(key)})`));
      }
      return map;
    }
    if ('$s' in d) {
      const set = existing instanceof Set ? (existing as Set<unknown>) : new Set<unknown>();
      byId.set(id, set);
      set.clear();
      for (const item of d['$s'] as Encoded[]) set.add(decode(item, undefined, `${path} item`));
      return set;
    }
    if ('$o' in d) {
      const className = d['$c'] as string | null | undefined;
      let obj: Record<string, unknown>;
      if (className === undefined) {
        obj =
          existing && isPlain(existing) && !Array.isArray(existing)
            ? (existing as Record<string, unknown>)
            : {};
      } else if (
        existing &&
        !isPlain(existing) &&
        (className === null || classes[className] === existing.constructor)
      ) {
        obj = existing as Record<string, unknown>;
      } else if (className !== null && classes[className]) {
        obj = Object.create(classes[className].prototype as object) as Record<string, unknown>;
      } else {
        throw new Error(`Cannot rebuild a class instance at ${path}: add its class to the snapshot classes`);
      }
      byId.set(id, obj);
      const fields = d['$o'] as Record<string, Encoded>;
      const plain = className === undefined;
      const old: Record<string, unknown> = { ...obj };
      // Plain objects take the saved key order (iteration order can matter); functions stay.
      if (plain) for (const key of Object.keys(obj)) if (typeof obj[key] !== 'function') delete obj[key];
      for (const key of Object.keys(fields)) obj[key] = decode(fields[key]!, old[key], `${path}.${key}`);
      return obj;
    }
    throw new Error(`Unreadable saved state at ${path}`);
  };
  return decode(data, target, 'state');
}

export type { Encoded as EncodedState };
