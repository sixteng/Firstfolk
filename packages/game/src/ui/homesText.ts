/** Words for rising needs: what homes ask for, what they miss, and that nobody moves in. */
import type { HomeNeedSnapshot, HouseSnapshot, TownHomesInfo } from '@game/population';
import type { OutcomeAlert } from './outcomeText';

type GoodName = (good: string) => string;

/** What a house level needs all the time (the `house-levels` query). */
export interface LevelNeeds {
  clothedPercent?: number;
  uses?: { good: string; per: 'home' | 'resident'; amount: number; days: number }[];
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

export const NO_NEWCOMERS_HOMES = 'No newcomers: homes';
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
    alerts.push({ id: 'homes-limit', text: NO_NEWCOMERS_HOMES, severity: 'warn' });
  if (t.clothesWait) alerts.push({ id: 'homes-clothes', text: NO_NEWCOMERS_CLOTHES, severity: 'warn' });
  return alerts;
}
