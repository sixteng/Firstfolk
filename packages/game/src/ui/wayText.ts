import type { Way } from '@game/logistics';
import type { AlertItem } from './alertList';

/**
 * Ways that are closed or long, in words: what porters can't walk to, or walk
 * far to, now. What a building about to be placed would do to them isn't told:
 * that is the player's to see.
 */
type At = { col: number; row: number };

const buildings = (n: number): string => `${n} ${n === 1 ? 'building' : 'buildings'}`;

/** What stands on a tile, by name: "Depot 3". */
type NameAt = (col: number, row: number) => string;

/**
 * A way is a long detour from this many steps more than straight, and twice as
 * many. Every way bends round a few walls: in the played game to year 4
 * (2026-12-27) 4 of 48 were this long once its walls were down, all round one
 * tannery, and 9 of 43 while they stood.
 */
const DETOUR = 15;
export const isDetour = (way: Pick<Way, 'steps' | 'straight'>): boolean =>
  way.steps - way.straight >= DETOUR && way.steps >= 2 * way.straight;

const steps = (n: number): string => `${n} ${n === 1 ? 'step' : 'steps'}`;

/** On the panel of a building or depot porters walk a long detour to; null if they don't. */
export const detourText = (way: Way | null, nameAt: NameAt): string | null =>
  way && isDetour(way)
    ? `Long way from ${nameAt(...way.from)}: ${steps(way.steps)}, ${way.straight} straight`
    : null;

/** The snapshot's col, row pairs as tiles. */
export function cutOffTiles(pairs: readonly number[] = []): At[] {
  const out: At[] = [];
  for (let i = 0; i + 1 < pairs.length; i += 2) out.push({ col: pairs[i]!, row: pairs[i + 1]! });
  return out;
}

/** The alert while porters can't walk to some buildings. `show` goes to the next of them. */
export const cutOffAlerts = (tiles: readonly At[], show: () => void): AlertItem[] =>
  tiles.length === 0
    ? []
    : [
        {
          id: 'cut-off',
          keys: tiles.map((t) => `cut-off:${t.col},${t.row}`),
          text: `No way to ${buildings(tiles.length)}`,
          detail: 'Cut off from the rest of the town.',
          severity: 'danger',
          actionLabel: tiles.length === 1 ? 'Show the building' : 'Show the next building',
          action: show,
        },
      ];

/** On the panel, and the minimap's pin, of a building (or a depot with porters of its own) that is cut off. */
export const CUT_OFF = 'Cut off: the way from the rest of the town is blocked';
