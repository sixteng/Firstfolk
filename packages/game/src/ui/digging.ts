import type { AlertItem } from './alertList';

/** A mine, quarry or pit, as the digging warnings need it. */
export interface Digger {
  id: number;
  /** Its name: "Quarry". */
  name: string;
  /** Digs left in its reach. */
  digsLeft: number;
  /** Workers it should have: none means the player closed it. */
  workersWanted: number;
}

/** "120 left", "Used up". */
export const digText = (digsLeft: number): string => (digsLeft === 0 ? 'Used up' : `${digsLeft} left`);

/** Nothing left to dig, and not closed by the player. */
export const isDugOut = (d: { digsLeft?: number; workersWanted: number }): boolean =>
  d.digsLeft === 0 && d.workersWanted > 0;

/** One warning per building that is dug out, so each new one is noticed. `show` goes to a building. */
export function diggingAlerts(all: readonly Digger[], show: (id: number) => void): AlertItem[] {
  return all.filter(isDugOut).map((d) => ({
    id: `digging:${d.id}`,
    text: `${d.name} dug out`,
    severity: 'warn',
    actionLabel: 'Show the building',
    action: () => show(d.id),
  }));
}
