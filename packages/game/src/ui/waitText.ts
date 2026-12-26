/**
 * Why goods don't move, in words: trade between networks, a workshop at its
 * Make up to, and what a founding party waits for. Facts only; what to change
 * is the player's to find out.
 */
import type { SiteWait } from '@game/logistics';
import type { TradeWait } from '@game/trade';

/** "Blocked: Keep 40, stock 31". Units already promised to others are named, or the sum looks wrong. */
export const keepText = (keep: number, stock: number, promised = 0, where = ''): string =>
  `Blocked${where}: Keep ${keep}, stock ${stock}${promised > 0 ? ` (${promised} promised)` : ''}`;

/** Why a network's workshops make no more of a good, or null while they may. */
export const madeText = (makeUpTo: number, stock: number): string | null =>
  stock >= makeUpTo ? `Make up to ${makeUpTo}, stock ${stock}` : null;

/** Why trade doesn't bring a good here, or doesn't take it from here. */
export function waitText(w: TradeWait, networkName: (n: number) => string): string {
  const other = w.other >= 0 ? networkName(w.other) : '';
  const lead = w.way === 'in' ? `Import short by ${w.short}` : `${other} is short by ${w.short}`;
  switch (w.why) {
    case 'no-post':
      return `${lead}. Blocked: no trading post in this network`;
    case 'no-partner':
      return `${lead}. Blocked: no trading post it may trade with`;
    case 'none':
      return `${lead}. No partner network has any`;
    case 'no-way':
      return `${lead}. Blocked: no way to ${other}`;
    case 'even':
      return `${lead}. Blocked: both networks import up to Make up to, and are filled alike`;
    case 'kept':
      return `${lead}. ${keepText(w.keep, w.stock, w.promised, w.way === 'in' ? ` in ${other}` : '')}`;
  }
}

const SITE_WAITS: Readonly<Record<SiteWait['why'], string>> = {
  coming: 'on the way',
  none: 'none in this network',
  busy: 'porters busy',
  far: 'only in another area',
  'no-porters': 'no porters at the depot here. Lower the porters at another depot to free some',
  'porters-off': 'the depot here is set to 0 porters',
  'no-depot': 'no depot in reach',
  'no-way': 'porters can’t walk to it, the way is blocked',
};

/**
 * Why goods a building or site asked for aren't there yet: "3 planks: on the
 * way", "1 tools: 5 in the town, porters busy with 14 older orders".
 */
export function siteWaitText(w: SiteWait, goodName: (good: string) => string): string {
  const why =
    w.why === 'busy' && w.ahead
      ? `porters busy with ${w.ahead} older ${w.ahead === 1 ? 'order' : 'orders'}`
      : SITE_WAITS[w.why];
  const stock = w.stock ? `${w.stock} in the town, ` : '';
  return `${w.units} ${goodName(w.good).toLowerCase()}: ${stock}${why}`;
}

/** What a stopped building waits for: only goods it has none of, not its top-ups. */
export const buildingWaits = (
  waits: readonly SiteWait[],
  buffer: Readonly<Record<string, number>>,
): SiteWait[] => waits.filter((w) => !((buffer[w.good] ?? 0) > 0));
