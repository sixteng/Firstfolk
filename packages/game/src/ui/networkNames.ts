import type { DepotSnapshot } from '@game/logistics';
import { networkCss } from '@game/renderer/networkColours';
import { el } from './dom';

/** Names a network gets until the player names it: the headquarters' is Home. */
export const AUTO_NETWORK_NAMES = [
  'Oakridge',
  'Stonebrook',
  'Hillside',
  'Riverbend',
  'Pinewood',
  'Ashford',
  'Fernhollow',
  'Northmoor',
  'Brightwater',
  'Elmstead',
  'Foxhill',
  'Greywell',
  'Highmead',
  'Larkfield',
  'Millbrook',
  'Redcliff',
];
export const HOME_NAME = 'Home';

/** What to call a network, by id. */
export type NetworkNamer = (network: number) => string;

/**
 * Network names from the depots: the name the player gave, else Home for the
 * headquarters' network, else a name picked by the network's id (the next free
 * one when two would share it). The same depots always give the same names.
 */
export function networkNamer(depots: readonly DepotSnapshot[]): NetworkNamer {
  const given = new Map<number, string>();
  const ids = new Set<number>();
  let home = -1;
  for (const d of depots) {
    if (d.network < 0 || d.parent !== undefined) continue;
    ids.add(d.network);
    if (d.networkName) given.set(d.network, d.networkName);
    if (d.hq) home = d.network;
  }
  const names = new Map(given);
  const taken = new Set(given.values());
  if (home >= 0 && !names.has(home)) {
    names.set(home, HOME_NAME);
    taken.add(HOME_NAME);
  }
  for (const id of [...ids].sort((a, b) => a - b)) {
    if (names.has(id)) continue;
    const n = AUTO_NETWORK_NAMES.length;
    let name = '';
    for (let i = 0; i < n && !name; i++) {
      const pick = AUTO_NETWORK_NAMES[(id * 7 + i) % n]!;
      if (!taken.has(pick)) name = pick;
    }
    name ||= `Network ${id}`;
    names.set(id, name);
    taken.add(name);
  }
  return (network) => (network < 0 ? 'no network' : (names.get(network) ?? `Network ${network}`));
}

/** A network's colour swatch, as on the logistics map. */
export const networkSwatch = (network: number) =>
  el('i', { class: 'ff-swatch', style: `--net: ${networkCss(network)}`, 'aria-hidden': 'true' });

/** A network's swatch and name. */
export const networkTag = (network: number, name: string) =>
  el('span', { class: 'ff-net' }, networkSwatch(network), name);

export const NETWORK_CSS = `
.ff-swatch { display: inline-block; width: 11px; height: 11px; border-radius: 3px; background: var(--net);
  border: 1px solid rgb(0 0 0 / 0.45); margin-right: 5px; vertical-align: -1px; flex: none; }
.ff-net { white-space: nowrap; }
`;
