import { describe, expect, it } from 'vitest';
import { CLEAR, easeWeather, lightningAt, WEATHERS } from './weather';

describe('weather', () => {
  it('comes in over a few seconds, and wet ground dries slower than rain stops', () => {
    const now = { ...CLEAR };
    easeWeather(now, WEATHERS['rain']!, 1);
    expect(now.rain).toBeGreaterThan(0);
    expect(now.rain).toBeLessThan(WEATHERS['rain']!.rain);
    easeWeather(now, WEATHERS['rain']!, 60);
    expect(now).toEqual(WEATHERS['rain']);
    easeWeather(now, CLEAR, 5);
    expect(now.rain).toBe(0);
    expect(now.wet).toBeGreaterThan(0.5);
  });

  it('never flashes more than once in any second', () => {
    let last = -Infinity;
    let strikes = 0;
    let before: number | null = null;
    for (let t = 0; t < 600; t += 1 / 60) {
      const now = lightningAt(t, 1)?.id ?? null;
      if (now !== null && before === null) {
        strikes++;
        expect(t - last).toBeGreaterThan(1);
        last = t;
      }
      before = now;
    }
    expect(strikes).toBeGreaterThan(10);
    expect(lightningAt(5, 0)).toBeNull();
  });
});
