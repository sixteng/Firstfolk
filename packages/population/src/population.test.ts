import {
  instantNetworkModule,
  type InstantNetworkState,
  type NetworkService,
  type WorkforceService,
} from '@game/production';
import { defineModule, Simulation, type DeepPartial, type Services } from '@game/sim';
import { seasonsModule } from '@game/seasons';
import { timeModule } from '@game/time';
import { worldModule } from '@game/world';
import { describe, expect, it } from 'vitest';
import {
  populationModule,
  type PopulationConfig,
  type PopulationSnapshot,
  type PopulationState,
} from './population';

/** Stands in for production and logistics: reaches Workforce and sends depot events, like they would. */
const probe = defineModule<
  {
    homes: Services['homes'];
    workforce: WorkforceService;
    network: NetworkService;
    porters: Map<number, number>;
    lent: { to: number; from: number }[];
    left: { site: number; count: number }[];
  },
  object
>({
  id: 'probe',
  needs: ['network', 'workforce', 'homes'],
  defaults: {},
  init: (ctx) => ({
    homes: ctx.service('homes'),
    workforce: ctx.service('workforce'),
    network: ctx.service('network'),
    porters: new Map(),
    lent: [],
    left: [],
  }),
  commands: {
    'probe/bunks'(_s, d, ctx) {
      const { site, bunks, col, row, first, urgent } = d as {
        site: number;
        bunks: number;
        col?: number;
        row?: number;
        first?: boolean;
        urgent?: boolean;
      };
      ctx.emit('workforce/depotBunks', {
        site,
        bunks,
        ...(col !== undefined && row !== undefined ? { col, row } : {}),
        ...(first ? { first } : {}),
        ...(urgent ? { urgent } : {}),
      });
    },
    'probe/hungry'(_s, d, ctx) {
      const { site, hungry } = d as { site: number; hungry: boolean };
      ctx.emit('workforce/hungry', { site, hungry });
    },
  },
  on: {
    'workforce/porters'(s, { site, porters }) {
      s.porters.set(site, porters);
    },
    'workforce/lent'(s, { lent }) {
      s.lent = lent;
    },
    'workforce/leave'(s, d) {
      s.left.push(d);
    },
  },
  hash: () => {},
});

const TICKS_PER_DAY = 10;
/** Days 0-1 spring, 2-3 winter, then the next year. */
const WINTER_START = 2 * TICKS_PER_DAY;

interface Setup {
  population?: DeepPartial<PopulationConfig>;
  stock?: { good: string; amount: number }[];
  networkWidth?: number;
  /** The first year with a hard winter; none when left out. */
  hardFrom?: number;
}

function makeSim({ population = {}, stock = [], networkWidth = 0, hardFrom = 0 }: Setup = {}) {
  const sim = new Simulation({
    seed: 1,
    modules: [timeModule, seasonsModule, worldModule, instantNetworkModule, populationModule, probe],
    config: [
      {
        time: { ticksPerDay: TICKS_PER_DAY, daysPerSeason: 2, seasons: ['spring', 'winter'] },
        seasons: { firstYear: hardFrom, drySummer: { chance: 0 } },
        world: { widthChunks: 1, heightChunks: 1, generator: 'flat' },
        instantNetwork: { networkWidth, startStock: stock },
        population: {
          refreshTicks: 1,
          growthFlatPermille: 0,
          growthPerSettlerPermille: 0,
          ...population,
        },
      },
    ],
  });
  const run = (type: string, data: unknown) => {
    sim.enqueue({ tick: sim.tick, player: 0, type, data });
    sim.step();
  };
  const steps = (n: number) => {
    for (let i = 0; i < n; i++) sim.step();
  };
  const until = (tick: number) => {
    while (sim.tick < tick) sim.step();
  };
  const state = () => sim.stateOf<PopulationState>('population');
  const pool = (n = 0) => state().nets.get(n)!;
  const { workforce, network, left } = sim.stateOf<{
    workforce: WorkforceService;
    network: NetworkService;
    left: { site: number; count: number }[];
  }>('probe');
  /** A workplace's site, registered with the network like production does. */
  const site = (col: number, row: number) => network.addSite(col, row);
  /** A workplace on the HQ's tile in the winter tests. */
  const home = site(5, 5);
  return { sim, run, steps, until, state, pool, workforce, site, home, left };
}

