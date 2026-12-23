/**
 * How long goods that go bad have been in store: per store and per doorstep
 * pile, batches of units by the day they first lay somewhere. A unit keeps its
 * day while porters carry it from place to place, so moving food about never
 * makes it fresh again. The oldest units always leave first.
 */
export interface Freshness {
  day: number;
  /** Whole days each good keeps, by good; 0 or missing = for ever. */
  keeps: number[];
  /** Per depot and good: [day, units] pairs, oldest first. */
  stores: Batches;
  /** Per site and good, as `stores`. */
  piles: Batches;
  /** Per porter: the day of the unit it carries or has set aside for it. */
  carried: number[];
  /** Per drop-in under way (see `drops`): the day of its unit. */
  drops: number[];
}

/** Per place and good: [day, units] pairs, oldest first. */
export type Batches = number[][][];

export const newFreshness = (day: number): Freshness => ({
  day,
  keeps: [],
  stores: [],
  piles: [],
  carried: [],
  drops: [],
});

function rowOf(batches: Batches, at: number, g: number): number[] {
  while (batches.length <= at) batches.push([]);
  const goods = batches[at]!;
  while (goods.length <= g) goods.push([]);
  return goods[g]!;
}

/** `n` units that have been in store since `day` join a place. */
export function putBatch(batches: Batches, at: number, g: number, n: number, day: number): void {
  if (n <= 0) return;
  const row = rowOf(batches, at, g);
  let i = row.length;
  while (i > 0 && row[i - 2]! > day) i -= 2;
  if (i > 0 && row[i - 2] === day) row[i - 1]! += n;
  else row.splice(i, 0, day, n);
}

/** The `n` oldest units leave a place. Returns the day of the oldest, or `today` if none was known. */
export function pullBatch(batches: Batches, at: number, g: number, n: number, today: number): number {
  const row = batches[at]?.[g];
  if (!row || row.length === 0) return today;
  const oldest = row[0]!;
  let left = n;
  while (left > 0 && row.length > 0) {
    const k = Math.min(left, row[1]!);
    row[1]! -= k;
    left -= k;
    if (row[1] === 0) row.splice(0, 2);
  }
  return oldest;
}

/**
 * Drop what came in before `firstGood` and return how many units that was.
 * `units` is what the place really holds: units without a batch (there before
 * goods could go bad) start counting on `today`.
 */
export function expire(
  batches: Batches,
  at: number,
  g: number,
  units: number,
  firstGood: number,
  today: number,
): number {
  if (units <= 0 && !batches[at]?.[g]?.length) return 0;
  const row = rowOf(batches, at, g);
  let known = 0;
  for (let i = 1; i < row.length; i += 2) known += row[i]!;
  if (known < units) putBatch(batches, at, g, units - known, today);
  else if (known > units) pullBatch(batches, at, g, known - units, today);
  let gone = 0;
  while (row.length > 0 && row[0]! < firstGood) {
    gone += row[1]!;
    row.splice(0, 2);
  }
  return gone;
}
