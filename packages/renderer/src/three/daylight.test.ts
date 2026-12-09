import { describe, expect, it } from 'vitest';
import { daylight } from './daylight';

const KEYS = ['day', 'night', 'gold', 'blue', 'sun', 'glow'] as const;

describe('daylight', () => {
  it('is full day at noon and full night at midnight', () => {
    const noon = daylight(12);
    expect(noon.day).toBe(1);
    expect(noon.gold).toBe(0);
    expect(noon.blue).toBe(0);
    expect(noon.sun).toBe(1);
    expect(noon.glow).toBe(0);
    const midnight = daylight(0);
    expect(midnight.night).toBe(1);
    expect(midnight.sun).toBe(0);
    expect(midnight.glow).toBe(1);
    expect(midnight.blue).toBe(0);
  });

  it('never steps: five game minutes change nothing by more than a tenth or so', () => {
    for (let m = 0; m < 24 * 60; m += 5) {
      const a = daylight(m / 60);
      const b = daylight((m + 5) / 60);
      for (const k of KEYS) expect(Math.abs(a[k] - b[k])).toBeLessThan(0.12);
    }
  });

  it('takes a couple of hours from day to night at dusk, and the same at dawn', () => {
    // When the day's light first falls, and when night is full.
    const hours = (from: number, to: number, test: (h: number) => boolean) => {
      for (let h = from; h <= to; h += 1 / 60) if (test(h)) return h;
      return NaN;
    };
    const fall = hours(15, 21, (h) => daylight(h).day < 0.99);
    const dark = hours(15, 21, (h) => daylight(h).night > 0.99);
    expect(dark - fall).toBeGreaterThan(2.5);
    const lightsOn = hours(15, 21, (h) => daylight(h).glow > 0.02);
    const lightsFull = hours(15, 21, (h) => daylight(h).glow > 0.98);
    expect(lightsFull - lightsOn).toBeGreaterThan(1.25);
    // Dawn mirrors dusk about noon.
    for (const h of [4.5, 5.5, 6, 6.5, 7.5]) {
      const a = daylight(h);
      const b = daylight(24 - h);
      for (const k of KEYS) expect(a[k]).toBeCloseTo(b[k], 6);
    }
  });

  it('turns golden round sunset, then blue, then dark', () => {
    const peak = (key: 'gold' | 'blue') => {
      let best = 0;
      let at = 0;
      for (let h = 15; h <= 21; h += 1 / 60) {
        const v = daylight(h)[key];
        if (v > best) [best, at] = [v, h];
      }
      return { best, at };
    };
    const gold = peak('gold');
    const blue = peak('blue');
    expect(gold.best).toBeGreaterThan(0.9);
    expect(blue.best).toBeGreaterThan(0.7);
    expect(gold.at).toBeGreaterThan(17.5);
    expect(gold.at).toBeLessThan(18.3);
    expect(blue.at).toBeGreaterThan(gold.at);
    expect(blue.at).toBeLessThan(19.2);
  });
});