describe('population pool', () => {
  it('founding brings the first settlers, and workplaces claim from the free pool', () => {
    const t = makeSim({ population: { start: { settlers: 8, quarters: 10, clothed: true } } });
    t.run('population/found', { col: 5, row: 5 });
    expect(t.pool().pop).toBe(8);
    expect(t.pool().clothed).toBe(8);
    expect(t.pool().capacity).toBe(10);

    const [a, b, c] = [t.site(1, 1), t.site(2, 2), t.site(3, 3)];
    expect(t.workforce.claim(a, 5)).toBe(5);
    expect(t.workforce.claim(b, 5)).toBe(3);
    expect(t.workforce.claim(c, 1)).toBe(0);
    t.workforce.release(a, 2);
    expect(t.workforce.claim(c, 4)).toBe(2);
    expect(t.pool().employed).toBe(8);

    // A site nobody works at any more is forgotten, as a removed building's would be.
    t.workforce.release(a, 3);
    expect(t.state().sites.has(a)).toBe(false);
    expect(t.state().sites.has(b)).toBe(true);
    expect(t.pool().employed).toBe(5);
  });

  it('keeps the next free settlers for a site that asked for them first', () => {
    const t = makeSim({ population: { start: { settlers: 8, quarters: 10, clothed: true } } });
    t.run('population/found', { col: 5, row: 5 });
    const [work, party, other] = [t.site(1, 1), t.site(2, 2), t.site(3, 3)];
    expect(t.workforce.claim(work, 7)).toBe(7);
    expect(t.workforce.claim(party, 4, true)).toBe(1);
    t.workforce.release(work, 4);
    // Three are still promised to the party: one is left for anyone.
    expect(t.workforce.claim(other, 4)).toBe(1);
    expect(t.workforce.claim(party, 3, true)).toBe(3);
    t.workforce.release(work, 1);
    expect(t.workforce.claim(other, 1)).toBe(1);
    // Called off: nothing is kept any more.
    expect(t.workforce.claim(party, 2, true)).toBe(0);
    t.workforce.release(party, 4);
    expect(t.workforce.claim(other, 4)).toBe(4);
  });

  it('gives the next free settler to the site that began waiting first, or is marked First', () => {
    const next = (marked?: 'party' | 'barracks') => {
      const t = makeSim({ population: { start: { settlers: 8, quarters: 10, clothed: true } } });
      t.run('population/found', { col: 5, row: 5 });
      // The site with the lower id is the one that starts later.
      const [work, barracks, party] = [t.site(1, 1), t.site(2, 2), t.site(3, 3)];
      const { network } = t.sim.stateOf<{ network: NetworkService }>('probe');
      network.isFirst = (site) => site === { party, barracks, none: -1 }[marked ?? 'none'];
      expect(t.workforce.claim(work, 8)).toBe(8);
      expect(t.workforce.claim(party, 1, true)).toBe(0);
      t.steps(1);
      expect(t.workforce.claim(barracks, 1, true)).toBe(0);
      t.steps(1);
      t.workforce.release(work, 1);
      // Whoever asks first now, only one of them gets it.
      const got = {
        barracks: t.workforce.claim(barracks, 1, true),
        party: t.workforce.claim(party, 1, true),
      };
      t.workforce.release(work, 1);
      // The other one is next.
      const later = got.party ? t.workforce.claim(barracks, 1, true) : t.workforce.claim(party, 1, true);
      return { ...got, later };
    };
    expect(next()).toEqual({ barracks: 0, party: 1, later: 1 });
    expect(next('party')).toEqual({ barracks: 0, party: 1, later: 1 });
    expect(next('barracks')).toEqual({ barracks: 1, party: 0, later: 1 });
  });

  it('a removed house no longer counts as a home', () => {
    const t = makeSim({ population: { start: { settlers: 4, quarters: 4, clothed: true } } });
    t.run('population/found', { col: 5, row: 5 });
    t.run('population/placeHouse', { col: 9, row: 5 });
    const capacity = t.pool().capacity;
    expect(capacity).toBeGreaterThan(4);
    const house = t.state().houseCol.findIndex((c, h) => c === 9 && t.state().houseRow[h] === 5);
    t.run('population/removeHouse', { id: house });
    expect(t.pool().capacity).toBe(4);
  });

  it('grows while there is free housing, and stops when homes are full', () => {
    const t = makeSim({
      population: {
        start: { settlers: 4, quarters: 4, clothed: true },
        growthFlatPermille: 1000,
        winterNeeds: false,
      },
    });
    t.run('population/found', { col: 5, row: 5 });
    t.steps(3 * TICKS_PER_DAY);
    expect(t.pool().pop).toBe(4);

    t.run('population/placeHouse', { col: 6, row: 5 });
    t.steps(3 * TICKS_PER_DAY);
    expect(t.pool().pop).toBe(7);
    t.steps(10 * TICKS_PER_DAY);
    expect(t.pool().pop).toBe(10);
  });

  it('upgrades a house in place once its goods arrive', () => {
    const t = makeSim({
      population: {
        start: { settlers: 1, quarters: 1, clothed: true },
        levels: [
          { capacity: 5, firewoodPerDay: 100, upgradeCost: [] },
          { capacity: 8, firewoodPerDay: 100, upgradeCost: [{ good: 'planks', amount: 2 }] },
        ],
      },
      stock: [{ good: 'planks', amount: 2 }],
    });
    t.run('population/placeHouse', { col: 1, row: 1 });
    t.run('population/upgradeHouse', { id: 0 });
    t.steps(2);
    expect(t.state().houseLevel[0]).toBe(1);
    expect(t.pool().capacity).toBe(8);
  });
});

describe('cancelling a house upgrade', () => {
  it('puts the goods that came out as a pile and stops asking for the rest', () => {
    const t = makeSim({
      population: {
        start: { settlers: 1, quarters: 1, clothed: true },
        levels: [
          { capacity: 5, firewoodPerDay: 100, upgradeCost: [] },
          { capacity: 8, firewoodPerDay: 100, upgradeCost: [{ good: 'planks', amount: 3 }] },
        ],
      },
      stock: [{ good: 'planks', amount: 1 }],
    });
    t.run('population/placeHouse', { col: 1, row: 1 });
    t.run('population/upgradeHouse', { id: 0 });
    t.steps(2);
    expect(t.state().upgradeNeed[0]).toEqual([2]);
    t.run('population/cancelHouseUpgrade', { id: 0 });
    expect(t.state().upgradeNeed[0]).toEqual([]);
    expect(t.state().houseLevel[0]).toBe(0);
    const net = t.sim.stateOf<InstantNetworkState>('instantNetwork');
    const site = t.state().houseSite[0]!;
    const open = net.reqSite.reduce(
      (a, s, i) => a + (s === site && net.reqGood[i] === 'planks' ? net.reqAmount[i]! : 0),
      0,
    );
    expect(open).toBe(0);
    const piled = net.offerSite.reduce(
      (a, s, i) => a + (s === site && net.offerGood[i] === 'planks' ? net.offerAmount[i]! : 0),
      0,
    );
    expect(piled).toBe(1);
  });
});

describe('commuting', () => {
  it('costs efficiency with distance from the nearest home', () => {
    const t = makeSim({ population: { commuteFreeTiles: 2, commuteLossPerTile: 5, commuteMaxLoss: 30 } });
    t.run('population/found', { col: 10, row: 10 });
    expect(t.workforce.efficiency(t.site(12, 10), 12, 10)).toBe(100);
    expect(t.workforce.efficiency(t.site(15, 10), 15, 10)).toBe(85);
    const far = t.site(40, 10);
    expect(t.workforce.efficiency(far, 40, 10)).toBe(70);
    t.run('population/placeHouse', { col: 39, row: 10 });
    expect(t.workforce.efficiency(far, 40, 10)).toBe(100);
  });
});

