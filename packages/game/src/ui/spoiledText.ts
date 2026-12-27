import type { DaySample } from '@game/history';

/** What went bad from day `from` up to, not including, day `to`, by good. */
export function spoiledBetween(days: readonly DaySample[], from: number, to: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const d of days) {
    if (d.day < from || d.day >= to) continue;
    for (const [good, n] of Object.entries(d.spoiled)) out[good] = (out[good] ?? 0) + n;
  }
  return out;
}

/** "Spoiled in summer: 30 meat, 9 fish", most first; null when nothing did. */
export function spoiledText(
  season: string,
  spoiled: Readonly<Record<string, number>>,
  goodName: (id: string) => string,
): string | null {
  const list = Object.entries(spoiled)
    .filter(([, n]) => n > 0)
    .sort(([a, m], [b, n]) => n - m || (a < b ? -1 : 1))
    .map(([good, n]) => `${n} ${goodName(good).toLowerCase()}`);
  return list.length > 0 ? `Spoiled in ${season}: ${list.join(', ')}` : null;
}
