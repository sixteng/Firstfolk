import { describe, expect, it } from 'vitest';
import { WEATHERS } from './weather';
import { weatherOf } from './weatherCalendar';

const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
const seasonOf = (day: number) => SEASONS[Math.floor(Math.max(0, day) / 8) % 4]!;

/** Hours of each weather per season, over many years. */
function count(seed: number, days: number) {
  const hours: Record<string, Record<string, number>> = {};
  for (let day = 0; day < days; day++)
    for (let hour = 0; hour < 24; hour++) {
      const season = (hours[seasonOf(day)] ??= {});
      const w = weatherOf(seed, day, hour, seasonOf);
      season[w] = (season[w] ?? 0) + 1;
    }
  return hours;
}

describe('weather calendar', () => {
  it('is the same for the same map and date, and differs between maps', () => {
    const year = (seed: number) =>
      Array.from({ length: 32 * 24 }, (_, h) => weatherOf(seed, Math.floor(h / 24), h % 24, seasonOf)).join();
    expect(year(11)).toBe(year(11));
    expect(year(11)).not.toBe(year(12));
  });

  it('has weather that fits the season, and mostly dry skies', () => {
    const h = count(11, 32 * 100);
    const share = (season: string, ...names: string[]) =>
      names.reduce((sum, n) => sum + (h[season]![n] ?? 0), 0) /
      Object.values(h[season]!).reduce((a, b) => a + b);
    for (const season of SEASONS) {
      expect(Object.keys(h[season]!).every((w) => w in WEATHERS)).toBe(true);
      expect(share(season, 'clear', 'cloudy')).toBeGreaterThan(0.6);
    }
    expect(share('winter', 'snow')).toBeGreaterThan(0.12);
    expect(share('summer', 'snow')).toBe(0);
    // Only what is left of the last autumn day's rain.
    expect(share('winter', 'rain', 'storm')).toBeLessThan(0.02);
    expect(share('summer', 'storm')).toBeGreaterThan(share('spring', 'storm'));
    expect(share('autumn', 'rain')).toBeGreaterThan(share('summer', 'rain'));
  });

  it('starts a new game under a clear sky, and has fog only in the morning', () => {
    for (let seed = 0; seed < 50; seed++) {
      expect(['clear', 'cloudy']).toContain(weatherOf(seed, 0, 12, seasonOf));
      for (let day = 1; day < 32; day++) expect(weatherOf(seed, day, 14, seasonOf)).not.toBe('fog');
    }
  });

  it('has no rain in a dry summer and more snow in a hard winter, and shows neither before', () => {
    const hours = { snow: 0, hardSnow: 0, normalRain: 0 };
    for (let seed = 0; seed < 60; seed++) {
      // Year 1's summer is days 8 to 15, its winter 24 to 31.
      const inSeason = (name: string, bad: string) => (d: number) =>
        seasonOf(d) === name ? bad : seasonOf(d);
      for (let h = 8 * 24; h < 16 * 24; h++) {
        const day = Math.floor(h / 24);
        expect(['rain', 'storm']).not.toContain(
          weatherOf(seed, day, h % 24, inSeason('summer', 'dry-summer')),
        );
        if (['rain', 'storm'].includes(weatherOf(seed, day, h % 24, seasonOf))) hours.normalRain++;
      }
      for (let h = 24 * 24; h < 32 * 24; h++) {
        const day = Math.floor(h / 24);
        if (weatherOf(seed, day, h % 24, seasonOf) === 'snow') hours.snow++;
        if (weatherOf(seed, day, h % 24, inSeason('winter', 'hard-winter')) === 'snow') hours.hardSnow++;
      }
    }
    expect(hours.normalRain).toBeGreaterThan(0);
    expect(hours.hardSnow).toBeGreaterThan(1.6 * hours.snow);
  });

  it('never changes back and forth within a few hours', () => {
    let last = '';
    let changes = 0;
    for (let h = 0; h < 32 * 24; h++) {
      const w = weatherOf(5, Math.floor(h / 24), h % 24, seasonOf);
      if (w !== last) changes++;
      last = w;
    }
    // Each day brings at most one spell: clouds, rain, thunder, rain, clouds, clear.
    expect(changes).toBeLessThan(32 * 4);
  });
});
