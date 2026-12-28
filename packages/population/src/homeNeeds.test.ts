import { instantNetworkModule } from '@game/production';
import { defineModule, Simulation, type DeepPartial } from '@game/sim';
import { seasonsModule } from '@game/seasons';
import { timeModule } from '@game/time';
import { worldModule } from '@game/world';
import { describe, expect, it } from 'vitest';
import { limitsNow, NO_HOME_NEEDS, townBeds } from './homeNeeds';
import {
  populationModule,
  type PopulationConfig,
  type PopulationSnapshot,
  type PopulationState,
} from './population';

const DAY = 10;
/** Stands in for the eras and the charter: says that a milestone is reached. */
const milestones = defineModule({
  id: 'testMilestones',
  needs: [],
  defaults: {},
  init: () => ({}),
  hash: () => undefined,
  commands: {
    'test/milestone': (_s, d, ctx) => ctx.emit('unlocks/milestone', d as { name: string }),
  },
});
const NEEDS = {
  limits: [8, 20],
  limitsAfter: [],
  clothedPercent: [],
  goods: [{ good: 'bricks', per: 'home' as const, amount: [0, 1], days: 4 }],
  ahead: 1,
  falls: true,
  graceDays: 2,
  fallEveryDays: 2,
  restorePercent: 50,
};

/** An HQ for 8, homes for 4 (level 1) or 8 (level 2), and no winter. `width`: a network every so many columns. */
function town(population: DeepPartial<PopulationConfig> = {}, stock: Record<string, number> = {}, width = 0) {
  const sim = new Simulation({
    seed: 1,
    modules: [timeModule, seasonsModule, worldModule, instantNetworkModule, populationModule, milestones],
    config: [
      {
        time: { ticksPerDay: DAY, daysPerSeason: 100, seasons: ['spring'] },
        world: { widthChunks: 1, heightChunks: 1, generator: 'flat' },
        instantNetwork: {
          networkWidth: width,
          startStock: Object.entries(stock).map(([good, amount]) => ({ good, amount })),
        },
        population: {
          refreshTicks: 1,
          winterNeeds: false,
          start: { settlers: 8, quarters: 8, clothed: true },
          levels: [
            { capacity: 4, firewoodPerDay: 0, upgradeCost: [] },
            { capacity: 8, firewoodPerDay: 0, upgradeCost: [{ good: 'planks', amount: 3 }] },
          ],
          growthFlatPermille: 2000,
          growthPerSettlerPermille: 0,
          reputation: { lossPoints: 100, minTown: 1, healDays: 10 },
          homeNeeds: NEEDS,
          ...population,
        },
      },
    ],
  });
  const run = (type: string, data: unknown) => {
    sim.enqueue({ tick: sim.tick, player: 0, type, data });
    sim.step();
  };
  run('population/found', { col: 5, row: 5 });
  return {
    sim,
    run,
    days: (n: number) => {
      for (let i = 0; i < n * DAY; i++) sim.step();
    },
    house: (col: number, row: number) => run('population/placeHouse', { col, row }),
    upgrade: (id: number) => run('population/upgradeHouse', { id }),
    add: (good: string, amount: number) => run('network/addStock', { network: 0, good, amount }),
    state: () => sim.stateOf<PopulationState>('population'),
    snap: () => sim.snapshot().modules['population'] as PopulationSnapshot,
    pop: (n = 0) => sim.stateOf<PopulationState>('population').nets.get(n)!.pop,
  };
}
const level = (t: ReturnType<typeof town>, h: number) => t.state().houseLevel[h];

