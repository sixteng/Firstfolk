/** Helpers for modules parsing dev-console words and checking command data. Each parser throws an Error the console shows. */

/** An integer argument. With `fallback`, the argument is optional. */
export function intArg(args: readonly string[], index: number, name: string, fallback?: number): number {
  const word = args[index];
  if (word === undefined) {
    if (fallback !== undefined) return fallback;
    throw new Error(`Missing <${name}>`);
  }
  const value = Number(word);
  if (!/^-?\d+$/.test(word) || !Number.isSafeInteger(value))
    throw new Error(`<${name}> must be an integer, got "${word}"`);
  return value;
}

/** A word argument. With `fallback`, the argument is optional. */
export function wordArg(args: readonly string[], index: number, name: string, fallback?: string): string {
  const word = args[index];
  if (word !== undefined) return word;
  if (fallback !== undefined) return fallback;
  throw new Error(`Missing <${name}>`);
}

/** Throw if there are more words than the command takes. */
export function maxArgs(args: readonly string[], count: number): void {
  if (args.length > count) throw new Error(`Too many arguments: "${args.slice(count).join(' ')}"`);
}

/** Command data checks: an integer, and a non-null object. */
export const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
