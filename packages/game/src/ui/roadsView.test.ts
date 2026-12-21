import type { LinkSnapshot } from '@game/roads';
import { describe, expect, it } from 'vitest';
import { hoursSaved, listedLinks, pairKey, roadStage } from './roadsView';

const link = (from: number, to: number, trips: number, saves: number, why: string | null = null) =>
  ({ from, to, tripsPerDay: trips, ticks: 100, ticksPaved: 100 - saves, why }) as LinkSnapshot;

describe('roads tab', () => {
  it('puts the way that saves most first, and ways that can’t be paved last', () => {
    const list = listedLinks(
      [link(0, 1, 20, 0, 'not-worn'), link(0, 2, 10, 10), link(0, 3, 4, 50), link(2, 3, 30, 0, 'paved')],
      [],
      600,
    );
    expect(list.map((l) => pairKey(l.from, l.to))).toEqual(['0-3', '0-2', '2-3', '0-1']);
  });

  it('leaves out ways that are roads already, but not ones stopped half way', () => {
    const roads = [
      { from: 1, to: 0 },
      { from: 0, to: 2 },
    ];
    const list = listedLinks(
      [link(0, 1, 5, 0, 'paved'), link(0, 2, 5, 20), link(0, 3, 5, 0, 'being-paved')],
      roads,
      600,
    );
    expect(list.map((l) => l.to)).toEqual([2]);
  });

  it('counts hours saved a day', () => {
    // 4 trips, 50 ticks quicker each: 200 ticks of a 600-tick day.
    expect(hoursSaved(link(0, 1, 4, 50), 600)).toBe(8);
  });

  it('says what a road waits for', () => {
    const goods = (have: number, coming: number) => [{ good: 'stone', have, coming }];
    expect(roadStage({ builders: 1, goods: goods(1, 0) })).toBe('Builder at work');
    expect(roadStage({ builders: 0, goods: goods(1, 0) })).toMatch(/free builder/);
    expect(roadStage({ builders: 0, goods: goods(0, 2) })).toMatch(/bringing/);
    expect(roadStage({ builders: 0, goods: goods(0, 0) })).toMatch(/spare/);
  });
});