describe('winter', () => {
  const warm = { col: 5, row: 5 };

  it('homes with firewood stay warm: no penalty, growth goes on', () => {
    const t = makeSim({
      population: {
        start: { settlers: 4, quarters: 10, clothed: true },
        growthFlatPermille: 1000,
        arrivalsClothed: true,
      },
      stock: [{ good: 'firewood', amount: 100 }],
    });
    t.run('population/found', warm);
    t.until(WINTER_START + 2 * TICKS_PER_DAY - 1);
    expect(t.pool().shortHouses).toBe(0);
    expect(t.pool().penalty).toBe(0);
    expect(t.pool().pop).toBeGreaterThan(4);
  });

  it('without firewood, growth stops and work slows step by step, but never past the floor', () => {
    const t = makeSim({
      population: {
        start: { settlers: 4, quarters: 10, clothed: true },
        growthFlatPermille: 1000,
        arrivalsClothed: true,
        firewoodBuffer: 0,
        clothingFirewoodSaving: 0,
        penaltySteps: [
          { days: 1, percent: 10 },
          { days: 2, percent: 30 },
          { days: 3, percent: 80 },
        ],
        maxPenaltyPercent: 50,
      },
    });
    t.run('population/found', warm);
    t.until(WINTER_START + 1);
    const pop = t.pool().pop;
    expect(t.pool().shortHouses).toBe(1);
    expect(t.workforce.efficiency(t.home, 5, 5)).toBe(90);
    t.until(WINTER_START + TICKS_PER_DAY + 1);
    expect(t.workforce.efficiency(t.home, 5, 5)).toBe(70);
    expect(t.pool().pop).toBe(pop);

    // A long winter: the penalty is capped.
    const long = makeSim({
      population: {
        start: { settlers: 4, quarters: 10, clothed: true },
        firewoodBuffer: 0,
        clothingFirewoodSaving: 0,
        penaltySteps: [
          { days: 1, percent: 10 },
          { days: 2, percent: 80 },
        ],
        maxPenaltyPercent: 50,
      },
    });
    long.run('population/found', warm);
    long.until(WINTER_START + TICKS_PER_DAY + 1);
    expect(long.workforce.efficiency(long.home, 5, 5)).toBe(50);
  });

  describe('fuels', () => {
    /** 10 settlers in the quarters burning 3 firewood's worth a day: one coal (300) a day. */
    const fuelSim = (
      stock: { good: string; amount: number }[],
      population: DeepPartial<PopulationConfig> = {},
    ) =>
      makeSim({
        population: {
          start: { settlers: 10, quarters: 10, clothed: true },
          levels: [{ capacity: 10, firewoodPerDay: 300, upgradeCost: [] }],
          clothingFirewoodSaving: 0,
          ...population,
        },
        stock,
      });
    const net = (t: ReturnType<typeof makeSim>) =>
      t.sim.stateOf<{ network: NetworkService }>('probe').network;
    const COAL = 1;

    it('homes burn coal when there is no firewood, and a unit lasts as long as its heat says', () => {
      const t = fuelSim([{ good: 'coal', amount: 50 }]);
      t.run('population/found', warm);
      t.until(WINTER_START + 2 * TICKS_PER_DAY - 1);
      expect(t.pool().shortHouses).toBe(0);
      expect(t.pool().penalty).toBe(0);
      const inHouse = t.state().fuel[COAL]![0]!;
      expect(50 - net(t).stock(0, 'coal') - inHouse).toBe(2);
      expect(t.state().fuel[0]![0]).toBe(0);
    });

    it('prefer firewood while the network has it', () => {
      const t = fuelSim([
        { good: 'firewood', amount: 100 },
        { good: 'coal', amount: 50 },
      ]);
      t.run('population/found', warm);
      t.until(WINTER_START + 2 * TICKS_PER_DAY - 1);
      expect(t.pool().shortHouses).toBe(0);
      expect(net(t).stock(0, 'coal')).toBe(50);
      expect(t.state().fuelOut[COAL]![0]).toBe(0);
    });

    it('fall back to coal when firewood runs out', () => {
      const t = fuelSim([
        { good: 'firewood', amount: 4 },
        { good: 'coal', amount: 50 },
      ]);
      t.run('population/found', warm);
      t.until(WINTER_START + 2 * TICKS_PER_DAY - 1);
      expect(t.pool().shortHouses).toBe(0);
      expect(net(t).stock(0, 'firewood')).toBe(0);
      expect(net(t).stock(0, 'coal')).toBeLessThan(50);
    });

    it('a fuel blocked for homes in a network is not asked for there', () => {
      const t = fuelSim([{ good: 'coal', amount: 50 }]);
      t.run('population/blockFuel', { network: 0, good: 'coal', blocked: true });
      t.run('population/found', warm);
      t.until(WINTER_START + 1);
      expect(t.pool().shortHouses).toBe(1);
      expect(net(t).stock(0, 'coal')).toBe(50);
      expect(t.state().blockedFuel).toEqual(['0:coal']);
      t.run('population/blockFuel', { network: 0, good: 'coal', blocked: false });
      expect(t.state().blockedFuel).toEqual([]);
    });

    it('counts all fuel homes may burn in firewood for the forecast', () => {
      const t = fuelSim([
        { good: 'firewood', amount: 10 },
        { good: 'coal', amount: 2 },
      ]);
      t.run('population/found', warm);
      t.steps(2);
      const have = () => (t.sim.query('population', []) as { firewoodHave: number }[])[0]!.firewoodHave;
      expect(have()).toBe(16);
      t.run('population/blockFuel', { network: 0, good: 'coal', blocked: true });
      expect(have()).toBe(10);
    });

    it('checks its fuel list', () => {
      expect(() => makeSim({ population: { fuels: [] } })).toThrow(/at least one/);
      expect(() =>
        makeSim({
          population: {
            fuels: [
              { good: 'coal', heat: 300 },
              { good: 'coal', heat: 200 },
            ],
          },
        }),
      ).toThrow(/twice/);
      expect(() => makeSim({ population: { fuels: [{ good: 'coal', heat: 0 }] } })).toThrow(/heat/);
    });
  });

  describe('a hard winter', () => {
    /** 10 settlers burning 3 firewood a day in a usual winter; winters last 4 days. */
    const burnt = (hardFrom: number, amount: number) => {
      const t = makeSim({
        population: {
          start: { settlers: 10, quarters: 10, clothed: true },
          levels: [{ capacity: 10, firewoodPerDay: 300, upgradeCost: [] }],
          clothingFirewoodSaving: 0,
        },
        stock: [{ good: 'firewood', amount }],
        hardFrom,
      });
      t.run('population/found', warm);
      const net = t.sim.stateOf<{ network: NetworkService }>('probe').network;
      const left = () => net.stock(0, 'firewood') + t.state().fuel[0]![0]!;
      const forecast = () =>
        (t.sim.query('population', []) as { firewoodPerWinterDay: number }[])[0]!.firewoodPerWinterDay;
      return { t, left, forecast };
    };

    it('burns four times as much from its second dawn, and full stores keep homes warm', () => {
      const { t, left } = burnt(1, 100);
      t.until(WINTER_START + 1);
      expect(left()).toBe(97);
      t.until(WINTER_START + TICKS_PER_DAY + 1);
      expect(left()).toBe(85);
      expect(t.pool().shortHouses).toBe(0);
      // The next spring: homes keep what they have, and ask for no more than usual.
      t.until(WINTER_START + 2 * TICKS_PER_DAY + 5);
      expect(left()).toBe(85);
    });

    it('gives back open orders above the usual store when it ends, not what lies in a home', () => {
      // Far too little firewood: the home still waits for most of its 16.
      const { t } = burnt(1, 5);
      t.until(WINTER_START + 2 * TICKS_PER_DAY - 1);
      const ordered = () => t.state().fuelOut[0]![0]!;
      expect(ordered() + t.state().fuel[0]![0]!).toBeGreaterThan(4);
      t.until(WINTER_START + 2 * TICKS_PER_DAY + 1);
      expect(ordered()).toBe(4 - t.state().fuel[0]![0]!);

      // One that has more than the usual store keeps it.
      const full = burnt(1, 100).t;
      full.until(WINTER_START + 2 * TICKS_PER_DAY - 1);
      const had = full.state().fuel[0]![0]!;
      expect(had).toBeGreaterThan(4);
      full.until(WINTER_START + 2 * TICKS_PER_DAY + 5);
      expect(full.state().fuel[0]![0]).toBe(had);
    });

    it('leaves homes cold where a usual winter would not', () => {
      const cold = (hardFrom: number) => {
        const { t } = burnt(hardFrom, 8);
        t.until(WINTER_START + TICKS_PER_DAY + 1);
        return t.pool().shortHouses;
      };
      expect(cold(0)).toBe(0);
      expect(cold(1)).toBe(1);
    });

    it('does not show in the forecast before it begins', () => {
      const { t, forecast } = burnt(2, 100);
      const seen = new Set<number>();
      // Through the first winter and the next spring, to the last tick before the hard one.
      while (t.sim.tick < 3 * WINTER_START) {
        t.sim.step();
        if (t.sim.tick > 1) seen.add(forecast());
        expect(t.state().fuelOut[0]![0]! + t.state().fuel[0]![0]!).toBeLessThanOrEqual(4);
      }
      expect(seen).toEqual(new Set([3]));
      t.sim.step();
      expect(forecast()).toBe(12);
    });
  });

  it('homes nobody lives in ask for no fuel', () => {
    const t = makeSim({
      population: { start: { settlers: 4, quarters: 4, clothed: true }, constructHouses: false },
    });
    t.run('population/found', warm);
    t.run('population/placeHouse', { col: 9, row: 5 });
    t.steps(3);
    const at = (h: number) => t.state().fuelOut[0]![h]! + t.state().fuel[0]![h]!;
    const empty = t.state().houseCol.indexOf(9);
    expect(at(1 - empty)).toBeGreaterThan(0);
    expect(at(empty)).toBe(0);
    // Its people are coming at the next dawn: now it does.
    t.pool().incoming = 2;
    t.steps(1);
    expect(at(empty)).toBeGreaterThan(0);
    // They don't after all: the orders go back.
    t.pool().incoming = 0;
    t.steps(1);
    expect(at(empty)).toBe(0);
  });

  it('spring ends the penalty', () => {
    const t = makeSim({
      population: { start: { settlers: 4, quarters: 10, clothed: true }, firewoodBuffer: 0 },
    });
    t.run('population/found', warm);
    t.until(WINTER_START + 2 * TICKS_PER_DAY + 1);
    expect(t.pool().penalty).toBe(0);
    expect(t.pool().coldDays).toBe(0);
  });

  it('unclothed settlers slow down in winter and their homes burn more firewood', () => {
    const run = (clothed: boolean) => {
      const t = makeSim({
        population: {
          start: { settlers: 10, quarters: 10, clothed },
          levels: [{ capacity: 10, firewoodPerDay: 1000, upgradeCost: [] }],
          firewoodBuffer: 100,
          clothingFirewoodSaving: 40,
          coldSlowdownPercent: 20,
        },
        stock: [{ good: 'firewood', amount: 1000 }],
      });
      t.run('population/found', warm);
      t.until(WINTER_START + 1);
      return { firewood: t.state().fuel[0]![0]!, efficiency: t.workforce.efficiency(t.home, 5, 5) };
    };
    const cold = run(false);
    const warmClothes = run(true);
    expect(cold.efficiency).toBe(80);
    expect(warmClothes.efficiency).toBe(100);
    expect(100 - cold.firewood).toBe(10);
    expect(100 - warmClothes.firewood).toBe(6);
  });

  it('clothes wear out and are replaced from the network', () => {
    const t = makeSim({
      population: {
        start: { settlers: 10, quarters: 10, clothed: true },
        clothingWearDays: 2,
        winterNeeds: false,
      },
    });
    t.run('population/found', warm);
    t.steps(2 * TICKS_PER_DAY);
    expect(t.pool().clothed).toBeLessThan(10);

    const u = makeSim({
      population: {
        start: { settlers: 10, quarters: 10, clothed: false },
        winterNeeds: false,
        clothingBuffer: 20,
      },
      stock: [{ good: 'cloth', amount: 6 }],
    });
    u.run('population/found', warm);
    u.steps(TICKS_PER_DAY);
    expect(u.pool().clothed).toBe(6);
  });
});

