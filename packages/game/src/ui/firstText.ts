import type { DepotSnapshot, FirstSnapshot } from '@game/logistics';
import type { AlertItem } from './alertList';
import { depotName } from './kinds';

/**
 * The First switch in words: what a marked building gets, and where the porters
 * lent for it come from and go to. Facts only; what to mark is the player's call.
 */
type Depot = Pick<DepotSnapshot, 'id' | 'hq' | 'type' | 'parent' | 'granted' | 'wanted'>;
export interface FirstNote {
  text: string;
  warn?: boolean;
}

const nameOf = (depots: readonly Depot[], id: number): string => {
  const d = depots.find((x) => x.id === id);
  return d ? depotName(d) : 'a depot';
};
/** A depot and its lodges. */
const groupOf = (depots: readonly Depot[], id: number) =>
  depots.filter((d) => (d.parent ?? d.id) === id || d.id === id);
/** The marked buildings a porter lent to this depot (or its lodge) is for: "Watchtower and House". */
function lentFor(
  first: FirstSnapshot,
  depots: readonly Depot[],
  to: number,
  nameAt: (col: number, row: number) => string,
): string {
  const area = depots.find((d) => d.id === to)?.parent ?? to;
  const names = first.sites.filter((s) => s.depot === area).map((s) => nameAt(s.col, s.row));
  return names.join(' and ') || 'a building';
}

export const isFirst = (first: FirstSnapshot | undefined, at: { col: number; row: number }): boolean =>
  first?.sites.some((s) => s.col === at.col && s.row === at.row) ?? false;

/** Under the switch of a marked building: where its porter comes from, or why nobody can bring anything. */
export function firstNote(
  first: FirstSnapshot,
  at: { col: number; row: number },
  depots: readonly Depot[],
): FirstNote | null {
  const site = first.sites.find((s) => s.col === at.col && s.row === at.row);
  if (!site) return null;
  if (site.depot < 0) return { text: 'No depot in reach, so nobody brings its goods', warn: true };
  const group = groupOf(depots, site.depot);
  if (group.every((d) => d.wanted === 0))
    return {
      text: `${nameOf(depots, site.depot)} is set to 0 porters, so nobody brings its goods`,
      warn: true,
    };
  const lent = first.lent.find((l) => group.some((d) => d.id === l.to));
  if (!lent) return null;
  if (lent.from < 0)
    return {
      text: `${nameOf(depots, site.depot)} has no porters, so nobody brings its goods`,
      warn: true,
    };
  return { text: `${nameOf(depots, lent.from)} lends ${nameOf(depots, lent.to)} a porter for it` };
}

/** On a depot's panel: porters it lent, or was lent, for marked buildings. */
export function lentNotes(
  first: FirstSnapshot | undefined,
  depot: Depot,
  depots: readonly Depot[],
  nameAt: (col: number, row: number) => string,
): FirstNote[] {
  return (first?.lent ?? []).flatMap((l) => {
    if (l.from < 0) return [];
    const what = `${lentFor(first!, depots, l.to, nameAt)}, marked First`;
    if (l.from === depot.id)
      return [
        {
          text: `Porters ${depot.granted} of ${depot.wanted}: one sent to ${nameOf(depots, l.to)} for ${what}`,
        },
      ];
    if (l.to === depot.id) return [{ text: `Its porter is lent by ${nameOf(depots, l.from)} for ${what}` }];
    return [];
  });
}

/** Has this depot fewer porters than it wants only because it lent some? */
export const onlyLent = (first: FirstSnapshot | undefined, d: Depot): boolean =>
  d.granted < d.wanted && d.granted + (first?.lent.filter((l) => l.from === d.id).length ?? 0) >= d.wanted;

/** Depots left empty when First ended there while their buildings still wait. */
export const firstAlerts = (
  first: FirstSnapshot | undefined,
  depots: readonly Depot[],
  show: (depot: number) => void,
): AlertItem[] =>
  (first?.left ?? []).map((id) => ({
    // The same line as `unmannedAlerts`: one depot is told of once.
    id: `no-porters-${id}`,
    text: `${nameOf(depots, id)} has no porters`,
    detail: 'Its buildings still wait for goods.',
    severity: 'warn',
    actionLabel: 'Show the depot',
    action: () => show(id),
  }));
