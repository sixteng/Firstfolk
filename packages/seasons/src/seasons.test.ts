import { Simulation } from '@game/sim';
import { timeModule } from '@game/time';
import { describe, expect, it } from 'vitest';
import { badSeasonOf, seasonsModule, type SeasonsConfig, type SeasonsSnapshot } from './index';

const config: SeasonsConfig = { ...seasonsModule.defaults, firstYear: 3 };
const years = (salt: number, count = 40) =>
  Array.from({ length: count }, (_, i) => badSeasonOf(salt, i + 1, config));

/** One tick a day, two days a season: a year is eight ticks. */
function start(seed: number, over: Partial<SeasonsConfig> = { firstYear: 3 }) {
  const sim = new Simulation({
    seed,
    modules: [timeModule, seasonsModule],
    config: [{ time: { ticksPerDay: 1, daysPerSeason: 2 }, seasons: over }],
  });
  const service = seasonsModule.provide!(sim.stateOf('seasons'), {
    config: { ...seasonsModule.defaults, ...over },
    service: () => ({
      date: () => sim.query('date', []) as { year: number } as never,
      seasonIndex: (name: string) => ['spring', 'summer', 'autumn', 'winter'].indexOf(name),
    }),
  } as never).seasons!;
  return { sim, service, now: () => (sim.snapshot().modules['seasons'] as SeasonsSnapshot).now };
}

describe('bad years', () => {
  it('are the same for the same map, and differ between maps', () => {
    expect(years(7)).toEqual(years(7));
    expect(new Set(Array.from({ length: 20 }, (_, i) => years(i + 1).join())).size).toBe(20);
  });

  it('start with a certain one in the first year, then come one year in three each', () => {
    const seen: Record<string, number> = {};
    let dryFirst = 0;
    for (let salt = 1; salt <= 600; salt++) {
      const [one, two, three, ...later] = years(salt, 13);
      expect([one, two]).toEqual([null, null]);
      expect(three).not.toBeNull();
      if (three === 'dry-summer') dryFirst++;
      for (const y of later) seen[String(y)] = (seen[String(y)] ?? 0) + 1;
    }
    expect(dryFirst / 600).toBeGreaterThan(0.44);
    expect(dryFirst / 600).toBeLessThan(0.56);
    for (const kind of ['dry-summer', 'hard-winter', 'null']) {
      expect(seen[kind]! / 6000).toBeGreaterThan(0.3);
      expect(seen[kind]! / 6000).toBeLessThan(0.37);
    }
  });

  it('show only while the season lasts, never two in a year', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const { sim, service, now } = start(seed);
      for (let year = 1; year <= 8; year++) {
        const seen = new Set<string>();
        for (let season = 0; season < 4; season++)
          for (let day = 0; day < 2; day++) {
            sim.step();
            const n = now();
            if (n) seen.add(n);
            if (season !== 1) expect(n).not.toBe('dry-summer');
            if (season !== 3) expect(n).not.toBe('hard-winter');
            expect(service.fuelPercent()).toBe(n === 'hard-winter' ? 400 : 100);
            if (season === 1) expect(service.harvestPercent('summer')).toBe(n === 'dry-summer' ? 25 : 100);
            // What was sown in a dry summer bears little however late it is brought in.
            if (season > 1) expect(service.harvestPercent('summer')).toBe(seen.has('dry-summer') ? 25 : 100);
            expect(service.harvestPercent('autumn')).toBe(100);
          }
        expect(seen.size).toBeLessThanOrEqual(1);
        if (year < 3) expect(seen.size).toBe(0);
        if (year === 3) expect(seen.size).toBe(1);
      }
    }
  });

  it('tells nothing of a summer before it begins', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const { sim, service } = start(seed);
      // To the spring of year 3: the last summer was a usual one, whatever comes.
      for (let i = 0; i < 17; i++) sim.step();
      expect(service.harvestPercent('summer')).toBe(100);
    }
  });

  it('switched off, they never come and the state hash is as if there were none', () => {
    const { sim, now } = start(5, { firstYear: 0 });
    const bare = new Simulation({
      seed: 5,
      modules: [timeModule],
      config: [{ time: { ticksPerDay: 1, daysPerSeason: 2 } }],
    });
    for (let i = 0; i < 80; i++) {
      sim.step();
      bare.step();
      expect(now()).toBeNull();
    }
    expect(sim.hash()).toBe(bare.hash());
  });
});
