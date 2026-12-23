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
};

/** Why a building site's goods aren't there yet: "3 planks: on the way". */
export const siteWaitText = (w: SiteWait, goodName: (good: string) => string): string =>
  `${w.units} ${goodName(w.good).toLowerCase()}: ${SITE_WAITS[w.why]}`;