describe('migration', () => {
  it('walks free settlers to a network with free homes, taking time', () => {
    const t = makeSim({
      networkWidth: 30,
      population: { start: { settlers: 10, quarters: 10, clothed: true }, migrationTicksPerTile: 1 },
    });
    t.run('population/found', { col: 10, row: 0 });
    t.run('population/placeHouse', { col: 50, row: 0 });
    t.run('population/migrate', { from: 0, to: 1, count: 20 });
    expect(t.pool(0).pop).toBe(4);
    expect(t.pool(1).incoming).toBe(6);
    expect(t.pool(1).pop).toBe(0);
    t.steps(140);
    expect(t.pool(1).pop).toBe(6);
    expect(t.pool(1).incoming).toBe(0);
  });

  it('walks settlers to an outpost with only a depot, where they fill its bunks', () => {
    const t = makeSim({
      networkWidth: 30,
      population: { start: { settlers: 10, quarters: 10, clothed: true }, migrationTicksPerTile: 1 },
    });
    t.run('population/found', { col: 10, row: 0 });
    const depot = t.site(50, 0);
    t.run('probe/bunks', { site: depot, bunks: 2, col: 50, row: 0 });
    t.steps(1);
    expect(t.pool(1).capacity).toBe(2);
    t.run('population/migrate', { from: 0, to: 1, count: 5 });
    expect(t.pool(1).incoming).toBe(2);
    t.steps(140);
    expect(t.pool(1).pop).toBe(2);
    expect(t.pool(1).porters).toBe(2);
  });

  it('is refused when the target has no free homes', () => {
    const t = makeSim({
      networkWidth: 30,
      population: { start: { settlers: 10, quarters: 10, clothed: true } },
    });
    t.run('population/found', { col: 10, row: 0 });
    t.run('population/found', { col: 50, row: 0 });
    t.run('population/migrate', { from: 0, to: 1, count: 5 });
    expect(t.pool(0).pop).toBe(10);
  });
});

