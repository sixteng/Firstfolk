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

/** Turns a building can stand in: six steps of 60° on the hex grid. */
export const ROTATIONS = 6;

/**
 * A place command's optional rotation, 0..5 steps of 60° from the default
 * look (front to the camera). Left out: World picks the door as it always has.
 */
export function rotationArg(args: readonly string[], index: number): { rotation?: number } {
  if (args[index] === undefined) return {};
  const rotation = intArg(args, index, 'rotation');
  if (rotation < 0 || rotation >= ROTATIONS) throw new Error(`<rotation> must be 0..${ROTATIONS - 1}`);
  return { rotation };
}

/**
 * A place command's rotation from its data: undefined when left out (World
 * picks), null when it is there but no valid rotation (the command does nothing).
 */
export function rotationOf(d: Record<string, unknown>): number | undefined | null {
  const r = d['rotation'];
  if (r === undefined) return undefined;
  return isInt(r) && r >= 0 && r < ROTATIONS ? r : null;
}

/** A place command's words: `<col> <row> [rotation]`. */
export function placeArgs(args: readonly string[]): { col: number; row: number; rotation?: number } {
  maxArgs(args, 3);
  return { col: intArg(args, 0, 'col'), row: intArg(args, 1, 'row'), ...rotationArg(args, 2) };
}
