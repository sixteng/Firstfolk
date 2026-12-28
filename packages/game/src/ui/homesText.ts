/** Words for rising needs: what homes ask for, what they miss, and that nobody moves in. */
import type { HomeNeedSnapshot, HouseSnapshot, TownHomesInfo } from '@game/population';
import type { OutcomeAlert } from './outcomeText';

type GoodName = (good: string) => string;

/** What a house level needs all the time (the `house-levels` query). */
export interface LevelNeeds {
  clothedPercent?: number;
  uses?: { good: string; per: 'home' | 'resident'; amount: number; days: number }[];
  /** Settlers homes up to this level can hold together, once a milestone is reached. */
  townLimitAfter?: { milestone: string; limit: number }[];
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
const listed = (words: string[]) =>
  words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;

/** "75% of settlers clothed and bricks (1 every 8 days)": what living at a level takes. */
export function levelNeedsText(needs: LevelNeeds | undefined, goodName: GoodName): string {
  const parts: string[] = [];
  if (needs?.clothedPercent) parts.push(`${needs.clothedPercent}% of settlers clothed`);
  for (const u of needs?.uses ?? [])
    parts.push(
      `${goodName(u.good).toLowerCase()} (${u.amount}${u.per === 'resident' ? ' per resident' : ''} every ${plural(u.days, 'day')})`,
    );
  return listed(parts);
}

/** "65 settlers in level 1 homes": how far homes up to a level (from 0) take the town. */
export const limitText = (limit: number, level: number): string =>
  `${limit} settlers in ${level === 0 ? 'level 1 homes' : `homes up to level ${level + 1}`}`;

/** What a milestone does to the limits, a line per level; empty when nothing. */
export const limitsOpened = (levels: readonly LevelNeeds[], milestone: string): string[] =>
  levels.flatMap((l, level) =>
    (l.townLimitAfter ?? [])
      .filter((a) => a.milestone === milestone)
      .map((a) => `room for ${limitText(a.limit, level)}`),
  );

/** Today's limits for the settler count's tooltip: those of the best homes in town and below. */
export const limitLines = (t: TownHomesInfo, bestLevel: number): string[] =>
  t.limits.flatMap((limit, level) =>
    limit > 0 && level <= bestLevel ? [`Room for ${limitText(limit, level)}`] : [],
  );

/** A need's line in the home's panel. */
export function homeNeedText(n: HomeNeedSnapshot): string {
  if (n.clothed) return `${n.clothed.percent}% of settlers clothed, needs ${n.clothed.need}%`;
  if (!n.uses) return '';
  const { amount, days, stock } = n.uses;
  if (amount === 0) return 'None while nobody lives here';
  // Many people share one unit: say how long it lasts them.
  const pace =
    amount > days || days % amount !== 0
      ? `${amount} every ${plural(days, 'day')}`
      : `1 every ${plural(days / amount, 'day')}`;
  return `${pace}, ${stock} in the home`;
}

/** What the home misses, or null while it has all it needs. */
export function homeMissingText(h: Pick<HouseSnapshot, 'needs'>, goodName: GoodName): string | null {
  const missing = (h.needs ?? []).filter((n) => n.missing).map((n) => goodName(n.good).toLowerCase());
  return missing.length === 0 ? null : `Goes without ${listed(missing)}`;
}

/** Nobody new moves into a home of this level: the town has outgrown its homes. */
export const homesHoldBack = (t: TownHomesInfo | undefined, level: number): boolean =>
  t !== undefined && t.limitedBy >= level && t.settlers >= t.usable;

/** The town has as many settlers as its homes' limits allow, empty beds or not. */
export const noNewcomersLimit = (t: Pick<TownHomesInfo, 'usable'>): string =>
  `No newcomers: limit of ${t.usable} settlers reached`;
export const NO_NEWCOMERS_CLOTHES = 'No newcomers: clothes';

/** Homes that go without, and a town that has outgrown its homes. */
export function homesAlerts(t: TownHomesInfo, goodName: GoodName): OutcomeAlert[] {
  const alerts: OutcomeAlert[] = [];
  if (t.wanting > 0)
    alerts.push({
      id: 'homes-wanting',
      text: `${plural(t.wanting, 'home')} without ${listed(t.missing.map((g) => goodName(g).toLowerCase()))}`,
      severity: 'warn',
    });
  if (t.limitedBy >= 0 && homesHoldBack(t, t.limitedBy))
    alerts.push({ id: 'homes-limit', text: noNewcomersLimit(t), severity: 'warn' });
  if (t.clothesWait) alerts.push({ id: 'homes-clothes', text: NO_NEWCOMERS_CLOTHES, severity: 'warn' });
  return alerts;
}
