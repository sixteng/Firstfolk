import list from '@game/mod-base/sounds.json';
import { describe, expect, it } from 'vitest';
import { createNatureSounds, hourShare, type NatureRules } from './natureSounds';

const rules = list.nature as NatureRules;
const NEAR = 4;
const FAR = 0.1;
const noon = {
  hour: 12,
  season: 'summer',
  water: 0,
  trees: 0,
  rain: 0,
  snowfall: 0,
  wind: 0.3,
  lightning: { count: 0, distance: 0 },
};
const night = { ...noon, hour: 0 };

/** The loops' levels after one update, and calls over ten minutes. */
function listen(place: typeof noon, zoom: number, paused = false) {
  const loops: Record<string, number> = {};
  const calls: string[] = [];
  const nature = createNatureSounds(
    rules,
    { play: (sound) => calls.push(sound), setLoop: (sound, level) => (loops[sound] = level) },
    () => 0.5,
  );
  for (let t = 0; t < 600; t++) nature.update(place, zoom, paused, t);
  return { loops, calls: new Set(calls), count: calls.length, nature };
}

describe('nature sounds', () => {
  it('has wind that grows as you zoom out and in winter', () => {
    expect(listen(noon, FAR).loops['wind']).toBeGreaterThan(listen(noon, NEAR).loops['wind']!);
    expect(listen({ ...noon, season: 'winter' }, FAR).loops['wind']).toBe(1);
  });

  it('has water and birds only where water and woods are in view', () => {
    expect(listen(noon, NEAR).loops).toMatchObject({ water: 0, birds: 0 });
    expect(listen(noon, NEAR).count).toBe(0);
    const lake = listen({ ...noon, water: 0.5 }, NEAR);
    const wood = listen({ ...noon, trees: 0.5 }, NEAR);
    expect(lake.loops).toMatchObject({ water: 1, birds: 0 });
    expect(wood.loops['birds']).toBeGreaterThan(0.5);
    expect([...wood.calls]).toEqual(['bird-call']);
    expect(wood.count).toBeGreaterThan(20);
  });

  it('swaps birds for crickets and owls at night, and has neither birds nor crickets in winter', () => {
    const dark = listen({ ...night, trees: 0.5 }, NEAR);
    expect(dark.loops['birds']).toBe(0);
    expect(dark.loops['crickets']).toBeGreaterThan(0.5);
    expect([...dark.calls]).toEqual(['owl']);
    expect(listen({ ...night, season: 'winter' }, NEAR).loops['crickets']).toBe(0);
    expect(listen({ ...noon, season: 'winter', trees: 1 }, NEAR).count).toBe(0);
  });

  it('is quieter while paused, and silent when hushed', () => {
    const paused = listen(noon, FAR, true);
    expect(paused.loops['wind']).toBeCloseTo(listen(noon, FAR).loops['wind']! / 2);
    paused.nature.hush();
    expect(Object.values(paused.loops).every((l) => l === 0)).toBe(true);
  });

  it('fades over an hour at either end of the hours, also past midnight', () => {
    expect([19, 20, 20.5, 21, 3, 4.5, 6].map((h) => hourShare(h, [21, 4]))).toEqual([
      0, 0, 0.5, 1, 1, 0.5, 0,
    ]);
    expect(hourShare(3, undefined)).toBe(1);
  });

  it('names only sounds of the list, looping ones for what goes on', () => {
    const sounds: Record<string, { files: string[]; loop?: object }> = list.sounds;
    for (const s of rules.sounds) expect(!!sounds[s.sound]!.loop).toBe(!s.everySeconds);
  });
});
