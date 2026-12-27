import { hexDistance, offsetToAxial } from '@game/world';
import type { AlertRules } from '../catalog';
import type { AlertItem } from './alertList';

/**
 * Work areas in the player UI (where a forester plants, a woodcutter cuts and
 * so on, which the player can move), and the warnings about wood and stores.
 */

/** The `resource` query's answer, as far as the panel shows it. */
export interface AreaSurvey {
  kind: string;
  workableTiles: number;
  left: number;
  growing?: number;
}

/** A building whose area the player is moving: the next click on the map picks the new middle. */
export interface MovingArea {
  id: number;
  col: number;
  row: number;
  resource: string;
  kind: string;
  reach: number;
  /** Tiles the middle may lie from the building. */
  range: number;
}

/** What an area is called, by the kind of resource worked there. */
export const areaName = (kind: string): string =>
  kind === 'plant' ? 'Planting area' : kind === 'trees' ? 'Cutting area' : 'Work area';

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What lies in an area, in words, e.g. "14 free tiles, 6 trees growing". */
export function surveyText(s: AreaSurvey): string {
  if (s.kind === 'plant')
    return `${count(s.workableTiles, 'free tile')}, ${count(s.growing ?? 0, 'tree')} growing`;
  if (s.kind === 'trees') return `${count(s.left, 'grown tree')}, ${s.growing ?? 0} growing`;
  return `${s.left} left`;
}

/** Whether the middle of an area may go on a tile. */
export const areaFits = (m: MovingArea, col: number, row: number): boolean =>
  hexDistance(offsetToAxial(m.col, m.row), offsetToAxial(col, row)) <= m.range;

/** A store as the alerts need it. */
export interface StoreLevel {
  stock: Record<string, number>;
  incoming: Record<string, number>;
  storage: number;
}

const units = (g: Record<string, number>) => Object.values(g).reduce((a, n) => a + n, 0);

/** Whether a store has passed the share of its room the alert goes by. One that stores nothing never does. */
export const isFull = (d: StoreLevel, percent: number): boolean =>
  d.storage > 0 && (units(d.stock) + units(d.incoming)) * 100 >= d.storage * percent;

/** A store is no longer called full once it is down to this share of the alert's. */
const EMPTIED_PERCENT = 85;
/** A good that ran out is no longer called gone until there are this many again. */
const RESTOCKED = 10;

const left = (stores: readonly StoreLevel[], good: string): number =>
  stores.reduce((n, d) => n + (d.stock[good] ?? 0), 0);

export const fullKey = (depot: number): string => `depot-full:${depot}`;
const goneKey = (good: string): string => `gone:${good}`;

/**
 * Store alerts (by key) that aren't clearly over: a good with a few pieces
 * again, a store with a little room again. They come and go all the time, and
 * that is no news.
 */
export function storesUnsettled(
  stores: readonly (StoreLevel & { id: number })[],
  rules: AlertRules,
): string[] {
  return [
    ...rules.goneGoods.filter((good) => left(stores, good) < RESTOCKED).map(goneKey),
    ...stores
      .filter((d) => isFull(d, (rules.depotFullPercent * EMPTIED_PERCENT) / 100))
      .map((d) => fullKey(d.id)),
  ];
}

/** Warnings for goods that have run out, over all the player's stores (none before there is a store). */
export const goneGoodsAlerts = (
  stores: readonly StoreLevel[],
  rules: AlertRules,
  goodName: (id: string) => string,
): AlertItem[] =>
  stores.length === 0
    ? []
    : rules.goneGoods
        .filter((good) => left(stores, good) === 0)
        .map((good) => ({
          id: goneKey(good),
          text: `No ${goodName(good).toLowerCase()} left`,
          severity: 'danger',
        }));