describe('limits on plain homes', () => {
  it('counts lower levels together, and says which limit binds', () => {
    expect(townBeds([40, 0, 0], [50, 120])).toEqual({ beds: 40, usable: 40, limitedBy: -1 });
    expect(townBeds([76, 10, 0], [50, 120])).toEqual({ beds: 86, usable: 60, limitedBy: 0 });
    expect(townBeds([76, 100, 32], [50, 120])).toEqual({ beds: 208, usable: 152, limitedBy: 1 });
    expect(townBeds([76, 100], [])).toEqual({ beds: 176, usable: 176, limitedBy: -1 });
  });

  it('leaves beds past the limit empty until a home is better', () => {
    const t = town({}, { planks: 3, bricks: 50 });
    t.house(10, 5);
    t.house(15, 5);
    t.days(6);
    // Sixteen beds, but the HQ's eight already fill the limit.
    expect(t.pop()).toBe(8);
    expect(t.snap().homes).toMatchObject({ beds: 16, usable: 8, limitedBy: 0, limit: 8, settlers: 8 });
    t.upgrade(1);
    t.days(8);
    expect(level(t, 1)).toBe(1);
    expect(t.pop()).toBe(16);
    // The better home fills, the plain one stays empty.
    expect(t.state().houseResidents.slice(0, 3)).toEqual([8, 8, 0]);
  });

  it('counts all the player’s networks together', () => {
    const t = town({}, {}, 30);
    t.house(50, 5);
    t.days(6);
    expect(t.pop(0) + (t.state().nets.get(1)?.pop ?? 0)).toBe(8);
  });

  it('people only better homes made room for go when those are torn down', () => {
    const t = town({}, { planks: 3, bricks: 50 });
    for (const col of [10, 15, 20]) t.house(col, 5);
    t.upgrade(1);
    t.days(8);
    expect(t.pop()).toBe(16);
    t.run('population/removeHouse', { id: 1 });
    t.days(1);
    // Sixteen beds are left, for eight.
    expect(t.pop()).toBe(8);
    expect(t.snap().reputation!.percent).toBeLessThan(100);
  });
});

describe('limits that rise with a milestone', () => {
  const RISING = { ...NEEDS, limitsAfter: [{ milestone: 'rank-big', limits: [12] }] };
  const reach = (t: ReturnType<typeof town>, name: string) => t.run('test/milestone', { name });

  it('are only those listed, the last one reached, and never on a level without a limit', () => {
    const cfg = {
      ...NO_HOME_NEEDS,
      limits: [50, 120],
      limitsAfter: [
        { milestone: 'a', limits: [65, 0, 300] },
        { milestone: 'b', limits: [0, 150] },
        { milestone: 'c', limits: [80] },
      ],
    };
    expect(limitsNow(cfg, [])).toEqual([50, 120]);
    expect(limitsNow(cfg, ['a'])).toEqual([65, 120]);
    expect(limitsNow(cfg, ['a', 'b'])).toEqual([65, 150]);
    expect(limitsNow(cfg, ['a', 'b', 'c'])).toEqual([80, 150]);
    expect(limitsNow({ ...cfg, limits: [] }, ['a'])).toEqual([]);
    expect(cfg.limits).toEqual([50, 120]);
  });

  it('let more people in once it is reached, and not before', () => {
    const t = town({ homeNeeds: RISING });
    t.house(10, 5);
    t.house(15, 5);
    reach(t, 'rank-other');
    t.days(6);
    expect(t.pop()).toBe(8);
    expect(t.snap().homes).toMatchObject({ usable: 8, limit: 8, limits: [8, 20] });
    expect(t.state().milestones).toEqual([]);
    reach(t, 'rank-big');
    t.days(6);
    expect(t.pop()).toBe(12);
    expect(t.snap().homes).toMatchObject({ beds: 16, usable: 12, limitedBy: 0, limit: 12, limits: [12, 20] });
  });

  it('leave the limit of better homes as it is', () => {
    const t = town({ homeNeeds: RISING }, { planks: 6, bricks: 100 });
    for (const col of [10, 15, 20, 25]) t.house(col, 5);
    reach(t, 'rank-big');
    t.upgrade(1);
    t.upgrade(2);
    t.days(20);
    // 16 plain beds count as 12, and with 16 better ones the next limit binds.
    expect(t.pop()).toBe(20);
    expect(t.snap().homes).toMatchObject({ beds: 32, usable: 20, limitedBy: 1, limit: 20 });
  });

  it('change nothing without the rule', () => {
    const t = town();
    t.house(10, 5);
    reach(t, 'rank-big');
    t.days(6);
    expect(t.pop()).toBe(8);
    expect(t.state().milestones).toEqual([]);
  });

  it('refuse a limit without a milestone, and broken numbers', () => {
    const bad = (milestone: string, limit: number) => () =>
      town({ homeNeeds: { ...NEEDS, limitsAfter: [{ milestone, limits: [limit] }] } });
    expect(bad('', 12)).toThrow(/milestone/);
    expect(bad('rank-big', 1.5)).toThrow(/whole numbers/);
  });
});

