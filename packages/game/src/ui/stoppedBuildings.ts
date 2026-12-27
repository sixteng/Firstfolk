import { Status } from '@game/production';
import type { AlertItem } from './alertList';

/** Statuses that mean a building has stopped and the player may need to act. Idle at Max or out of season is fine. */
export const STOPPED_STATUSES: ReadonlySet<number> = new Set<number>([
  Status.NoWorkers,
  Status.NoTools,
  Status.NoNetwork,
  Status.NoResource,
  Status.WaitingForInputs,
  Status.WaitingForFood,
  Status.DoorstepFull,
]);

/**
 * Of those, the ones that rarely pass by themselves: each is news when it
 * comes up. Waiting for goods, or for porters to clear the doorstep, comes and
 * goes all the time: the alert list shows it, the message log doesn't tell it.
 */
export const NEEDS_PLAYER: ReadonlySet<number> = new Set<number>([
  Status.NoWorkers,
  Status.NoTools,
  Status.NoNetwork,
  Status.NoResource,
  Status.WaitingForFood,
]);

/** A building as the tracker needs it. */
export interface BuildingStatus {
  id: number;
  status: number;
}

/** The player set its workers to 0: closed on purpose, not stopped. */
export const isClosed = (b: { workersWanted: number }): boolean => b.workersWanted === 0;

/**
 * Remembers since which tick each building has had its status, so an alert
 * can wait until a building has been stopped for a while (a mill waits for
 * wheat for a moment all the time). Kept by the UI: it starts over on load.
 */
export class StoppedTracker {
  private since = new Map<number, { status: number; tick: number }>();

  update(buildings: readonly BuildingStatus[], tick: number): void {
    const next = new Map<number, { status: number; tick: number }>();
    for (const b of buildings) {
      const was = this.since.get(b.id);
      next.set(b.id, was && was.status === b.status ? was : { status: b.status, tick });
    }
    this.since = next;
  }

  /** Buildings stopped for at least `ticks`, longest first (then by id). */
  stopped(tick: number, ticks: number): (BuildingStatus & { since: number })[] {
    const out: (BuildingStatus & { since: number })[] = [];
    for (const [id, s] of this.since)
      if (STOPPED_STATUSES.has(s.status) && tick - s.tick >= ticks)
        out.push({ id, status: s.status, since: s.tick });
    return out.sort((a, b) => a.since - b.since || a.id - b.id);
  }
}

/**
 * "5 buildings stopped", with the reasons counted. Danger once half the
 * open buildings (or more) have stopped.
 */
export function stoppedAlert(
  stopped: readonly BuildingStatus[],
  open: number,
  statusText: (status: number) => string,
): AlertItem | null {
  if (stopped.length === 0) return null;
  const counts = new Map<number, number>();
  for (const b of stopped) counts.set(b.status, (counts.get(b.status) ?? 0) + 1);
  const reasons = [...counts]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .map(([status, n]) => `${n} ${statusText(status).toLowerCase()}`);
  const n = stopped.length;
  const danger = n * 2 >= open;
  return {
    id: 'stopped',
    // A new reason is news, another building stopped for a known one is not.
    keys: [
      ...[...counts.keys()].filter((s) => NEEDS_PLAYER.has(s)).map((s) => `stopped:${s}`),
      ...(danger ? ['stopped'] : []),
    ],
    text: `${n} ${n === 1 ? 'building' : 'buildings'} stopped`,
    detail: `${reasons.join(' · ')}. Click to show them one by one.`,
    severity: danger ? 'danger' : 'warn',
  };
}
