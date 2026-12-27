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
    expect(listen({ ...noon, season: 'winter' }, FAR).loops['wind']).toBeCloseTo(1);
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

  it('rains over the birds and crickets, and storms louder than a calm day', () => {
    const wood = { ...noon, trees: 0.5 };
    const storm = { ...wood, rain: 1, wind: 1 };
    expect(listen(wood, NEAR).loops['rain']).toBe(0);
    expect(listen(storm, NEAR).loops).toMatchObject({ rain: 1, birds: 0 });
    expect(listen(storm, NEAR).count).toBe(0);
    expect(listen({ ...night, rain: 1 }, NEAR).loops['crickets']).toBe(0);
    expect(listen(storm, NEAR).loops['wind']).toBeGreaterThan(1.8 * listen(wood, NEAR).loops['wind']!);
    // From high above no rain is drawn.
    expect(listen(storm, FAR).loops['rain']).toBe(0);
  });

  it('thunders after each lightning, later and softer the farther it struck', () => {
    const heard: { sound: string; at: number; level: number }[] = [];
    let now = 0;
    const nature = createNatureSounds(
      rules,
      { play: (sound, { level }) => heard.push({ sound, at: now, level }), setLoop: () => {} },
      () => 0.5,
    );
    const pass = (count: number, distance: number, zoom = NEAR) => {
      for (const until = now + 6; now < until; now += 0.25)
        nature.update({ ...noon, lightning: { count, distance } }, zoom, false, now);
    };
    // Strikes from before the first look are over.
    pass(5, 0);
    expect(heard).toEqual([]);
    pass(6, 0);
    pass(7, 1);
    expect(heard).toEqual([
      { sound: 'thunder-near', at: 6, level: 1 },
      { sound: 'thunder-far', at: 16, level: 0.35 },
    ]);
    pass(8, 0, FAR);
    nature.hush();
    pass(9, 0);
    // A new renderer counts from 0 again.
    pass(0, 0);
    expect(heard).toHaveLength(2);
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
    expect(Object.keys(sounds)).toEqual(expect.arrayContaining([rules.thunder.near, rules.thunder.far]));
    for (const s of rules.sounds) expect(!!sounds[s.sound]!.loop).toBe(!s.everySeconds);
  });
});