describe('growth per player', () => {
  it('is one rate for the whole player, not one per network', () => {
    const t = makeSim({
      networkWidth: 30,
      population: {
        start: { settlers: 10, quarters: 20, clothed: true },
        growthFlatPermille: 500,
        winterNeeds: false,
      },
    });
    t.run('population/found', { col: 10, row: 0 });
    t.run('population/placeHouse', { col: 50, row: 0 });
    t.steps(TICKS_PER_DAY);
    const before = t.pool(0).pop + t.pool(1).pop + t.pool(1).incoming;
    t.steps(4 * TICKS_PER_DAY);
    expect(t.pool(0).pop + t.pool(1).pop + t.pool(1).incoming - before).toBe(2);
    expect(t.state().arrivedTotal).toBeGreaterThanOrEqual(2);
  });

  it('sends newcomers to the network with the most free homes; they walk from the HQ', () => {
    const t = makeSim({
      networkWidth: 30,
      population: {
        start: { settlers: 10, quarters: 10, clothed: true },
        growthFlatPermille: 1000,
        winterNeeds: false,
        migrationTicksPerTile: 1,
      },
    });
    t.run('population/found', { col: 10, row: 0 });
    t.run('population/placeHouse', { col: 50, row: 0 });
    t.steps(TICKS_PER_DAY + 1);
    expect(t.pool(0).pop).toBe(10);
    expect(t.pool(1).incoming + t.pool(1).pop).toBe(1);
    t.steps(8 * TICKS_PER_DAY);
    expect(t.pool(1).pop).toBeGreaterThanOrEqual(3);
  });

  it('brings nobody while only half the settlers are fed', () => {
    const t = makeSim({
      population: {
        start: { settlers: 4, quarters: 10, clothed: true },
        growthFlatPermille: 1000,
        winterNeeds: false,
        leaving: false,
      },
    });
    t.run('population/found', { col: 5, row: 5 });
    const work = t.site(6, 6);
    expect(t.workforce.claim(work, 2)).toBe(2);
    t.run('probe/hungry', { site: work, hungry: true });
    t.steps(3 * TICKS_PER_DAY);
    expect(t.pool().pop).toBe(4);
    t.run('probe/hungry', { site: work, hungry: false });
    t.steps(2 * TICKS_PER_DAY);
    expect(t.pool().pop).toBeGreaterThan(4);
  });

  it('slows with the share of settlers who wait for food, but does not stop', () => {
    const t = makeSim({
      population: {
        start: { settlers: 10, quarters: 30, clothed: true },
        growthFlatPermille: 1000,
        winterNeeds: false,
        leaving: false,
      },
    });
    t.run('population/found', { col: 5, row: 5 });
    const work = t.site(6, 6);
    expect(t.workforce.claim(work, 1)).toBe(1);
    t.run('probe/hungry', { site: work, hungry: true });
    // 9 of 10 fed: 90% maps to 80% growth between 50% (none) and 100% (full).
    const growth = () => (t.sim.snapshot().modules['population'] as PopulationSnapshot).growth!;
    expect(growth()).toMatchObject({
      settlers: 10,
      hungry: 1,
      fedPercent: 90,
      weightPercent: 80,
      perDayPermille: 800,
    });
    t.steps(5 * TICKS_PER_DAY);
    expect(t.pool().pop).toBe(14);
  });

  it('takes its thresholds from config', () => {
    const t = makeSim({
      population: {
        start: { settlers: 10, quarters: 30, clothed: true },
        growthFlatPermille: 1000,
        growthFedFullPercent: 80,
        growthFedZeroPercent: 0,
        winterNeeds: false,
        leaving: false,
      },
    });
    t.run('population/found', { col: 5, row: 5 });
    const work = t.site(6, 6);
    expect(t.workforce.claim(work, 4)).toBe(4);
    t.run('probe/hungry', { site: work, hungry: true });
    // 60% fed of 0..80: 75%.
    t.steps(4 * TICKS_PER_DAY);
    expect(t.pool().pop).toBe(13);
  });
});

describe('eating from the depots', () => {
  const people = { settlers: 10, quarters: 10, clothed: true };
  const food = { depotMeals: true, goods: ['fish', 'bread'], mealDays: 2 };
  const quiet = { start: people, winterNeeds: false };
  const day = (n: number) => n * TICKS_PER_DAY + 1;
  const snap = (t: ReturnType<typeof makeSim>) =>
    t.sim.snapshot().modules['population'] as PopulationSnapshot;

  it('tells who has gone hungry for a whole day from who only just has', () => {
    const t = makeSim({
      population: {
        food,
        start: { settlers: 4, quarters: 10, clothed: true },
        winterNeeds: false,
        leaving: false,
      },
    });
    t.run('population/found', { col: 5, row: 5 });
    const work = t.site(6, 6);
    expect(t.workforce.claim(work, 2)).toBe(2);
    t.workforce.efficiency(work, 6, 6);
    t.run('probe/hungry', { site: work, hungry: true });
    t.steps(TICKS_PER_DAY);
    expect(snap(t).food).toMatchObject({ hungryWorkers: 2, longHungryWorkers: 0 });
    expect(snap(t).food!.hungriest).toBeUndefined();
    t.steps(TICKS_PER_DAY);
    expect(snap(t).food).toMatchObject({ longHungryWorkers: 2, hungriest: { col: 6, row: 6 } });
    t.run('probe/hungry', { site: work, hungry: false });
    t.steps(1);
    expect(snap(t).food).toMatchObject({ hungryWorkers: 0, longHungryWorkers: 0 });
  });

  it('feeds porters and people without a job, first choice first; workplaces feed their own', () => {
    const t = makeSim({
      population: { ...quiet, food },
      stock: [
        { good: 'fish', amount: 3 },
        { good: 'bread', amount: 20 },
      ],
    });
    t.run('population/found', { col: 5, row: 5 });
    const work = t.site(6, 6);
    expect(t.workforce.claim(work, 4)).toBe(4);
    t.workforce.feedsWorkers?.(work);
    const { network: net, homes } = t.sim.stateOf<{ network: NetworkService; homes: Services['homes'] }>(
      'probe',
    );
    t.until(day(2));
    // Six of ten eat here, one unit each two days: 3 a day over two days, less the rest of an odd one.
    expect(net.stock(0, 'fish')).toBe(0);
    // Tomorrow's three meals may be either food; nobody eats logs.
    expect(homes.nextMeals(0, 'fish')).toBe(3);
    expect(homes.nextMeals(0, 'bread')).toBe(3);
    expect(homes.nextMeals(0, 'logs')).toBe(0);
    expect(net.stock(0, 'bread')).toBe(17);
    expect(snap(t).networks.find((n) => n.network === 0)!.food).toMatchObject({ stock: 17, unfed: 0 });
    expect(snap(t).food).toMatchObject({ stock: 17, eaters: 10, days: 3, unfed: 0 });
  });

  it('those the depots have nothing for leave after the grace days, and it costs reputation', () => {
    const t = makeSim({
      population: {
        ...quiet,
        food,
        leaveGraceDays: 2,
        leavePercent: 50,
        reputation: { lossPoints: 100, minTown: 1, healDays: 10 },
      },
    });
    t.run('population/found', { col: 5, row: 5 });
    t.until(day(1));
    expect(t.pool()).toMatchObject({ pop: 10, unfed: 10, unfedDays: 1 });
    expect(snap(t).reputation).toMatchObject({ percent: 100 });
    t.until(day(2));
    expect(t.pool().pop).toBe(5);
    // Half the town left: half the reputation gone.
    expect(snap(t).reputation).toEqual({ percent: 50, cold: 0, hungry: 5, healsInDays: 10 });
  });

  it('a loss fades over the healing days, across seasons, and losses add up', () => {
    const t = makeSim({
      population: { ...quiet, leavePercent: 100, reputation: { lossPoints: 100, minTown: 10, healDays: 5 } },
    });
    t.run('population/found', { col: 5, row: 5 });
    const lose = (count: number) => {
      const work = t.site(6, 6);
      t.workforce.claim(work, count);
      t.run('probe/hungry', { site: work, hungry: true });
      const before = t.state().leftTotal;
      while (t.state().leftTotal === before) t.steps(1);
    };
    const percent = () => snap(t).reputation!.percent;
    lose(2);
    expect(percent()).toBe(80);
    t.steps(TICKS_PER_DAY);
    expect(percent()).toBe(84);
    lose(2);
    // The first has faded for the three grace days more; the second is new.
    const both = percent();
    expect(both).toBeLessThan(80);
    t.steps(5 * TICKS_PER_DAY);
    expect(percent()).toBe(100);
    expect(t.state().losses).toEqual([]);
  });

  it('newcomers wait for a food reserve, and a bad name keeps them away', () => {
    const grown = (bread: number, extra: DeepPartial<PopulationConfig> = {}) => {
      const t = makeSim({
        population: {
          ...quiet,
          start: { settlers: 10, quarters: 40, clothed: true },
          growthFlatPermille: 1000,
          food: { ...food, reserveDays: 5 },
          ...extra,
        },
        stock: [{ good: 'bread', amount: bread }],
      });
      t.run('population/found', { col: 5, row: 5 });
      t.until(day(2));
      return { arrived: t.pool().pop + t.pool().incoming - 10, growth: snap(t).growth! };
    };
    expect(grown(20)).toMatchObject({ arrived: 0, growth: { lowReserve: true, perDayPermille: 0 } });
    expect(grown(200)).toMatchObject({ arrived: 2, growth: { perDayPermille: 1000 } });
  });

  it('hunger slows work in steps, by the workplace’s own hunger when it feeds its people', () => {
    const t = makeSim({
      population: {
        ...quiet,
        leaving: false,
        commuteMaxLoss: 0,
        food: {
          ...food,
          hungerSteps: [
            { days: 1, percent: 30 },
            { days: 3, percent: 100 },
          ],
        },
      },
      stock: [{ good: 'bread', amount: 100 }],
    });
    t.run('population/found', { col: 5, row: 5 });
    const work = t.site(6, 6);
    t.workforce.claim(work, 4);
    t.workforce.feedsWorkers?.(work);
    const speed = () => t.workforce.efficiency(work, 6, 6);
    expect(speed()).toBe(100);
    t.run('probe/hungry', { site: work, hungry: true });
    t.until(day(1));
    expect(speed()).toBe(70);
    t.until(day(3));
    expect(speed()).toBe(0);
    t.run('probe/hungry', { site: work, hungry: false });
    expect(speed()).toBe(100);
  });
});

