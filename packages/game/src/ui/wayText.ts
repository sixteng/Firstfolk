import type { WayCheck } from '@game/logistics';
import type { AlertItem } from './alertList';

/**
 * Ways that are closed, in words: what a building about to be placed would shut
 * off, and what porters can't walk to now. Facts only: placing it is allowed,
 * and what to take down is the player's to find out.
 */
type At = { col: number; row: number };

const buildings = (n: number): string => `${n} ${n === 1 ? 'building' : 'buildings'}`;

/** The query for what a building on a tile would do to the ways; `radius`: a depot's area. */
export const closesWayQuery = (col: number, row: number, rotation: number, radius: number | null): string =>
  `closes-way ${col} ${row} ${rotation}${radius ? ` ${radius}` : ''}`;

/** "Closes the way to 16 buildings", for the placement tip; null if it closes none. */
export function closesText(way: WayCheck | undefined): string | null {
  if (!way) return null;
  const n = way.closes.length;
  if (n === 0) return way.self ? 'Porters can’t walk to it here' : null;
  return `Closes the way to ${buildings(n)}${way.self ? ', and to itself' : ''}`;
}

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
          detail: 'Cut off from the rest of the town. Buildings, water or a cliff stand in the way.',
          severity: 'danger',
          actionLabel: tiles.length === 1 ? 'Show the building' : 'Show the next building',
          action: show,
        },
      ];

/** On the panel, and the minimap's pin, of a building (or a depot with porters of its own) that is cut off. */
export const CUT_OFF = 'Cut off: the way from the rest of the town is blocked';
