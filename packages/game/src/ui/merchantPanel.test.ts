import type { VisitSnapshot } from '@game/merchant';
import { describe, expect, it } from 'vitest';
import { gameCatalog } from '../catalog';
import { askedFor, merchantNewsText, mostTimes } from './merchantPanel';

const { goodName } = gameCatalog();
const deal = (sell: string, pay: string, get: number, want = 0, done = 0) => ({
  sell,
  pay,
  get,
  give: 4,
  want,
  done,
});
const trade: NonNullable<VisitSnapshot['trade']> = {
  ticksLeft: 600,
  sells: [
    { good: 'tools', most: 8 },
    { good: 'beer', most: 16 },
  ],
  wants: [],
  deals: [
    deal('tools', 'bread', 1, 3),
    deal('tools', 'cloth', 3, 1, 1),
    deal('beer', 'bread', 1),
    deal('beer', 'cloth', 3),
  ],
};

describe('the merchant in words and numbers', () => {
  it('lets the player ask for no more than there is, over all ways to pay', () => {
    expect(trade.deals.map((d) => mostTimes(trade, d))).toEqual([5, 1, 16, 5]);
    expect([askedFor(trade, 'tools'), askedFor(trade, 'beer')]).toEqual([6, 0]);
  });

  it('says when they come and go, and what was traded, with no advice', () => {
    const at = { seq: 1, day: 3, col: 0, row: 0 };
    expect(merchantNewsText({ ...at, kind: 'arrived' }, goodName)).toEqual({
      text: 'A travelling merchant has arrived',
    });
    expect(merchantNewsText({ ...at, kind: 'left' }, goodName)).toEqual({
      text: 'The travelling merchant has left',
    });
    const got = [{ good: 'cloth', amount: 3 }];
    const gave = [
      { good: 'bread', amount: 12 },
      { good: 'planks', amount: 6 },
    ];
    expect(merchantNewsText({ ...at, kind: 'left', got, gave }, goodName).detail).toBe(
      'You got 3 Cloth for 12 Bread, 6 Planks.',
    );
  });
});