describe('leaving', () => {
  it('workers of a hungry workplace leave after the grace days, a share a day', () => {
    const t = makeSim({
      population: {
        start: { settlers: 10, quarters: 10, clothed: true },
        winterNeeds: false,
        leaveGraceDays: 3,
        leavePercent: 50,
      },
    });
    t.run('population/found', { col: 5, row: 5 });
    const work = t.site(6, 6);
    expect(t.workforce.claim(work, 8)).toBe(8);
    t.run('probe/hungry', { site: work, hungry: true });
    t.until(3 * TICKS_PER_DAY - 1);
    expect(t.pool().pop).toBe(10);
    t.until(3 * TICKS_PER_DAY + 1);
    // Half of the 8 hungry workers go, taken from that workplace.
    expect(t.pool().pop).toBe(6);
    expect(t.pool().employed).toBe(4);
    expect(t.state().leftTotal).toBe(4);
    expect(t.left).toEqual([{ site: work, count: 4 }]);
  });

  it('move to another network with room and no shortage before leaving the settlement', () => {
    const t = makeSim({
      networkWidth: 30,
      population: {
        start: { settlers: 10, quarters: 10, clothed: true },
        winterNeeds: false,
        leaveGraceDays: 1,
        leavePercent: 100,
        migrationTicksPerTile: 1,
      },
    });
    t.run('population/found', { col: 10, row: 0 });
    t.run('population/placeHouse', { col: 50, row: 0 });
    const work = t.site(11, 0);
    expect(t.workforce.claim(work, 8)).toBe(8);
    t.run('probe/hungry', { site: work, hungry: true });
    t.until(TICKS_PER_DAY + 1);
    // 8 affected; the other network has 6 free homes: 6 move, 2 leave.
    expect(t.pool(1).incoming).toBe(6);
    expect(t.state().leftTotal).toBe(2);
    expect(t.pool(0).pop).toBe(2);
  });

  it('cold homes in winter drive residents away, at least one a day', () => {
    const t = makeSim({
      population: {
        start: { settlers: 10, quarters: 10, clothed: true },
        firewoodBuffer: 0,
        clothingFirewoodSaving: 0,
        leaveGraceDays: 1,
        leavePercent: 5,
        leaveMinPerDay: 1,
      },
    });
    t.run('population/found', { col: 5, row: 5 });
    t.until(WINTER_START + 1);
    expect(t.pool().shortHouses).toBe(1);
    expect(t.pool().pop).toBe(9);
    t.until(WINTER_START + TICKS_PER_DAY + 1);
    expect(t.pool().pop).toBe(8);
    expect(t.state().leftTotal).toBe(2);
  });

  it('cold has its own pace, added to hunger before rounding; left out, it goes at the pace of hunger', () => {
    /** Who left after one day with all 20 in a cold home and `hungry` of them without food. */
    const left = (hungry: number, leavePercent: number, coldLeavePercent?: number) => {
      const t = makeSim({
        population: {
          start: { settlers: 20, quarters: 20, clothed: true },
          firewoodBuffer: 0,
          clothingFirewoodSaving: 0,
          leaveGraceDays: 1,
          leavePercent,
          ...(coldLeavePercent === undefined ? {} : { coldLeavePercent }),
        },
      });
      t.run('population/found', { col: 5, row: 5 });
      if (hungry > 0) {
        t.until(WINTER_START - 2);
        const work = t.site(6, 6);
        t.workforce.claim(work, hungry);
        t.run('probe/hungry', { site: work, hungry: true });
      }
      t.until(WINTER_START + 1);
      return t.state().leftTotal;
    };
    expect(left(0, 5)).toBe(1);
    expect(left(0, 5, 25)).toBe(5);
    expect(left(0, 5, 0)).toBe(1);
    expect(left(0, 5, 100)).toBe(20);
    // All 20 are cold, so the 4 hungry ones among them count once.
    expect(left(4, 50, 25)).toBe(5);
  });

  it('the cold and the hungry add up before rounding, and each counts for its part of the loss', () => {
    const t = makeSim({
      population: {
        start: { settlers: 20, quarters: 10, clothed: true },
        levels: [{ capacity: 10, firewoodPerDay: 1000, upgradeCost: [] }],
        firewoodBuffer: 10,
        clothingFirewoodSaving: 0,
        leaveGraceDays: 1,
        leavePercent: 5,
        coldLeavePercent: 25,
        reputation: { lossPoints: 100, minTown: 1, healDays: 10 },
      },
      // Enough for one of the two homes.
      stock: [{ good: 'firewood', amount: 10 }],
    });
    t.run('population/found', { col: 5, row: 5 });
    t.run('population/placeHouse', { col: 9, row: 5 });
    t.until(WINTER_START - 2);
    const work = t.site(6, 6);
    t.workforce.claim(work, 10);
    t.run('probe/hungry', { site: work, hungry: true });
    t.until(WINTER_START + 1);
    expect(t.pool().shortHouses).toBe(1);
    // 10 cold at 25% and 10 hungry at 5%: 2.5 + 0.5. Apart they would round down to 2.
    expect(t.state().leftTotal).toBe(3);
    expect(t.state().losses).toMatchObject([{ cold: 2, hungry: 1 }]);
  });

  it('can be switched off', () => {
    const t = makeSim({
      population: {
        start: { settlers: 10, quarters: 10, clothed: true },
        firewoodBuffer: 0,
        clothingFirewoodSaving: 0,
        leaveGraceDays: 1,
        leaving: false,
      },
    });
    t.run('population/found', { col: 5, row: 5 });
    t.until(WINTER_START + TICKS_PER_DAY + 1);
    expect(t.pool().pop).toBe(10);
  });
});

