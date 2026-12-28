import { describe, expect, it } from 'vitest';
import type { FrameTime, ViewOverrides } from '../renderer';
import { setIn, skyAt } from './lighting';

const none: ViewOverrides = { construction: null, hour: null, season: null, weather: null };
const time = (over: Partial<FrameTime>): FrameTime => ({
  tickOfDay: 0,
  ticksPerDay: 600,
  season: 'summer',
  day: 0,
  daysPerSeason: 8,
  ...over,
});

describe('the sky of a bad season', () => {
  it('is only what the game says it is now, and sets in from nothing', () => {
    expect(skyAt(time({}), none, 0)).toMatchObject({ season: 'summer', bad: null });
    const first = skyAt(time({ bad: 'dry-summer' }), none, 0);
    expect(first).toMatchObject({ season: 'summer', bad: 'dry-summer' });
    expect(setIn(first)).toBe(0);
    expect(setIn(skyAt(time({ bad: 'dry-summer', day: 2 }), none, 0))).toBe(1);
  });

  it('can be asked for by name, like any season', () => {
    const at = (season: string) => skyAt(time({ bad: 'dry-summer' }), { ...none, season }, 0);
    expect(at('hard-winter')).toMatchObject({ season: 'winter', bad: 'hard-winter' });
    expect(at('spring')).toMatchObject({ season: 'spring', bad: null });
  });
});
