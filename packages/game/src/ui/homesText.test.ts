import { describe, expect, it } from 'vitest';
import {
  clothesWaitText,
  emptyBedsText,
  homeMissingText,
  homeNeedText,
  homesAlerts,
  levelNeedsText,
} from './homesText';

const name = (good: string) => good.charAt(0).toUpperCase() + good.slice(1);
const town = { beds: 62, usable: 50, limitedBy: 0, limit: 50, settlers: 50, wanting: 0, missing: [] };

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

  it('says what a home misses and the days left', () => {
    const needs = [{ good: 'cloth', clothed: { percent: 60, need: 75 }, missing: true }];
    const text = homeMissingText({ level: 1, needs, fallsIn: 3 }, name)!;
    expect(text).toContain('without cloth');
    expect(text).toContain('In 3 days it falls to level 1');
    const bricks = [{ good: 'bricks', uses: { amount: 1, days: 8, stock: 0 }, missing: true }];
    expect(homeMissingText({ level: 1, needs: bricks }, name, { bricks: 21 })).toContain(
      "21 bricks in stock: the porters can't keep up",
    );
    expect(homeMissingText({ level: 1, needs: bricks }, name, { bricks: 0 })).not.toContain('porters');
    expect(homeMissingText({ level: 1, needs: [{ ...needs[0]!, missing: false }] }, name)).toBeNull();
  });

  it('says why beds stay empty, only for homes the limit holds back', () => {
    expect(emptyBedsText(town, 0)).toContain('at most 50 settlers');
    expect(emptyBedsText(town, 1)).toBeNull();
    expect(emptyBedsText({ ...town, settlers: 40 }, 0)).toBeNull();
    expect(emptyBedsText({ ...town, limitedBy: 1, limit: 120, usable: 120, settlers: 120 }, 0)).toContain(
      'level 1 to 2 hold at most 120',
    );
  });

  it('warns of homes going without, and of a town at its limit', () => {
    expect(homesAlerts({ ...town, settlers: 40 }, name)).toEqual([]);
    const alerts = homesAlerts({ ...town, wanting: 3, missing: ['cloth', 'bricks'], fallsIn: 2 }, name);
    expect(alerts.map((a) => a.text)).toEqual([
      '3 homes without cloth and bricks: 2 days',
      'No newcomers: homes too simple',
    ]);
    expect(alerts[0]!.severity).toBe('danger');
  });

  it('says when newcomers wait for clothes', () => {
    const [alert] = homesAlerts({ ...town, settlers: 40, clothesWait: true }, name);
    expect(alert!.text).toBe('No newcomers: too few clothes');
    expect(clothesWaitText({ percent: 76, need: 75 })).toContain('need 75% of settlers clothed (now 76%)');
    expect(clothesWaitText(undefined)).toBeNull();
  });
});
