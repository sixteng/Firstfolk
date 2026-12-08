export type DeepPartial<T> = T extends readonly unknown[]
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

/** One configuration layer (base game, a mod, difficulty, map settings), keyed by module id. */
export type ConfigLayer = Readonly<Record<string, unknown>>;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && !ArrayBuffer.isView(v);
}

function clone<T>(v: T): T {
  return structuredClone(v);
}

function mergeInto(target: Record<string, unknown>, layer: Record<string, unknown>, path: string): void {
  for (const key of Object.keys(layer).sort()) {
    const here = path ? `${path}.${key}` : key;
    if (!Object.hasOwn(target, key)) {
      throw new Error(`Unknown config key "${here}"`);
    }
    const base = target[key];
    const value = layer[key];
    if (value === undefined) continue;
    if (isPlainObject(base)) {
      if (!isPlainObject(value)) throw new Error(`Config "${here}" must be an object`);
      mergeInto(base, value, here);
    } else if (Array.isArray(base)) {
      if (!Array.isArray(value)) throw new Error(`Config "${here}" must be an array`);
      target[key] = clone(value);
    } else {
      if (typeof value !== typeof base) {
        throw new Error(`Config "${here}" must be a ${typeof base}, got ${typeof value}`);
      }
      target[key] = value;
    }
  }
}

/**
 * Merge config layers over typed defaults, in order: later layers win.
 * Objects merge key by key, arrays and values are replaced. Unknown keys and
 * type mismatches throw, so a typo in a mod fails loudly instead of being ignored.
 */
export function mergeConfig<T extends object>(defaults: T, ...layers: readonly unknown[]): T {
  const result = clone(defaults) as Record<string, unknown>;
  for (const layer of layers) {
    if (layer === undefined) continue;
    if (!isPlainObject(layer)) throw new Error('Config layer must be an object');
    mergeInto(result, layer, '');
  }
  return result as T;
}