describe('homes that go without', () => {
  it('use up their goods at the pace of their level', () => {
    const t = town({}, { planks: 3, bricks: 50 });
    t.house(10, 5);
    t.upgrade(1);
    t.days(41);
    const net = t.sim.stateOf<{ stock: unknown }>('instantNetwork');
    expect(net).toBeDefined();
    expect(level(t, 1)).toBe(1);
    expect(t.snap().houses[1]!.needs).toEqual([
      { good: 'bricks', uses: { amount: 1, days: 4, stock: 1 }, missing: false },
    ]);
    expect(t.snap().homes).toMatchObject({ wanting: 0, missing: [] });
  });

  it('fall a level after the grace days, and people without a bed leave', () => {
    const t = town({}, { planks: 3 });
    t.house(10, 5);
    t.upgrade(1);
    // Four days on what the builders left, less while nobody lived there.
    let days = 0;
    while (t.snap().homes!.wanting === 0 && days++ < 20) t.days(1);
    expect(t.snap().houses[1]).toMatchObject({ level: 1, fallsIn: 2 });
    expect(t.snap().homes).toMatchObject({ wanting: 1, missing: ['bricks'], fallsIn: 2 });
    const before = t.pop();
    expect(before).toBeGreaterThan(8);
    t.days(1);
    expect(t.snap().houses[1]!.fallsIn).toBe(1);
    // Nobody new comes to a town whose homes go without.
    expect(t.pop()).toBe(before);
    t.days(1);
    expect(level(t, 1)).toBe(0);
    expect(t.pop()).toBe(8);
    expect(t.state().leftTotal).toBe(before - 8);
    const reputation = t.snap().reputation!;
    expect(reputation.homes).toBe(before - 8);
    expect(reputation.percent).toBeLessThan(60);
  });

  it('goods in time save the home', () => {
    const t = town({}, { planks: 3 });
    t.house(10, 5);
    t.upgrade(1);
    let days = 0;
    while (t.snap().homes!.wanting === 0 && days++ < 20) t.days(1);
    t.add('bricks', 20);
    t.days(10);
    expect(level(t, 1)).toBe(1);
    expect(t.snap().homes!.wanting).toBe(0);
  });

  it('fall one at a time, and restoring one costs half, rounded up', () => {
    const t = town({ homeNeeds: { ...NEEDS, limits: [] } }, { planks: 6 });
    t.house(10, 5);
    t.house(15, 5);
    t.upgrade(1);
    t.upgrade(2);
    const at: number[] = [];
    let up = 2;
    for (let d = 0; d < 40; d++) {
      t.days(1);
      const now = [1, 2].filter((h) => level(t, h) === 1).length;
      if (now < up) at.push(d);
      up = now;
    }
    expect(at).toHaveLength(2);
    expect(at[1]! - at[0]!).toBeGreaterThanOrEqual(2);
    expect(t.snap().houses[1]!.restoreCost).toEqual([{ good: 'planks', amount: 2 }]);
    t.add('planks', 2);
    t.upgrade(1);
    t.days(1);
    expect(level(t, 1)).toBe(1);
  });

  it('falling twice costs more than once', () => {
    const lost = (falls: number) => {
      const t = town({}, { planks: 3 });
      t.house(10, 5);
      t.upgrade(1);
      for (let i = 0; i < falls; i++) {
        if (i > 0) {
          t.add('planks', 2);
          t.upgrade(1);
        }
        for (let d = 0; d < 20 && level(t, 1) === 1; d++) t.days(1);
      }
      return t.state().leftTotal;
    };
    expect(lost(2)).toBeGreaterThan(lost(1));
  });

  it('tearing down a home that goes without does not spare the town', () => {
    const t = town({ homeNeeds: { ...NEEDS, limits: [] } }, { planks: 3 });
    t.house(10, 5);
    t.upgrade(1);
    let days = 0;
    while (t.snap().homes!.wanting === 0 && days++ < 20) t.days(1);
    const before = t.pop();
    t.run('population/removeHouse', { id: 1 });
    expect(t.pop()).toBe(8);
    expect(t.snap().reputation!.homes).toBe(before - 8);
  });

  it('those who leave move to another network with room, if the town has a place for them', () => {
    const t = town({ homeNeeds: { ...NEEDS, limits: [] }, growthFlatPermille: 0 }, { planks: 3 }, 30);
    t.house(10, 5);
    t.upgrade(1);
    const pool = t.state().nets.get(0)!;
    pool.pop = 16;
    t.house(50, 5);
    t.house(55, 5);
    t.days(10);
    expect(level(t, 1)).toBe(0);
    const other = t.state().nets.get(1)!;
    expect(t.pop()).toBe(12);
    expect(other.pop + other.incoming).toBe(4);
    expect(t.state().leftTotal).toBe(0);
  });

  it('when clothes run short the unclothed go first, so the shortage shrinks', () => {
    const t = town(
      {
        homeNeeds: { ...NEEDS, limits: [], goods: [], clothedPercent: [0, 75] },
        clothingWearDays: 100_000,
        growthFlatPermille: 0,
      },
      { planks: 9 },
    );
    for (const [i, col] of [10, 15, 20].entries()) {
      t.house(col, 5);
      t.upgrade(i + 1);
    }
    Object.assign(t.state().nets.get(0)!, { pop: 32, clothed: 22 });
    t.days(1);
    expect(t.snap().houses[1]!.needs).toEqual([
      { good: 'cloth', clothed: { percent: 68, need: 75 }, missing: true },
    ]);
    t.days(20);
    // One home fell: 22 of 28 are clothed, which is enough.
    expect(t.pop()).toBe(28);
    expect([1, 2, 3].map((h) => level(t, h))).toEqual([1, 1, 0]);
  });

  describe('newcomers', () => {
    const clothes = {
      homeNeeds: { ...NEEDS, limits: [], goods: [], clothedPercent: [0, 75] },
      clothingWearDays: 100_000,
    };
    const grown = (extra: DeepPartial<PopulationConfig> = {}, width = 0) => {
      const t = town({ ...clothes, ...extra }, { planks: 3 }, width);
      for (const col of [10, 15, 20]) t.house(col, 5);
      t.upgrade(1);
      return t;
    };

    it('come only while enough people stay clothed for the better homes', () => {
      const t = grown();
      t.days(12);
      // Eight sets of clothes are three quarters of ten people's.
      expect(t.pop()).toBe(10);
      expect(level(t, 1)).toBe(1);
      expect(t.snap().homes).toMatchObject({ wanting: 0, clothesWait: true });
      expect(t.snap().networks[0]!.clothesWait).toEqual({ percent: 80, need: 75 });
      t.add('cloth', 4);
      t.days(12);
      expect(t.pop()).toBe(16);
      t.add('cloth', 50);
      t.days(20);
      expect(t.pop()).toBe(24);
      expect(t.snap().homes!.clothesWait).toBeUndefined();
    });

    it('come freely when they bring clothes, or when no home asks for them', () => {
      const clothed = grown({ arrivalsClothed: true });
      clothed.days(20);
      expect(clothed.pop()).toBe(24);
      const plain = town(clothes);
      for (const col of [10, 15]) plain.house(col, 5);
      plain.days(12);
      expect(plain.pop()).toBe(16);
    });

    it('go to another network when only this one waits for clothes', () => {
      const t = grown({}, 30);
      t.house(50, 5);
      t.days(30);
      expect(t.pop(0)).toBe(10);
      const other = t.state().nets.get(1)!;
      expect(other.pop + other.incoming).toBe(4);
    });
  });

  it('is off without a word in the config, and leaves no state', () => {
    const t = town({ homeNeeds: { ...NEEDS, limits: [], goods: [] } }, { planks: 3 });
    t.house(10, 5);
    t.upgrade(1);
    t.days(20);
    expect(t.pop()).toBe(16);
    expect(t.state().needs).toBeUndefined();
    expect(t.snap().homes).toBeUndefined();
  });
});
