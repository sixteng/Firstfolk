import type { TerritorySnapshot } from '@game/territory';
import type { AlertItem } from './alertList';

/** How long a building on lost land has left, in words. */
export const ruinText = (daysLeft: number): string =>
  daysLeft <= 1 ? 'falls to ruin within a day' : `falls to ruin in ${daysLeft} days`;

/** Warnings about the borders: buildings on lost land, and watch posts nobody guards. `show` goes to a tile. */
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
      text: `${lost.length} ${lost.length === 1 ? 'building' : 'buildings'} outside your borders`,
      detail: `Stopped. ${lost.length === 1 ? 'It' : 'The first'} ${ruinText(first.daysLeft)}, unless a watch post wins the land back.`,
      severity: 'danger',
      actionLabel: 'Show the building',
      action: () => show(first),
    });
  // Every post waits a moment for its first guard; one that was told to have none is the player's choice.
  const empty = (territory?.posts ?? []).filter((p) => p.built && !p.holding && p.wanted > 0);
  if (empty.length > 0)
    out.push({
      id: 'post-unguarded',
      text: empty.length === 1 ? 'A watch post has no guard' : `${empty.length} watch posts have no guard`,
      detail: empty.some((p) => p.network < 0)
        ? 'It claims no land. Guards come from the depot network that reaches the post.'
        : 'It claims no land. No settler is free: take workers off another building, or build homes.',
      severity: 'warn',
      actionLabel: 'Show the watch post',
      action: () => show(empty[0]!),
    });
  return out;
}
