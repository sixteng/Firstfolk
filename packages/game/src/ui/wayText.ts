import type { Way, WayCheck } from '@game/logistics';
import type { AlertItem } from './alertList';

/**
 * Ways that are closed or long, in words: what a building about to be placed
 * would shut off or make porters walk round, and what they can't walk to or walk
 * far to now. Facts only: placing it is allowed, and what to take down is the
 * player's to find out.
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

/** Steps a building adds to another's way before the placement tip tells: less is an ordinary bend. */
const CLEARLY_LONGER = 10;
export const clearlyLonger = (way: WayCheck | undefined): WayCheck['longer'] =>
  (way?.longer ?? []).filter((w) => w.after - w.before >= CLEARLY_LONGER);

const steps = (n: number): string => `${n} ${n === 1 ? 'step' : 'steps'}`;

/** The way to the building about to be placed: "9 steps from Headquarters, 5 straight"; null if there is none. */
export const ownWayText = (way: WayCheck | undefined, nameAt: NameAt): string | null =>
  way?.way
    ? `Porters walk ${steps(way.way.steps)} from ${nameAt(...way.way.from)}, ${way.way.straight} straight`
    : null;

/**
 * "Way from Headquarters to Depot 1: 17 to 46 steps, and 3 more ways", for the placement
 * tip; null if none. A depot is named before a building: all it serves lies behind it.
 */
export function longerText(way: WayCheck | undefined, nameAt: NameAt): string | null {
  const [most, ...rest] = clearlyLonger(way);
  if (!most) return null;
  const more = rest.length === 0 ? '' : `, and ${rest.length} more ${rest.length === 1 ? 'way' : 'ways'}`;
  return `Way from ${nameAt(...most.from)} to ${nameAt(most.col, most.row)}: ${most.before} to ${steps(most.after)}${more}`;
}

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
          detail: 'Cut off from the rest of the town. Buildings, water or a cliff stand in the way.',
          severity: 'danger',
          actionLabel: tiles.length === 1 ? 'Show the building' : 'Show the next building',
          action: show,
        },
      ];

/** On the panel, and the minimap's pin, of a building (or a depot with porters of its own) that is cut off. */
export const CUT_OFF = 'Cut off: the way from the rest of the town is blocked';
