import { hexDistance, offsetToAxial } from '@game/world';
import type { AlertItem } from './alertList';

/** A mine, quarry or pit at work, as the digging warnings need it. */
export interface Digger {
  id: number;
  /** Its name: "Quarry". */
  name: string;
  /** The middle of its work area. */
  col: number;
  row: number;
  /** The map resource it digs, and how far around its middle. */
  resource: string;
  reach: number;
  /** Digs left in its reach. */
  digsLeft: number;
  /** Workers it should have: none means the player paused it. */
  workersWanted: number;
  /** Ticks one worker needs per dig. */
  workTicks: number;
}

/** Digs a day at full pace. */
const pace = (d: Digger, ticksPerDay: number) => (d.workersWanted * ticksPerDay) / d.workTicks;

/**
 * Days of digging left at full pace, or null while it is paused. Buildings
 * whose middle lies in each other's reach dig the same deposit, so they
 * share what is left.
 */
export function digDaysLeft(d: Digger, all: readonly Digger[], ticksPerDay: number): number | null {
  if (d.workersWanted <= 0) return null;
  const at = offsetToAxial(d.col, d.row);
  let perDay = pace(d, ticksPerDay);
  for (const o of all)
    if (o.id !== d.id && o.resource === d.resource && hexDistance(at, offsetToAxial(o.col, o.row)) <= d.reach)
      perDay += pace(o, ticksPerDay);
  return Math.ceil(d.digsLeft / perDay);
}

/** "120 left", "Used up". */
export const digText = (digsLeft: number): string => (digsLeft === 0 ? 'Used up' : `${digsLeft} left`);

/** Diggers with at most `limit` days left, the most pressing first. Used-up ones have stopped: another warning covers them. */
export function runningOut(
  all: readonly Digger[],
  ticksPerDay: number,
  limit: number,
): { digger: Digger; days: number }[] {
  return all
    .flatMap((digger) => {
      const days = digger.digsLeft > 0 ? digDaysLeft(digger, all, ticksPerDay) : null;
      return days !== null && days <= limit ? [{ digger, days }] : [];
    })
    .sort((a, b) => a.days - b.days || a.digger.id - b.digger.id);
}

/** One warning per building about to run out, so each new one is noticed. `show` goes to a building. */
export function diggingAlerts(
  all: readonly Digger[],
  ticksPerDay: number,
  limit: number,
  show: (id: number) => void,
): AlertItem[] {
  return runningOut(all, ticksPerDay, limit).map(({ digger }) => ({
    id: `digging:${digger.id}`,
    text: `${digger.name} nearly dug out`,
    severity: 'warn',
    actionLabel: 'Show the building',
    action: () => show(digger.id),
  }));
}
