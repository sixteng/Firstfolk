import type { AlertItem } from './alertList';

/** Days an alert has to stay away before it is over, and its return is news again. */
export const QUIET_DAYS = 4;

/**
 * Knows which alerts the player has been told of. An alert is told when it
 * starts, once more if it turns from a heads-up into danger, and then not
 * again until it has clearly ended: gone for QUIET_DAYS, and not listed as
 * `unsettled` (just across its warning line). The alert list still shows what
 * is wrong right now. Alerts marked `everyTime` are told whenever they come up. Kept by the UI: it starts over on load.
 */
export class AlertNews {
  /** Per severity and key: the tick it was last there. */
  private readonly told = new Map<string, number>();
  /** The tick of the last update. */
  private before = -1;

  /** Takes the alerts of this moment and answers those that are news. */
  update(
    items: readonly AlertItem[],
    unsettled: readonly string[],
    tick: number,
    ticksPerDay: number,
  ): AlertItem[] {
    for (const [k, at] of this.told) if (tick - at >= QUIET_DAYS * ticksPerDay) this.told.delete(k);
    for (const key of unsettled) if (this.told.has(`warn ${key}`)) this.told.set(`warn ${key}`, tick);
    const before = this.before;
    this.before = tick;
    return items.filter((a) => {
      let news = false;
      for (const key of a.keys ?? [a.id])
        for (const severity of a.severity === 'danger' ? ['warn', 'danger'] : ['warn']) {
          const k = `${severity} ${key}`;
          const last = this.told.get(k);
          news ||= last === undefined || (a.everyTime === true && last < before);
          this.told.set(k, tick);
        }
      return news;
    });
  }
}