describe('porters', () => {
  it('live at their depot and are recruited from the pool', () => {
    const t = makeSim({ population: { start: { settlers: 5, quarters: 5, clothed: true } } });
    t.run('population/found', { col: 1, row: 1 });
    const depot = t.site(2, 2);
    t.run('probe/bunks', { site: depot, bunks: 3 });
    t.steps(1);
    const probe = t.sim.stateOf<{ porters: Map<number, number> }>('probe');
    expect(probe.porters.get(depot)).toBe(3);
    expect(t.pool().porters).toBe(3);
    expect(t.pool().capacity).toBe(8);
    expect(t.workforce.claim(t.site(3, 3), 10)).toBe(2);

    t.run('probe/bunks', { site: depot, bunks: 0 });
    t.steps(1);
    expect(probe.porters.get(depot)).toBe(0);
    expect(t.pool().porters).toBe(0);
  });

  it('keep their floor before workplaces hire: a new depot is never left empty', () => {
    // Regression: a new depot placed next to new workplaces got no porters,
    // because the workplaces hired everyone first. Goods relayed to it sat there.
    const t = makeSim({ population: { start: { settlers: 5, quarters: 5, clothed: true } } });
    t.run('population/found', { col: 1, row: 1 });
    const depot = t.site(2, 2);
    t.run('probe/bunks', { site: depot, bunks: 3 });
    // Same tick as the depot, before population refreshes its porters: two
    // settlers (the floor per depot) stay for its bunks.
    expect(t.workforce.claim(t.site(3, 3), 10)).toBe(3);
    t.steps(1);
    const probe = t.sim.stateOf<{ porters: Map<number, number> }>('probe');
    expect(probe.porters.get(depot)).toBe(2);
  });

  it('fill the HQ first when settlers are short, not the depots built first', () => {
    // Regression (playtest H2): relays built before the HQ's bunks were filled
    // kept their porters while the HQ had 2 of 8.
    const t = makeSim({ population: { start: { settlers: 10, quarters: 10, clothed: true } } });
    t.run('population/found', { col: 1, row: 1 });
    const relays = [t.site(2, 2), t.site(3, 3), t.site(4, 4)];
    for (const site of relays) t.run('probe/bunks', { site, bunks: 4 });
    const hq = t.site(5, 5);
    t.run('probe/bunks', { site: hq, bunks: 8, first: true });
    t.steps(2);
    const probe = t.sim.stateOf<{ porters: Map<number, number> }>('probe');
    // The floor (2 per depot) keeps 8 porters: all go to the HQ, the relays wait.
    expect(t.pool().porters).toBe(8);
    expect(probe.porters.get(hq)).toBe(8);
    for (const site of relays) expect(probe.porters.get(site) ?? 0).toBe(0);
    // Lower the HQ's bunks (the player's stepper): the relays get theirs.
    t.run('probe/bunks', { site: hq, bunks: 2, first: true });
    t.steps(2);
    expect(probe.porters.get(hq)).toBe(2);
    for (const site of relays) expect(probe.porters.get(site)).toBe(2);
  });

  it('move to a depot with nobody in it when the player lowers another depot', () => {
    // The panel of a waiting building site tells the player to do this.
    const t = makeSim({ population: { start: { settlers: 10, quarters: 10, clothed: true } } });
    t.run('population/found', { col: 1, row: 1 });
    expect(t.workforce.claim(t.site(7, 7), 6)).toBe(6);
    const probe = t.sim.stateOf<{ porters: Map<number, number> }>('probe');
    const depots = [t.site(2, 2), t.site(3, 3), t.site(4, 4)];
    for (const site of depots) t.run('probe/bunks', { site, bunks: 2 });
    t.steps(2);
    const got = () => depots.map((site) => probe.porters.get(site) ?? 0);
    expect(got()).toEqual([2, 2, 0]);
    t.run('probe/bunks', { site: depots[0]!, bunks: 1 });
    t.steps(2);
    expect(got()).toEqual([1, 2, 1]);
  });

  it('lend one to a depot that needs it at once, from the last in line with two', () => {
    const t = makeSim({ population: { start: { settlers: 10, quarters: 10, clothed: true } } });
    t.run('population/found', { col: 1, row: 1 });
    expect(t.workforce.claim(t.site(7, 7), 4)).toBe(4);
    const probe = t.sim.stateOf<{ porters: Map<number, number>; lent: unknown[] }>('probe');
    const hq = t.site(2, 2);
    const [a, b, c, e] = [t.site(3, 3), t.site(4, 4), t.site(5, 5), t.site(6, 6)] as const;
    t.run('probe/bunks', { site: hq, bunks: 2, first: true });
    for (const site of [a, b, c, e]) t.run('probe/bunks', { site, bunks: 2 });
    t.steps(2);
    const got = () => [hq, a, b, c, e].map((site) => probe.porters.get(site) ?? 0);
    expect(got()).toEqual([2, 2, 2, 0, 0]);
    const urgent = (site: number, on: boolean) => {
      t.run('probe/bunks', { site, bunks: 2, urgent: on });
      t.steps(2);
    };
    urgent(c, true);
    expect(got()).toEqual([2, 2, 1, 1, 0]);
    expect(probe.lent).toEqual([{ to: c, from: b }]);
    urgent(e, true);
    expect(got()).toEqual([2, 1, 1, 1, 1]);
    // Nobody but the HQ has two left, and it lends none.
    urgent(a, true);
    const last = t.site(8, 8);
    urgent(last, true);
    expect(got()).toEqual([2, 1, 1, 1, 1]);
    expect(probe.lent).toContainEqual({ to: last, from: -1 });
    // Without the marks they go back.
    for (const site of [a, c, e, last]) urgent(site, false);
    expect(got()).toEqual([2, 2, 2, 0, 0]);
    expect(probe.lent).toEqual([]);
  });

  /** Workplaces asking for hands every refresh, as production's buildings do. */
  function staff(t: ReturnType<typeof makeSim>, wants: { site: number; count: number }[], ticks: number) {
    const got = wants.map(() => 0);
    for (let i = 0; i < ticks; i++) {
      wants.forEach((w, k) => {
        if (got[k]! < w.count) got[k]! += t.workforce.claim(w.site, w.count - got[k]!);
      });
      t.steps(1);
    }
    return got;
  }

  it('in a small network, workplaces are staffed and a couple of porters stay', () => {
    // Regression: a second network of 6 settlers put everyone into its depot's
    // 4 bunks, and its buildings never got a worker.
    const t = makeSim({ population: { start: { settlers: 6, quarters: 6, clothed: true } } });
    t.run('population/found', { col: 1, row: 1 });
    const depot = t.site(2, 2);
    t.run('probe/bunks', { site: depot, bunks: 4 });
    t.steps(2);
    expect(t.pool().porters).toBe(3); // nobody wants workers yet: idle hands carry, up to 60 %
    const got = staff(
      t,
      [
        { site: t.site(3, 3), count: 2 },
        { site: t.site(4, 4), count: 1 },
        { site: t.site(5, 6), count: 2 },
      ],
      10,
    );
    expect(got).toEqual([2, 1, 1]);
    expect(t.pool().porters).toBe(2);
    expect(t.pool().employed).toBe(4);
  });

  it('in a larger network, take 40 to 60 percent of the settlers', () => {
    const t = makeSim({ population: { start: { settlers: 40, quarters: 40, clothed: true } } });
    t.run('population/found', { col: 1, row: 1 });
    for (let d = 0; d < 6; d++) t.run('probe/bunks', { site: t.site(10 + d, 2), bunks: 8 });
    t.steps(2);
    // No work to do: porters up to 60 %.
    expect(t.pool().porters).toBe(24);
    // Every workplace wants more than there are: porters step down to 40 %.
    const sites = Array.from({ length: 10 }, (_, k) => ({ site: t.site(20 + k, 5), count: 5 }));
    staff(t, sites, 10);
    expect(t.pool().porters).toBe(16);
    expect(t.pool().employed).toBe(24);
  });
});

