import type { TerritorySnapshot } from '@game/territory';
import type { AlertItem } from './alertList';

/** What happens to a building on lost land. */
export const OUTSIDE = 'Outside your borders: falling to ruin';

/** Warnings about the borders: buildings on lost land, and guard towers nobody guards. `show` goes to a tile. */
export function borderAlerts(
  territory: TerritorySnapshot | undefined,
  show: (at: { col: number; row: number }) => void,
): AlertItem[] {
  const out: AlertItem[] = [];
  const lost = territory?.lost ?? [];
  const first = [...lost].sort((a, b) => a.daysLeft - b.daysLeft)[0];
  if (first)
    out.push({
      id: 'lost-land',
      text: `${lost.length} ${lost.length === 1 ? 'building' : 'buildings'} outside your borders: falling to ruin`,
      severity: 'danger',
      actionLabel: 'Show the building',
      action: () => show(first),
    });
  // Every tower waits a moment for its first guard; one that was told to have none is the player's choice.
  const empty = (territory?.towers ?? []).filter((p) => p.built && !p.holding && p.wanted > 0);
  if (empty.length > 0)
    out.push({
      id: 'tower-unguarded',
      text: empty.length === 1 ? 'A guard tower has no guard' : `${empty.length} guard towers have no guard`,
      detail: `${empty.length === 1 ? 'It claims' : 'They claim'} no land.`,
      severity: 'warn',
      actionLabel: 'Show the guard tower',
      action: () => show(empty[0]!),
    });
  return out;
}
