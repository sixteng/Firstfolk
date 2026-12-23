/** Words for rising needs: what homes ask for, what they miss, and why beds stay empty. */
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

/** Missing goods that lie in a depot: the player is short of porters, not of goods. */
function waitingText(goods: string[], stock: Record<string, number> | undefined, goodName: GoodName): string {
  const there = goods.filter((g) => (stock?.[g] ?? 0) > 0);
  if (there.length === 0) return '';
  const list = listed(there.map((g) => `${stock![g]} ${goodName(g).toLowerCase()}`));
  return ` There are ${list} in stock: the porters can't keep up.`;
}

/**
 * What the home misses and when it falls, or null while it has all it needs.
 * `stock`: what its network's depots hold.
 */
export function homeMissingText(
  h: Pick<HouseSnapshot, 'level' | 'needs' | 'fallsIn'>,
  goodName: GoodName,
  stock?: Record<string, number>,
): string | null {
  const lacks = (h.needs ?? []).filter((n) => n.missing);
  if (lacks.length === 0) return null;
  const missing = lacks.map((n) => goodName(n.good).toLowerCase());
  // Clothes go to whoever lacks them, so some in stock are no sign of slow porters.
  const waiting = waitingText(
    lacks.filter((n) => n.uses).map((n) => n.good),
    stock,
    goodName,
  );
  const falls =
    h.fallsIn === undefined
      ? ''
      : ` In ${plural(h.fallsIn, 'day')} it falls to level ${h.level}, and people without a bed leave.`;
  return `Goes without ${listed(missing)}.${waiting} No newcomers move to this network.${falls}`;
}

/** Why beds in a home of this level stay empty, or null when the limit has nothing to do with it. */
export function emptyBedsText(t: TownHomesInfo | undefined, level: number): string | null {
  if (!t || t.limitedBy < level || t.settlers < t.usable) return null;
  const homes = t.limitedBy === 0 ? 'level 1' : `level 1 to ${t.limitedBy + 1}`;
  return (
    `Beds stay empty: homes of ${homes} hold at most ${t.limit} settlers in all, ` +
    `the headquarters' and porters' beds included. Upgrade homes to level ${t.limitedBy + 2} to grow.`
  );
}

/** Why free homes of a network wait for clothes, or null when they don't. */
export function clothesWaitText(wait: { percent: number; need: number } | undefined): string | null {
  if (!wait) return null;
  return (
    `Beds stay empty: newcomers bring no clothes, and the better homes here need ${wait.need}% of settlers ` +
    `clothed (now ${wait.percent}%). More people come as cloth does.`
  );
}

/** Homes that go without, and a town that has outgrown its homes. */
export function homesAlerts(t: TownHomesInfo, goodName: GoodName): OutcomeAlert[] {
  const alerts: OutcomeAlert[] = [];
  if (t.wanting > 0) {
    const goods = listed(t.missing.map((g) => goodName(g).toLowerCase()));
    alerts.push({
      id: 'homes-wanting',
      text: `${plural(t.wanting, 'home')} without ${goods}${t.fallsIn === undefined ? '' : `: ${plural(t.fallsIn, 'day')}`}`,
      title:
        (t.fallsIn === undefined
          ? ''
          : `In ${plural(t.fallsIn, 'day')} the first falls a level, then one more every few days. People without a bed leave, and the town's reputation suffers. `) +
        'No newcomers move there meanwhile.',
      severity: t.fallsIn !== undefined && t.fallsIn <= 2 ? 'danger' : 'warn',
    });
  }
  const full = emptyBedsText(t, t.limitedBy);
  if (t.limitedBy >= 0 && full)
    alerts.push({ id: 'homes-limit', text: 'No newcomers: homes too simple', title: full, severity: 'warn' });
  if (t.clothesWait)
    alerts.push({
      id: 'homes-clothes',
      text: 'No newcomers: too few clothes',
      title:
        'Newcomers bring no clothes. One more would leave too few people clothed for the better homes. ' +
        'Make more cloth to grow.',
      severity: 'warn',
    });
  return alerts;
}