describe('determinism', () => {
  it('the same commands give the same hash', () => {
    const play = () => {
      const t = makeSim({
        networkWidth: 50,
        population: { growthFlatPermille: 700, growthPerSettlerPermille: 30, firewoodBuffer: 2 },
        stock: [{ good: 'firewood', amount: 30 }],
      });
      t.run('population/found', { col: 3, row: 3 });
      t.run('population/placeHouse', { col: 60, row: 3 });
      t.run('population/migrate', { from: 0, to: 1, count: 3 });
      const work = t.site(8, 3);
      t.workforce.claim(work, 4);
      t.workforce.efficiency(work, 8, 3);
      t.steps(100);
      return t.sim.hash();
    };
    expect(play()).toBe(play());
  });
});

/** A network whose site membership the test sets, like depots growing over a house. */
const movableNetwork = defineModule<{ network: number[] }, object>({
  id: 'movableNetwork',
  provides: ['network'],
  defaults: {},
  init: () => ({ network: [] }),
  provide: (s) => ({
    network: {
      addSite: () => s.network.push(-1) - 1,
      removeSite: (site) => void (s.network[site] = -1),
      networkOf: (site) => s.network[site] ?? -1,
      stock: () => 0,
      target: () => 0,
      request: () => {},
      offer: () => {},
    } satisfies NetworkService,
  }),
  commands: {
    'test/setNetwork'(s, d) {
      const { site, network } = d as { site: number; network: number };
      s.network[site] = network;
    },
  },
  hash: (s, h) => void s.network.forEach((n) => h.i32(n)),
});

describe('network changes', () => {
  const setup = () => {
    const sim = new Simulation({
      seed: 1,
      modules: [timeModule, seasonsModule, worldModule, movableNetwork, populationModule],
      config: [
        {
          time: { ticksPerDay: TICKS_PER_DAY },
          world: { widthChunks: 1, heightChunks: 1, generator: 'flat' },
          population: {
            refreshTicks: 1,
            growthFlatPermille: 0,
            growthPerSettlerPermille: 0,
            start: { settlers: 20, quarters: 20, clothed: true },
          },
        },
      ],
    });
    const run = (type: string, data: unknown) => {
      sim.enqueue({ tick: sim.tick, player: 0, type, data });
      sim.step();
    };
    const pool = (n: number) => sim.stateOf<PopulationState>('population').nets.get(n);
    return { sim, run, pool };
  };

  it('settlers of an HQ founded outside every network join the network that later covers it', () => {
    for (const daysFirst of [0, 2]) {
      const t = setup();
      t.run('population/found', { col: 5, row: 5 });
      for (let i = 0; i < daysFirst * TICKS_PER_DAY; i++) t.sim.step();
      expect(t.pool(-1)!.pop).toBe(20);
      t.run('test/setNetwork', { site: 0, network: 0 });
      t.sim.step();
      expect(t.pool(0)).toMatchObject({ pop: 20, clothed: 20 });
      expect(t.pool(-1)!.pop).toBe(0);
    }
  });

  it('a house moving out of a network that keeps other homes takes only its residents', () => {
    const t = setup();
    t.run('population/found', { col: 5, row: 5 });
    t.run('population/placeHouse', { col: 6, row: 5 });
    t.run('test/setNetwork', { site: 0, network: 0 });
    t.run('test/setNetwork', { site: 1, network: 0 });
    for (let i = 0; i < TICKS_PER_DAY; i++) t.sim.step();
    expect(t.pool(0)!.pop).toBe(20);
    // All 20 live in the HQ quarters (lowest id first), so the empty house moves alone.
    t.run('test/setNetwork', { site: 1, network: 1 });
    t.sim.step();
    expect(t.pool(0)!.pop).toBe(20);
    expect(t.pool(1)!.pop).toBe(0);
  });
});
