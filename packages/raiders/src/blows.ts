/** Who was hit in one round, as wounds per fighter. */
export interface Blows {
  soldiers: number[];
  raiders: number[];
}

/**
 * One round of a fight. Both sides pair off, and whoever is left over joins a
 * pair, so the bigger side lands more blows. In each pair one of the two is
 * hit: the stronger one less often. `roll(n)` gives a whole number below n.
 * The game and the odds the player is shown both use this.
 */
export function blows(
  soldiers: readonly number[],
  raiders: number,
  raiderStrength: number,
  roll: (n: number) => number,
): Blows {
  const out: Blows = { soldiers: soldiers.map(() => 0), raiders: new Array<number>(raiders).fill(0) };
  if (soldiers.length === 0 || raiders === 0) return out;
  for (let i = 0; i < Math.max(soldiers.length, raiders); i++) {
    const a = i % soldiers.length;
    const b = i % raiders;
    if (roll(soldiers[a]! + raiderStrength) < soldiers[a]!) out.raiders[b]!++;
    else out.soldiers[a]!++;
  }
  return out;
}
