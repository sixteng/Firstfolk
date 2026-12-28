import { describe, expect, it } from 'vitest';
import {
  homeMissingText,
  homeNeedText,
  homesAlerts,
  homesHoldBack,
  levelNeedsText,
  limitLines,
  limitsOpened,
} from './homesText';

const name = (good: string) => good.charAt(0).toUpperCase() + good.slice(1);
const town = {
  beds: 62,
  usable: 50,
  limitedBy: 0,
  limit: 50,
  limits: [50, 120],
  settlers: 50,
  wanting: 0,
  missing: [],
};

describe('words for rising needs', () => {
  it('says what a level takes and what a home uses', () => {
    const uses = [
      { good: 'bricks', per: 'home' as const, amount: 2, days: 8 },
      { good: 'leather', per: 'resident' as const, amount: 1, days: 64 },
    ];
    expect(levelNeedsText({ clothedPercent: 75, uses }, name)).toBe(
      '75% of settlers clothed, bricks (2 every 8 days) and leather (1 per resident every 64 days)',
    );
    expect(levelNeedsText(undefined, name)).toBe('');
    const leather = (amount: number) =>
      homeNeedText({ good: 'leather', uses: { amount, days: 64, stock: 1 }, missing: false });
    expect(leather(16)).toBe('1 every 4 days, 1 in the home');
    expect(leather(10)).toBe('10 every 64 days, 1 in the home');
    expect(leather(0)).toContain('nobody lives here');
  });

  it('says what a home misses, and no more', () => {
    const needs = [
      { good: 'cloth', clothed: { percent: 60, need: 75 }, missing: true },
      { good: 'bricks', uses: { amount: 1, days: 8, stock: 0 }, missing: true },
    ];
    expect(homeMissingText({ needs }, name)).toBe('Goes without cloth and bricks');
    expect(homeMissingText({ needs: [{ ...needs[0]!, missing: false }] }, name)).toBeNull();
  });

  it('knows the homes nobody moves into, only those the limit holds back', () => {
    expect(homesHoldBack(town, 0)).toBe(true);
    expect(homesHoldBack(town, 1)).toBe(false);
    expect(homesHoldBack({ ...town, settlers: 40 }, 0)).toBe(false);
    expect(homesHoldBack(undefined, 0)).toBe(false);
  });

  it('warns of homes going without, and of a town at its limit', () => {
    expect(homesAlerts({ ...town, settlers: 40 }, name)).toEqual([]);
    const alerts = homesAlerts({ ...town, wanting: 3, missing: ['cloth', 'bricks'], fallsIn: 2 }, name);
    expect(alerts.map((a) => a.text)).toEqual([
      '3 homes without cloth and bricks',
      'No newcomers: limit of 50 settlers reached',
    ]);
    // Not even the colour says how long they have.
    expect(alerts[0]!.severity).toBe('warn');
  });

  it('says how many the homes hold, and what an era changes', () => {
    expect(limitLines(town, 0)).toEqual(['Room for 50 settlers in level 1 homes']);
    expect(limitLines({ ...town, limits: [65, 120, 0] }, 2)).toEqual([
      'Room for 65 settlers in level 1 homes',
      'Room for 120 settlers in homes up to level 2',
    ]);
    const levels = [{ townLimitAfter: [{ milestone: 'rank-hamlet', limit: 65 }] }, {}];
    expect(limitsOpened(levels, 'rank-hamlet')).toEqual(['room for 65 settlers in level 1 homes']);
    expect(limitsOpened(levels, 'rank-village')).toEqual([]);
  });

  it('says when newcomers wait for clothes', () => {
    const [alert] = homesAlerts({ ...town, settlers: 40, clothesWait: true }, name);
    expect(alert!.text).toBe('No newcomers: clothes');
  });
});
