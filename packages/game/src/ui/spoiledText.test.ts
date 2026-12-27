import type { DaySample } from '@game/history';
import { describe, expect, it } from 'vitest';
import { spoiledBetween, spoiledText } from './spoiledText';

const day = (n: number, spoiled: Record<string, number>) => ({ day: n, spoiled }) as unknown as DaySample;
const name = (id: string) => id[0]!.toUpperCase() + id.slice(1);

describe('spoiled food', () => {
  it('adds up one season, the most first', () => {
    const days = [
      day(7, { fish: 9 }),
      day(8, { fish: 2 }),
      day(15, { fish: 3, meat: 30 }),
      day(16, { meat: 1 }),
    ];
    const spoiled = spoiledBetween(days, 8, 16);
    expect(spoiled).toEqual({ fish: 5, meat: 30 });
    expect(spoiledText('summer', spoiled, name)).toBe('Spoiled in summer: 30 meat, 5 fish');
  });

  it('says nothing when nothing went bad', () => {
    expect(spoiledText('summer', spoiledBetween([day(8, {})], 8, 16), name)).toBeNull();
  });
});
