import { pathfindingModule, type PathfindingState } from '@game/pathfinding';
import type { NetworkService, SiteGoods } from '@game/production';
import { defineModule, Simulation, type ConfigLayer } from '@game/sim';
import { timeModule } from '@game/time';
import { offsetSteps, worldModule, type DenseLayerWriter, type WorldService } from '@game/world';
import { describe, expect, it } from 'vitest';
import {
  fullBunksModule,
  logisticsModule,
  Porter,
  unitsOnTheWay,
  type FirstSnapshot,
  type LogisticsSnapshot,
  type LogisticsState,
  type Way,
  type WayCheck,
} from './index';

/** Stands where production would: uses the Network service and records its events. */
interface Probe {
  net: NetworkService;
  world: WorldService;
  delivered: SiteGoods[];
  pickedUp: SiteGoods[];
  ruin: (at: { col: number; row: number }) => void;
  /** Stands where production tells that a building stands, and population that porters were lent. */
  built: (site: number, tools?: boolean) => void;
  equipped: (site: number) => void;
  lend: (lent: { to: number; from: number }[]) => void;
  porters: (site: number, porters: number) => void;
  /** Depots (by site) last told to be urgent or not. */
  urgent: Map<number, boolean>;
}
const probe = defineModule<Probe, object>({
  id: 'probe',
  needs: ['network', 'world'],
  defaults: {},
  init: (ctx) => ({
    net: ctx.service('network'),
    world: ctx.service('world'),
    delivered: [],
    pickedUp: [],
    ruin: (at) => ctx.emit('territory/ruined', at),
    built: (site, tools) => ctx.emit('production/built', { building: 0, site, ...(tools ? { tools } : {}) }),
    equipped: (site) => ctx.emit('production/equipped', { site }),
    lend: (lent) => ctx.emit('workforce/lent', { lent }),
    porters: (site, porters) => ctx.emit('workforce/porters', { site, porters }),
    urgent: new Map(),
  }),
  on: {
    'network/delivered': (s, e) => void s.delivered.push(e),
    'network/pickedUp': (s, e) => void s.pickedUp.push(e),
    'workforce/depotBunks': (s, e) => void s.urgent.set(e.site, e.urgent === true),
  },
  hash: () => {},
});

const PORTER = {
  name: 'porter',
  terrain: [
    { terrain: 'grass', cost: 60 },
    { terrain: 'forest', cost: 90 },
  ],
  slopeUp: 0,
  slopeDown: 0,
  modifiers: [{ layer: 'path-band', percent: [100, 85, 70, 55, 100, 115, 130, 150] }],
};

function makeSim(config: ConfigLayer = {}, seed = 1): Simulation {
  return new Simulation({
    seed,
    modules: [timeModule, worldModule, pathfindingModule, fullBunksModule, logisticsModule, probe],
    config: [
      {
        time: { ticksPerDay: 200, daysPerSeason: 5 },
        world: { widthChunks: 2, heightChunks: 2, generator: 'flat' },
        pathfinding: { profiles: [PORTER] },
      },
      config,
    ],
  });
}

const run = (sim: Simulation, ticks: number) => {
  for (let i = 0; i < ticks; i++) sim.step();
};
const command = (sim: Simulation, type: string, data: unknown) =>
  sim.enqueue({ tick: sim.tick, player: 0, type, data });
const log = (sim: Simulation) => sim.stateOf<LogisticsState>('logistics');
/** Put units straight into a depot's stock (a test shortcut). */
const add = (a: number[][], d: number, g: number, n: number) => {
  while (a[d]!.length <= g) a[d]!.push(0);
  a[d]![g]! += n;
};
/** A good's index in the logistics state, adding it if new. */
const goodId = (sim: Simulation, good: string) => {
  const s = log(sim);
  if (!s.goodIndex.has(good)) {
    s.goodIndex.set(good, s.goods.length);
    s.goods.push(good);
  }
  return s.goodIndex.get(good)!;
};
const p = (sim: Simulation) => sim.stateOf<Probe>('probe');
const units = (events: SiteGoods[], site: number, good: string) =>
  events.filter((e) => e.site === site && e.good === good).reduce((n, e) => n + e.amount, 0);

describe('logistics', () => {
  it('staffs a depot with the porters population grants and forms a network around it', () => {
    const sim = makeSim();
    command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
    run(sim, 2);
    const s = log(sim);
    expect(s.dStaff[0]).toBe(4);
    const { net } = p(sim);
    expect(net.networkOf(net.addSite(33, 31))).toBe(0);
    expect(net.networkOf(net.addSite(60, 60))).toBe(-1);

    command(sim, 'logistics/setPorters', { depot: 0, count: 2 });
    run(sim, 2);
    expect(s.dStaff[0]).toBe(2);

    // The snapshot counts the porters out on a job.
    const depot = () => (sim.snapshot().modules['logistics'] as LogisticsSnapshot).depots[0]!;
    expect(depot()).toMatchObject({ staff: 2, busy: 0 });
    net.offer(net.addSite(33, 31), 'logs', 1);
    net.request(net.addSite(27, 29), 'logs', 1);
    let most = 0;
    for (let i = 0; i < 100; i++) {
      run(sim, 1);
      most = Math.max(most, depot().busy);
    }
    expect(most).toBe(1);
    expect(depot().busy).toBe(0);
  });

  it("doesn't serve tiles of its area that its porters can't reach", () => {
    const sim = makeSim({ world: { cliffStep: 4 } });
    // A plateau 8 high from column 34 on, with no way up nearby: a cliff through the area.
    const { height } = sim.stateOf<{ height: DenseLayerWriter }>('world');
    for (let row = 0; row < 128; row++) for (let col = 34; col < 128; col++) height.set(col, row, 8);
    command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
    run(sim, 2);
    const { net, world } = p(sim);
    expect(world.canBuild(36, 31, 'building')).toBe('no-depot');
    const [depot] = sim.query('depots', []) as { unserved: number[] }[];
    const unserved = depot!.unserved;
    expect(unserved.length).toBeGreaterThan(0);
    for (let i = 0; i < unserved.length; i += 2) expect(unserved[i]).toBeGreaterThanOrEqual(34);
    // A new depot up there would serve nothing below.
    const reach = sim.query('depot-reach', ['36', '30']) as number[];
    for (let i = 0; i < reach.length; i += 2) expect(reach[i]).toBeLessThan(34);
    expect(reach.length).toBeGreaterThan(0);
    // Sites (placed without the build rules here) go to the depot only where its porters walk.
    expect(net.networkOf(net.addSite(32, 30))).toBe(0);
    expect(net.networkOf(net.addSite(35, 34))).toBe(-1);
  });

  it('carries goods from a doorstep to a building that asked for them', () => {
    const sim = makeSim();
    command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
    run(sim, 1);
    const { net } = p(sim);
    const woodcutter = net.addSite(26, 28);
    const sawmill = net.addSite(34, 33);
    net.offer(woodcutter, 'logs', 3);
    net.request(sawmill, 'logs', 2);
    run(sim, 400);
    expect(units(p(sim).delivered, sawmill, 'logs')).toBe(2);
    expect(units(p(sim).pickedUp, woodcutter, 'logs')).toBe(2);
    // Nothing pulls the third log: Max is 0 and nobody asked.
    expect(log(sim).sPile[woodcutter]![0]).toBe(1);
    expect(net.stock(0, 'logs')).toBe(0);
  });

  describe('goods that go bad', () => {
    const KEEPS = new Map([['fish', 3]]);
    /** A depot with one site beside it. Days are told by hand: `dawn(day)`. */
    const setup = (defaultMax = 100) => {
      const sim = makeSim({ logistics: { defaultMax } });
      command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
      run(sim, 2);
      const { net } = p(sim);
      const dawn = (day: number) => {
        net.spoil!(KEEPS, day);
        run(sim, 1);
      };
      const give = (good: string, amount: number) => {
        command(sim, 'network/addStock', { network: 0, good, amount });
        run(sim, 1);
      };
      return { sim, net, dawn, give, site: net.addSite(33, 31) };
    };

    it('go after their days in a depot, oldest first, and others keep', () => {
      const { net, dawn, give } = setup();
      dawn(0);
      give('fish', 5);
      give('bread', 5);
      dawn(1);
      give('fish', 4);
      // Eaten from the oldest: two of the first five are left.
      expect(net.take!(0, 'fish', 3)).toBe(3);
      dawn(2);
      expect(net.stock(0, 'fish')).toBe(6);
      dawn(3);
      expect(net.stock(0, 'fish')).toBe(4);
      dawn(4);
      expect(net.stock(0, 'fish')).toBe(0);
      expect(net.stock(0, 'bread')).toBe(5);
    });

    it('never go in a game that does not ask for it', () => {
      const { sim, net, give } = setup();
      give('fish', 5);
      run(sim, 2000);
      expect(net.stock(0, 'fish')).toBe(5);
      expect(log(sim).fresh).toBeUndefined();
    });

    it('count from the first day they can go bad, when they were there before', () => {
      const { net, dawn, give } = setup();
      give('fish', 5);
      dawn(7);
      dawn(9);
      expect(net.stock(0, 'fish')).toBe(5);
      dawn(10);
      expect(net.stock(0, 'fish')).toBe(0);
    });

    it('go on a doorstep nobody clears, and the doorstep has room again', () => {
      const { sim, net, dawn, site } = setup(0);
      dawn(0);
      net.offer(site, 'fish', 4);
      dawn(3);
      expect(log(sim).sPile[site]![log(sim).goodIndex.get('fish')!]).toBe(0);
      expect(units(p(sim).pickedUp, site, 'fish')).toBe(4);
    });

    it('stay as old as they are when porters carry them', () => {
      const { sim, net, dawn, site } = setup();
      dawn(0);
      net.offer(site, 'fish', 2);
      dawn(2);
      run(sim, 300);
      expect(log(sim).dStock[0]![log(sim).goodIndex.get('fish')!]).toBe(2);
      dawn(3);
      expect(net.stock(0, 'fish')).toBe(0);
    });

    it('stay as old as they are when carried between depots', () => {
      const { sim, net, dawn, give } = setup();
      command(sim, 'logistics/placeDepot', { col: 42, row: 30 });
      run(sim, 2);
      dawn(0);
      give('fish', 2);
      dawn(2);
      command(sim, 'logistics/setStoreRule', { depot: 0, good: 'fish', rule: 'clear' });
      run(sim, 1500);
      expect(log(sim).dStock[1]![log(sim).goodIndex.get('fish')!]).toBe(2);
      dawn(3);
      expect(net.stock(0, 'fish')).toBe(0);
    });
  });

  it('carries food before anything else', () => {
    const first = (firstGoods: string[]) => {
      const sim = makeSim({ logistics: { firstGoods } });
      command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
      run(sim, 1);
      command(sim, 'logistics/setPorters', { depot: 0, count: 1 });
      run(sim, 2);
      add(log(sim).dStock, 0, goodId(sim, 'logs'), 5);
      add(log(sim).dStock, 0, goodId(sim, 'bread'), 5);
      const { net } = p(sim);
      net.request(net.addSite(34, 33), 'logs', 3);
      net.request(net.addSite(26, 28), 'bread', 1);
      while (p(sim).delivered.length === 0) sim.step();
      return p(sim).delivered[0]!.good;
    };
    expect(first([])).toBe('logs');
    expect(first(['bread'])).toBe('bread');
  });

  it("staffs a building's porter station: its porters serve that building alone", () => {
    const sim = makeSim();
    command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
    command(sim, 'network/setLine', { network: 0, good: 'planks', min: 20, max: 20 });
    run(sim, 1);
    // No depot porters: only the station's porter can carry anything.
    command(sim, 'logistics/setPorters', { depot: 0, count: 0 });
    run(sim, 2);
    const { net } = p(sim);
    const smith = net.addSite(34, 32);
    const other = net.addSite(26, 28);
    command(sim, 'network/addStock', { network: 0, good: 'logs', amount: 5 });
    net.request(smith, 'logs', 2);
    net.request(other, 'logs', 2);
    net.offer(smith, 'planks', 2);
    net.stationPorters!(smith, 1);
    run(sim, 2);
    const s = log(sim);
    expect(s.dStaff[0]).toBe(0);
    expect(s.pState.filter((st, i) => st !== Porter.Gone && s.pOnly?.[i] === smith).length).toBe(1);
    run(sim, 800);
    expect(units(p(sim).delivered, smith, 'logs')).toBe(2);
    expect(units(p(sim).pickedUp, smith, 'planks')).toBe(2);
    expect(units(p(sim).delivered, other, 'logs')).toBe(0);

    // Gone again once the station is: the porter leaves when it is home.
    net.stationPorters!(smith, 0);
    run(sim, 200);
    expect(s.pState.filter((st, i) => st !== Porter.Gone && s.pOnly?.[i] === smith).length).toBe(0);
  });

  describe('depot upgrades with a cost', () => {
    const COSTLY = {
      depotLevels: [
        { radius: 6, storage: 80, porterSlots: 4 },
        {
          radius: 8,
          storage: 80,
          porterSlots: 4,
          upgradeCost: [
            { good: 'planks', amount: 3 },
            { good: 'stone', amount: 2 },
          ],
        },
      ],
    };

    it('waits for its goods, then grows', () => {
      const sim = makeSim({ logistics: COSTLY });
      command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
      run(sim, 2);
      command(sim, 'logistics/upgradeDepot', { depot: 0 });
      run(sim, 50);
      const s = log(sim);
      expect(s.dLevel[0]).toBe(0);
      const snap = () =>
        (sim.snapshot().modules['logistics'] as { depots: { upgrading?: unknown; radius: number }[] })
          .depots[0]!;
      expect(snap().upgrading).toEqual({ planks: { have: 0, need: 3 }, stone: { have: 0, need: 2 } });
      // Asking again while it waits changes nothing.
      command(sim, 'logistics/upgradeDepot', { depot: 0 });
      // The goods lie on a doorstep in the area: porters bring them.
      const { net } = p(sim);
      const yard = net.addSite(34, 31);
      net.offer(yard, 'planks', 5);
      net.offer(yard, 'stone', 5);
      run(sim, 1500);
      expect(s.dLevel[0]).toBe(1);
      expect(snap().upgrading).toBeUndefined();
      expect(snap().radius).toBe(8);
      // Porters cleared the pile into the depot; the upgrade took its share.
      expect(units(p(sim).pickedUp, yard, 'planks')).toBe(5);
      expect(net.stock(0, 'planks')).toBe(2);
      expect(net.stock(0, 'stone')).toBe(3);
    });

    it("gets its goods from another depot's stock in the network", () => {
      const sim = makeSim({ logistics: COSTLY });
      command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
      command(sim, 'logistics/placeDepot', { col: 40, row: 30 });
      run(sim, 2);
      const s = log(sim);
      expect(s.dNetwork[0]).toBe(s.dNetwork[1]);
      add(s.dStock, 1, goodId(sim, 'planks'), 3);
      add(s.dStock, 1, goodId(sim, 'stone'), 2);
      command(sim, 'logistics/upgradeDepot', { depot: 0 });
      run(sim, 2000);
      expect(s.dLevel[0]).toBe(1);
      expect(p(sim).net.stock(0, 'planks')).toBe(0);
    });

    it('pays from its own stock at once, and gives back what came when cancelled', () => {
      const sim = makeSim({ logistics: COSTLY });
      command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
      run(sim, 2);
      const s = log(sim);
      add(s.dStock, 0, goodId(sim, 'planks'), 3);
      add(s.dStock, 0, goodId(sim, 'stone'), 1);
      command(sim, 'logistics/upgradeDepot', { depot: 0 });
      run(sim, 5);
      expect(s.dLevel[0]).toBe(0);
      expect(s.dUp?.[0]).toEqual([0, 1]);
      const { net } = p(sim);
      expect(net.stock(0, 'planks')).toBe(0);
      command(sim, 'logistics/cancelDepotUpgrade', { depot: 0 });
      run(sim, 5);
      expect(s.dUp?.[0]).toEqual([]);
      expect(net.stock(0, 'planks')).toBe(3);
      expect(net.stock(0, 'stone')).toBe(1);
      // Nothing more is asked for: stone that turns up later stays in stock.
      add(s.dStock, 0, goodId(sim, 'stone'), 1);
      run(sim, 5);
      expect(net.stock(0, 'stone')).toBe(2);
      expect(s.dLevel[0]).toBe(0);
    });
  });

  it('only stores goods a stock line pulls, and counts goods on the way in', () => {
    const sim = makeSim();
    command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
    run(sim, 1);
    const { net } = p(sim);
    const site = net.addSite(35, 30);
    net.offer(site, 'planks', 5);
    run(sim, 100);
    expect(units(p(sim).pickedUp, site, 'planks')).toBe(0);

    command(sim, 'network/setLine', { network: 0, good: 'planks', min: 10, max: 10 });
    expect(net.target(0, 'planks')).toBe(0);
    let sawInTransit = false;
    for (let t = 0; t < 600; t++) {
      sim.step();
      const s = log(sim);
      if ((s.dIncoming[0]![0] ?? 0) > 0) {
        sawInTransit = true;
        expect(net.stock(0, 'planks')).toBe((s.dStock[0]![0] ?? 0) + s.dIncoming[0]![0]!);
      }
    }
    expect(net.target(0, 'planks')).toBe(10);
    expect(sawInTransit).toBe(true);
    expect(net.stock(0, 'planks')).toBe(5);
    expect(log(sim).dStock[0]![0]).toBe(5);
  });

  describe('the last goods of a torn-down building', () => {
    const setup = () => {
      const sim = makeSim({ logistics: { defaultMax: 100 } });
      command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
      run(sim, 2);
      const { net } = p(sim);
      const site = net.addSite(33, 31);
      net.offer(site, 'logs', 3);
      return { sim, s: log(sim), net, site };
    };

    it('go into store, and nothing that is not there is counted as on its way', () => {
      const { sim, s, net, site } = setup();
      net.abandon!(site);
      run(sim, 1000);
      const logs = s.goods.indexOf('logs');
      expect(s.sPile[site]).toEqual([]);
      expect(s.dStock[0]![logs]).toBe(3);
      expect(s.dIncoming[0]![logs]).toBe(0);
      expect(net.stock(0, 'logs')).toBe(3);
    });

    it('go to a building that asked for them', () => {
      const { sim, net, site } = setup();
      const sawmill = net.addSite(34, 33);
      net.request(sawmill, 'logs', 3);
      net.abandon!(site);
      run(sim, 1000);
      expect(units(p(sim).delivered, sawmill, 'logs')).toBe(3);
    });

    it('are counted right again in a save from before that was so', () => {
      const { sim, s } = setup();
      run(sim, 5);
      const real = unitsOnTheWay(s);
      const logs = s.goods.indexOf('logs');
      expect(real[0]![logs]).toBeGreaterThan(0);
      s.dIncoming[0]![logs]! += 4;
      logisticsModule.upgrade!(s, undefined as never);
      expect(unitsOnTheWay(s)).toEqual(s.dIncoming);
      expect(s.dIncoming).toEqual(real);
    });
  });

  it('never sends a depot more than it has room for', () => {
    const sim = makeSim({ logistics: { startStock: [] } });
    command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
    run(sim, 1);
    command(sim, 'network/addStock', { network: 0, good: 'stone', amount: 78 });
    command(sim, 'network/setLine', { network: 0, good: 'planks', min: 50, max: 50 });
    const { net } = p(sim);
    const site = net.addSite(35, 30);
    net.offer(site, 'planks', 10);
    const s = log(sim);
    const total = (a: number[][]) => (a[0] ?? []).reduce((x, y) => x + y, 0);
    for (let t = 0; t < 800; t++) {
      sim.step();
      // Storage 80: stock and goods on the way never pass it.
      expect(total(s.dStock) + total(s.dIncoming)).toBeLessThanOrEqual(80);
    }
    expect(total(s.dStock)).toBe(80);
    expect(units(p(sim).pickedUp, site, 'planks')).toBe(2);
  });

  it('stores goods at a neighbour when their own depot is full', () => {
    const sim = makeSim({ logistics: { startStock: [] } });
    command(sim, 'logistics/placeDepot', { col: 20, row: 30 });
    command(sim, 'logistics/placeDepot', { col: 33, row: 30 });
    run(sim, 1);
    command(sim, 'network/addStock', { network: 0, good: 'stone', amount: 80 });
    command(sim, 'network/setLine', { network: 0, good: 'planks', min: 50, max: 50 });
    const { net } = p(sim);
    const site = net.addSite(23, 30);
    expect(log(sim).sDepot[site]).toBe(0);
    net.offer(site, 'planks', 6);
    run(sim, 1500);
    const s = log(sim);
    expect(units(p(sim).pickedUp, site, 'planks')).toBe(6);
    expect(s.dStock[1]![s.goods.indexOf('planks')]).toBe(6);
  });

  it('relays goods between depots of one network', () => {
    const sim = makeSim({ logistics: { startStock: [] } });
    command(sim, 'logistics/placeDepot', { col: 20, row: 30 });
    command(sim, 'logistics/placeDepot', { col: 33, row: 30 });
    command(sim, 'logistics/placeDepot', { col: 46, row: 30 });
    run(sim, 1);
    const s = log(sim);
    expect(s.dNetwork).toEqual([0, 0, 0]);
    command(sim, 'network/addStock', { network: 0, good: 'bread', amount: 6 });
    run(sim, 1);
    const { net } = p(sim);
    const far = net.addSite(51, 31);
    expect(net.networkOf(far)).toBe(0);
    expect(s.sDepot[far]).toBe(2);
    net.request(far, 'bread', 3);
    run(sim, 1500);
    expect(units(p(sim).delivered, far, 'bread')).toBe(3);
    expect(net.stock(0, 'bread')).toBe(3);
    // The units travelled depot 0 → 1 → 2: the middle depot ends with none.
    expect(s.dStock[1]![0] ?? 0).toBe(0);
    expect(s.dInbound.flat().every((n) => n === 0)).toBe(true);
  });

  it('adds cheat stock only as far as the depots have room, first depot first', () => {
    const sim = makeSim({ logistics: { startStock: [] } });
    command(sim, 'logistics/placeDepot', { col: 20, row: 30 });
    command(sim, 'logistics/placeDepot', { col: 33, row: 30 });
    run(sim, 1);
    command(sim, 'network/addStock', { network: 0, good: 'stone', amount: 70 });
    command(sim, 'network/addStock', { network: 0, good: 'planks', amount: 100 });
    run(sim, 1);
    const s = log(sim);
    const total = (d: number) => (s.dStock[d] ?? []).reduce((a, b) => a + b, 0);
    // Storage 80 each: 70 stone + 10 planks fill the first, 80 planks the second, 10 are dropped.
    expect([total(0), total(1)]).toEqual([80, 80]);
    expect(p(sim).net.stock(0, 'planks')).toBe(90);
    command(sim, 'network/addStock', { network: 0, good: 'stone', amount: -100 });
    run(sim, 1);
    expect(p(sim).net.stock(0, 'stone')).toBe(0);
  });

  it('relays every good even when a busy flow keeps a one-porter depot occupied', () => {
    // Regression (headless playtest): ore streamed home through a chain of
    // one-porter depots. The depot next to the mine had bread, but its porter
    // always took ore first, so bread was pulled from ever farther depots and
    // piled up mid-chain. The mine waited for food for weeks.
    const sim = makeSim({ logistics: { startStock: [] } });
    command(sim, 'logistics/placeDepot', { col: 20, row: 30 });
    command(sim, 'logistics/placeDepot', { col: 33, row: 30 });
    command(sim, 'logistics/placeDepot', { col: 46, row: 30 });
    run(sim, 1);
    for (const depot of [0, 1, 2]) command(sim, 'logistics/setPorters', { depot, count: 1 });
    run(sim, 1);
    const s = log(sim);
    const { net } = p(sim);
    // Bread and ore both start in the middle depot; plenty of ore further out.
    command(sim, 'network/addStock', { network: 0, good: 'bread', amount: 0 });
    command(sim, 'network/addStock', { network: 0, good: 'ore', amount: 0 });
    run(sim, 1);
    const bread = s.goods.indexOf('bread');
    const oreG = s.goods.indexOf('ore');
    expect(oreG).toBeGreaterThanOrEqual(0);
    for (const d of [0, 1, 2]) for (const g of [bread, oreG]) s.dStock[d]![g] ??= 0;
    s.dStock[1]![bread] = 3;
    s.dStock[1]![oreG] = 40;
    s.dStock[2]![oreG] = 40;
    s.dStock[0]![bread] = 10;
    const home = net.addSite(19, 31);
    const mine = net.addSite(51, 31);
    net.request(home, 'ore', 200);
    net.request(mine, 'bread', 3);
    run(sim, 3000);
    expect(units(p(sim).delivered, mine, 'bread')).toBe(3);
    expect(units(p(sim).delivered, home, 'ore')).toBeGreaterThan(10);
    // Nothing was hoarded on the way: the bread left in depot 0 never moved.
    expect(s.dStock[0]![bread]).toBe(10);
    expect(s.dInbound.flat().every((n) => n >= 0)).toBe(true);
  });

  it('sends every few trips to another area, even when its own sites want all it has', () => {
    // Regression (live playtest): the HQ's area always had work, so huts further
    // out waited weeks for tools that lay in the HQ.
    const far = (relayTurn: number) => {
      const sim = makeSim({ logistics: { startStock: [], relayTurn } });
      command(sim, 'logistics/placeDepot', { col: 20, row: 30 });
      command(sim, 'logistics/placeDepot', { col: 33, row: 30 });
      run(sim, 1);
      command(sim, 'logistics/setPorters', { depot: 0, count: 1 });
      run(sim, 1);
      add(log(sim).dStock, 0, goodId(sim, 'tools'), 60);
      const { net } = p(sim);
      const near = net.addSite(23, 31);
      const hut = net.addSite(36, 31);
      net.request(near, 'tools', 100);
      net.request(hut, 'tools', 2);
      run(sim, 3000);
      const got = (site: number) => units(p(sim).delivered, site, 'tools');
      expect(got(near)).toBeGreaterThan(10);
      expect(
        log(sim)
          .dInbound.flat()
          .every((n) => n === 0),
      ).toBe(true);
      return got(hut);
    };
    expect(far(0)).toBe(0);
    expect(far(5)).toBe(2);
  });

  it('sets stock lines with Min and Max, and hashes old-style lines as older games did', () => {
    const play = (lines: [string, object][]) => {
      const sim = makeSim();
      command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
      run(sim, 1);
      for (const [type, data] of lines) command(sim, type, { network: 0, ...data });
      run(sim, 1);
      return sim;
    };
    // Min = Max (was reserved) and Min 0 + import to Max (was available) hash like the older Keep lines.
    const legacy = play([
      ['network/setKeep', { good: 'coal', amount: 30 }],
      ['network/setKeep', { good: 'iron', amount: 20, flag: 'available' }],
    ]);
    const now = play([
      ['network/setLine', { good: 'coal', min: 30, max: 30 }],
      ['network/setLine', { good: 'iron', min: 0, max: 20, toMax: true }],
    ]);
    expect(now.hash()).toBe(legacy.hash());
    expect(now.query('networks', [])).toMatchObject([
      {
        lines: { coal: { min: 30, max: 30, importTo: 'keep' }, iron: { min: 0, max: 20, importTo: 'make' } },
      },
    ]);

    // A real gap between Min and Max is new state, whichever is higher.
    const gap = play([
      ['network/setLine', { good: 'coal', min: 10, max: 30 }],
      ['network/setLine', { good: 'iron', min: 0, max: 20, toMax: true }],
      ['network/setLine', { good: 'tools', min: 5, max: 4 }],
    ]);
    expect(gap.hash()).not.toBe(legacy.hash());
    expect(gap.query('stock', [])).toContainEqual({ good: 'coal', stock: 0, min: 10, max: 30 });
    expect(p(gap).net.target(0, 'coal')).toBe(30);
    expect(gap.query('stock', [])).toContainEqual({ good: 'tools', stock: 0, min: 5, max: 4 });
    expect(p(gap).net.target(0, 'tools')).toBe(4);

    // Without a toMax flag an existing line keeps its own.
    command(gap, 'network/setLine', { network: 0, good: 'iron', min: 2, max: 20 });
    run(gap, 1);
    expect(gap.query('networks', [])).toMatchObject([{ lines: { iron: { min: 2, importTo: 'make' } } }]);
  });

  it("merges stock lines when networks join, keeping the lowest depot's lines", () => {
    const sim = makeSim();
    command(sim, 'logistics/placeDepot', { col: 10, row: 10 });
    command(sim, 'logistics/placeDepot', { col: 36, row: 10 });
    run(sim, 1);
    command(sim, 'network/setLine', { network: 0, good: 'coal', min: 100, max: 100 });
    command(sim, 'network/setLine', { network: 1, good: 'coal', min: 7, max: 7 });
    command(sim, 'network/setLine', { network: 1, good: 'iron', min: 150, max: 150 });
    run(sim, 1);
    const { net } = p(sim);
    expect(net.target(1, 'coal')).toBe(7);
    command(sim, 'logistics/placeDepot', { col: 23, row: 10 });
    run(sim, 1);
    expect(log(sim).dNetwork).toEqual([0, 0, 0]);
    expect(net.target(0, 'coal')).toBe(100);
    expect(net.target(0, 'iron')).toBe(150);

    // Removing the bridge splits them again; each part keeps a copy.
    command(sim, 'logistics/removeDepot', { depot: 2 });
    run(sim, 1);
    expect(log(sim).dNetwork).toEqual([0, 1, -1]);
    expect(net.target(1, 'coal')).toBe(100);
  });

  it("names networks; a merged network keeps its lowest named depot's name", () => {
    const sim = makeSim();
    const names = () =>
      sim.snapshot().modules['logistics'] as { depots: { id: number; networkName?: string }[] };
    command(sim, 'logistics/placeDepot', { col: 10, row: 10 });
    command(sim, 'logistics/placeDepot', { col: 36, row: 10 });
    run(sim, 1);
    const before = sim.hash();
    command(sim, 'logistics/nameNetwork', { network: 1, name: '  East   fields ' });
    run(sim, 1);
    expect(names().depots.map((d) => d.networkName)).toEqual([undefined, 'East fields']);
    expect(sim.hash()).not.toBe(before);
    // Joined: network 0 has no name of its own, so it shows depot 1's.
    command(sim, 'logistics/placeDepot', { col: 23, row: 10 });
    run(sim, 1);
    expect(names().depots.map((d) => d.networkName)).toEqual(['East fields', 'East fields', 'East fields']);
    // Renaming the joined network replaces the old name; an empty name clears it.
    command(sim, 'logistics/nameNetwork', { network: 0, name: 'Home' });
    run(sim, 1);
    expect(log(sim).netNames).toEqual({ '0': 'Home' });
    command(sim, 'logistics/nameNetwork', { network: 0, name: ' ' });
    run(sim, 1);
    expect(log(sim).netNames).toEqual({});
    expect(names().depots[0]!.networkName).toBeUndefined();
  });

  it('wears paths where porters walk, and lets them grow back', () => {
    const sim = makeSim({ logistics: { wear: { decayEvery: 50, decayPercent: 2 } } });
    command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
    run(sim, 1);
    const { net, world } = p(sim);
    const band = world.layers.denseLayer('path-band');
    const from = net.addSite(24, 30);
    const to = net.addSite(36, 30);
    command(sim, 'network/setLine', { network: 0, good: 'stone', min: 1000, max: 1000 });
    for (let i = 0; i < 40; i++) {
      net.offer(from, 'stone', 2);
      net.request(to, 'stone', 2);
      run(sim, 100);
    }
    let worn = 0;
    for (let col = 25; col < 36; col++) if (band.get(col, 30) >= 2) worn++;
    expect(worn).toBeGreaterThan(6);
    expect(band.get(30, 50)).toBe(0);

    run(sim, 30000);
    expect(log(sim).wear.size).toBe(0);
    for (let col = 25; col < 36; col++) expect(band.get(col, 30)).toBe(0);
  });

  it('turns worn dirt to mud in mud seasons', () => {
    const sim = makeSim({
      time: { ticksPerDay: 400, seasons: ['spring', 'summer'] },
      logistics: { mud: { seasons: ['summer'], fromBand: 2 }, wear: { decayPercent: 0 } },
    });
    command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
    run(sim, 1);
    const { net, world } = p(sim);
    const band = world.layers.denseLayer('path-band');
    const from = net.addSite(24, 30);
    const to = net.addSite(36, 30);
    for (let i = 0; i < 18; i++) {
      net.offer(from, 'stone', 2);
      net.request(to, 'stone', 2);
      run(sim, 100);
    }
    const before = [...Array(11).keys()].map((k) => band.get(25 + k, 30));
    expect(Math.max(...before)).toBeGreaterThanOrEqual(2);
    run(sim, 2000 - sim.tick + 1); // summer starts on day 5 = tick 2000
    const after = [...Array(11).keys()].map((k) => band.get(25 + k, 30));
    after.forEach((v, k) => expect(v).toBe(before[k]! >= 2 ? before[k]! + 4 : before[k]!));
  });

  it('re-requests goods lost when a depot is removed', () => {
    const sim = makeSim();
    command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
    run(sim, 1);
    command(sim, 'network/addStock', { network: 0, good: 'fish', amount: 2 });
    run(sim, 1);
    const { net } = p(sim);
    const site = net.addSite(35, 30);
    net.request(site, 'fish', 2);
    run(sim, 3);
    expect(log(sim).pState.filter((st) => st === Porter.Carry)).toHaveLength(2);
    command(sim, 'logistics/removeDepot', { depot: 0 });
    run(sim, 1);
    const s = log(sim);
    expect(s.pState.every((st) => st === Porter.Gone)).toBe(true);
    expect(s.rOpen.reduce((a, b) => a + b, 0)).toBe(2);
    expect(net.networkOf(site)).toBe(-1);
  });

  it('serves a site from a staffed depot whose area reaches it before a nearer empty one', () => {
    const sim = makeSim({ logistics: { startStock: [] } });
    command(sim, 'logistics/placeDepot', { col: 20, row: 30 });
    command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
    run(sim, 1);
    command(sim, 'logistics/setPorters', { depot: 1, count: 0 });
    command(sim, 'network/addStock', { network: 0, good: 'fish', amount: 4 });
    run(sim, 2);
    const s = log(sim);
    const { net } = p(sim);
    const site = net.addSite(26, 30);
    net.request(site, 'fish', 2);
    run(sim, 600);
    expect(s.sDepot[site]).toBe(0);
    expect(units(p(sim).delivered, site, 'fish')).toBe(2);
    // Once porters move in, the nearer depot takes the site back.
    command(sim, 'logistics/setPorters', { depot: 1, count: 2 });
    run(sim, 2);
    expect(s.sDepot[site]).toBe(1);
  });

  it('relays from the nearest stock whose depot has porters, past a depot with nobody in it', () => {
    const sim = makeSim({ logistics: { startStock: [] } });
    command(sim, 'logistics/placeDepot', { col: 20, row: 30 });
    command(sim, 'logistics/placeDepot', { col: 33, row: 30 });
    command(sim, 'logistics/placeDepot', { col: 46, row: 30 });
    run(sim, 1);
    command(sim, 'logistics/setPorters', { depot: 1, count: 0 });
    run(sim, 2);
    const s = log(sim);
    expect(s.dNetwork).toEqual([0, 0, 0]);
    const g = goodId(sim, 'stone');
    add(s.dStock, 0, g, 4);
    add(s.dStock, 1, g, 4);
    const { net } = p(sim);
    const site = net.addSite(49, 30);
    net.request(site, 'stone', 3);
    run(sim, 3000);
    expect(units(p(sim).delivered, site, 'stone')).toBe(3);
    // The empty depot's stock waits for porters of its own.
    expect(s.dStock[1]![g]).toBe(4);
  });

  it('says why a site still waits for its goods (site-waits)', () => {
    const sim = makeSim({ logistics: { startStock: [] } });
    for (const col of [20, 33]) command(sim, 'logistics/placeDepot', { col, row: 30 });
    run(sim, 1);
    for (const depot of [0, 1]) command(sim, 'logistics/setPorters', { depot, count: 0 });
    run(sim, 2);
    const { net } = p(sim);
    const ore = goodId(sim, 'ore');
    const waits = () => sim.query('site-waits', ['36', '31']);
    net.request(net.addSite(36, 31), 'ore', 2);
    expect(waits()).toEqual([{ good: 'ore', units: 2, why: 'porters-off' }]);
    // The player wants a porter there, but nobody has come yet.
    log(sim).dWanted[1] = 1;
    expect(waits()).toEqual([{ good: 'ore', units: 2, why: 'no-porters' }]);
    // One porter, and no ore anywhere.
    command(sim, 'logistics/setPorters', { depot: 1, count: 1 });
    run(sim, 2);
    expect(waits()).toEqual([{ good: 'ore', units: 2, why: 'none' }]);
    // Some at the other depot, where nobody can carry it.
    add(log(sim).dStock, 0, ore, 1);
    expect(waits()).toEqual([{ good: 'ore', units: 2, why: 'far', stock: 1 }]);
    // Two at its own: the only porter takes one, the other waits for it.
    add(log(sim).dStock, 1, ore, 2);
    run(sim, 1);
    expect(waits()).toEqual([
      { good: 'ore', units: 1, why: 'coming' },
      { good: 'ore', units: 1, why: 'busy', stock: 2, ahead: 0 },
    ]);
    // Older orders come before a new one, unless it is marked First.
    net.request(net.addSite(34, 32), 'ore', 1);
    const ahead = () => (sim.query('site-waits', ['34', '32']) as { ahead?: number }[]).map((w) => w.ahead);
    expect(ahead()).toEqual([1]);
    command(sim, 'logistics/setFirst', { col: 34, row: 32, on: true });
    run(sim, 1);
    expect(ahead()).toEqual([0]);
    expect(sim.query('site-waits', ['5', '5'])).toEqual([]);
  });

  it('says which depots want porters and have none while goods wait there', () => {
    const sim = makeSim({ logistics: { startStock: [] } });
    for (const col of [20, 33]) command(sim, 'logistics/placeDepot', { col, row: 30 });
    run(sim, 1);
    command(sim, 'logistics/setPorters', { depot: 1, count: 0 });
    run(sim, 2);
    const unmanned = () => (sim.snapshot().modules['logistics'] as LogisticsSnapshot).unmanned;
    const { net } = p(sim);
    const site = net.addSite(36, 31);
    net.request(site, 'ore', 1);
    // None wanted: that is the player's choice.
    expect(unmanned()).toEqual([]);
    log(sim).dWanted[1] = 1;
    expect(unmanned()).toEqual([{ depot: 1, sites: [33, 30, 36, 31] }]);
    // Nothing asked for: no news, until something lies there to fetch.
    net.withdraw!(site, 'ore', 1);
    expect(unmanned()).toEqual([]);
    net.offer(site, 'ore', 1);
    expect(unmanned()).toHaveLength(1);
    p(sim).porters(log(sim).dSite[1]!, 1);
    run(sim, 2);
    expect(unmanned()).toEqual([]);
  });

  it('says when a site got walled in, so porters can’t walk to it (site-waits)', () => {
    const sim = makeSim({ world: { cliffStep: 4 }, logistics: { startStock: [] } });
    command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
    run(sim, 1);
    const site = p(sim).net.addSite(34, 30);
    p(sim).net.request(site, 'ore', 1);
    add(log(sim).dStock, 0, goodId(sim, 'ore'), 1);
    const { height } = sim.stateOf<{ height: DenseLayerWriter }>('world');
    for (let row = 28; row <= 32; row++)
      for (let col = 32; col <= 36; col++)
        if (row === 28 || row === 32 || col === 32 || col === 36) height.set(col, row, 40);
    log(sim).dFieldStale[0] = 1;
    run(sim, 1);
    expect(sim.query('site-waits', ['34', '30'])).toEqual([{ good: 'ore', units: 1, why: 'no-way' }]);
  });

  describe('ways a building would close', () => {
    /** Depots, and a cliff from top to bottom east of the first, with one gap to walk through at row 30. */
    const gap = 33;
    const setup = (depots: [number, number][] = [[30, 30]]) => {
      const sim = makeSim({
        world: { cliffStep: 4 },
        logistics: { startStock: [] },
        pathfinding: { profiles: [{ ...PORTER, entryLayer: 'footprint' }] },
      });
      const { height } = sim.stateOf<{ height: DenseLayerWriter }>('world');
      for (let row = 0; row < 128; row++) if (row < 29 || row > 31) height.set(gap, row, 40);
      for (const [col, row] of depots) command(sim, 'logistics/placeDepot', { col, row });
      run(sim, 1);
      return { sim, net: p(sim).net, world: p(sim).world };
    };
    const cutOff = (sim: Simulation) => (sim.snapshot().modules['logistics'] as LogisticsSnapshot).cutOff;
    const check = (sim: Simulation, col: number, row: number, more: string[] = []) =>
      sim.query('closes-way', [`${col}`, `${row}`, '0', ...more]) as WayCheck;
    const closes = (...args: Parameters<typeof check>) => {
      const { closes, self } = check(...args);
      return { closes, self };
    };
    const way = (sim: Simulation, col: number, row: number) =>
      sim.query('way', [`${col}`, `${row}`]) as (Way & { tiles: number[] }) | null;

    it('names the buildings behind a gap it would fill, and the alert follows once it stands', () => {
      const { sim, net, world } = setup();
      net.addSite(36, 30, 0);
      net.addSite(27, 30, 0);
      run(sim, 1);
      expect(cutOff(sim)).toEqual([]);
      const hash = sim.hash();
      // Out in the open it closes nothing.
      expect(closes(sim, 30, 26)).toEqual({ closes: [], self: false });
      expect(closes(sim, gap, 30)).toEqual({ closes: [[36, 30]], self: false });
      // Only a question: nothing changed.
      expect(sim.hash()).toBe(hash);

      net.addSite(gap, 30, 0);
      run(sim, 1);
      expect(cutOff(sim)).toEqual([36, 30]);
      // What is cut off already isn't closed again.
      expect(closes(sim, 30, 26)).toEqual({ closes: [], self: false });
      // The way is open again.
      world.vacate(gap, 30);
      run(sim, 1);
      expect(cutOff(sim)).toEqual([]);
    });

    it('counts a depot nobody could walk to any more, with the buildings it serves', () => {
      const { sim, net } = setup([
        [30, 30],
        [41, 30],
      ]);
      net.addSite(43, 33, 0);
      run(sim, 1);
      expect(closes(sim, gap, 30)).toEqual({
        closes: [
          [41, 30],
          [43, 33],
        ],
        self: false,
      });
      net.addSite(gap, 30, 0);
      run(sim, 1);
      expect(cutOff(sim)).toEqual([41, 30, 43, 33]);
    });

    /** The ridge with a second gap further south: filling the first one is a detour, not a cut. */
    const twoGaps = (depots: [number, number][] = [[30, 30]]) => {
      const all = setup(depots);
      const { height } = all.sim.stateOf<{ height: DenseLayerWriter }>('world');
      const ground = height.get(gap, 30);
      for (let row = 37; row <= 39; row++) height.set(gap, row, ground);
      all.sim.stateOf<LogisticsState>('logistics').dFieldStale.fill(1);
      run(all.sim, 20);
      return all;
    };

    it('says how much longer a building makes the ways of others, and it is so once it stands', () => {
      const { sim, net, world } = twoGaps();
      const site = net.addSite(36, 30, 0);
      run(sim, 1);
      const now = way(sim, 36, 30)!;
      expect(now).toMatchObject({ from: [30, 30], straight: 6 });
      expect(now.tiles).toHaveLength(now.steps * 2);
      expect(now.tiles.slice(-2)).toEqual([36, 30]);

      const hash = sim.hash();
      const v = check(sim, gap, 30);
      expect(v.closes).toEqual([]);
      expect(v.longer).toHaveLength(1);
      expect(v.longer[0]).toMatchObject({ col: 36, row: 30, from: [30, 30], before: now.steps });
      expect(v.longer[0]!.after).toBeGreaterThan(now.steps + 5);
      expect(v.way).toMatchObject({ from: [30, 30], straight: 3 });
      expect(sim.hash()).toBe(hash);

      net.addSite(gap, 30, 0);
      run(sim, 1);
      expect(way(sim, 36, 30)!.steps).toBe(v.longer[0]!.after);
      expect(way(sim, gap, 30)!.steps).toBe(v.way!.steps);
      world.vacate(gap, 30);
      run(sim, 1);
      expect(way(sim, 36, 30)!.steps).toBe(now.steps);
      expect(site).toBeGreaterThan(0);
    });

    it('counts the way to a depot from the one before it, and none to a home or an empty tile', () => {
      const { sim } = twoGaps([
        [30, 30],
        [41, 30],
      ]);
      expect(way(sim, 30, 30)).toBeNull();
      expect(way(sim, 20, 20)).toBeNull();
      const now = way(sim, 41, 30)!;
      expect(now).toMatchObject({ from: [30, 30], straight: 11 });
      expect(check(sim, gap, 30).longer).toMatchObject([
        { col: 41, row: 30, from: [30, 30], before: now.steps },
      ]);
      // A new depot beyond: the way to it starts at its neighbour, not at the home.
      expect(check(sim, 50, 30, ['6']).way).toMatchObject({ from: [41, 30], straight: 9 });
    });

    it('names a depot before a building, whichever way grows more', () => {
      const { sim, net } = twoGaps([
        [30, 30],
        [43, 30],
      ]);
      net.addSite(36, 30, 0);
      run(sim, 1);
      expect(check(sim, gap, 30).longer.map((w) => [w.col, w.row])).toEqual([
        [43, 30],
        [36, 30],
      ]);
    });

    it('is open again as soon as a building is torn down, though its goods still lie there', () => {
      const { sim, net } = setup();
      const behind = net.addSite(36, 30, 0);
      const inGap = net.addSite(gap, 30, 0);
      run(sim, 1);
      expect(cutOff(sim)).toEqual([36, 30]);
      net.offer(inGap, 'logs', 5);
      net.abandon!(inGap);
      run(sim, 1);
      const piles = () => [...(sim.snapshot().modules['logistics'] as LogisticsSnapshot).piles];
      expect(piles().slice(0, 2)).toEqual([gap, 30]);
      expect(cutOff(sim)).toEqual([]);
      expect(way(sim, 36, 30)).not.toBeNull();
      net.request(behind, 'logs', 5);
      // Porters fetch it from where it lies, and nothing is left of the site then.
      run(sim, 3000);
      expect(piles()).toEqual([]);
      expect(sim.stateOf<LogisticsState>('logistics').sOpen).toEqual([]);
      expect(way(sim, 36, 30)).not.toBeNull();
    });

    it('keeps walls off goods on the ground until porters have fetched them, but not a door', () => {
      const { sim, net, world } = setup();
      const site = net.addSite(27, 30, 0);
      net.offer(site, 'logs', 5);
      net.abandon!(site);
      run(sim, 1);
      const reasons = () => offsetSteps(30).map(([dc, dr]) => world.canBuild(27 + dc, 30 + dr, 'house'));
      // Left to itself, the one to the northeast opens its door on the pile.
      expect(reasons().map((r, d) => (d === 1 ? r === null : r === 'goods-here'))).toEqual(
        Array(6).fill(true),
      );
      expect(world.canBuild(27, 30, 'house')).toBe('occupied');
      // Turned so that its door opens on the pile, porters still get to it.
      const doors = offsetSteps(30).map(([dc, dr]) =>
        [0, 1, 2, 3, 4, 5].filter((r) => world.canBuild(27 + dc, 30 + dr, 'house', undefined, r) === null),
      );
      expect(doors.every((d) => d.length === 1)).toBe(true);

      net.request(net.addSite(29, 34, 0), 'logs', 5);
      run(sim, 2000);
      expect(reasons()).not.toContain('goods-here');
    });

    it('says when porters could not walk to the building itself, a depot too', () => {
      const { sim, net } = setup();
      net.addSite(gap, 30, 0);
      run(sim, 1);
      expect(closes(sim, 36, 30)).toEqual({ closes: [], self: true });
      expect(closes(sim, 41, 30, ['6'])).toEqual({ closes: [], self: true });
      // Too far for any area to touch: it would start a network of its own.
      expect(closes(sim, 60, 30, ['6'])).toEqual({ closes: [], self: false });
    });
  });

  describe('First: what the player wants supplied before the rest', () => {
    const first = (sim: Simulation, col: number, row: number, on = true) =>
      command(sim, 'logistics/setFirst', { col, row, on });
    /** Depots in a row with one porter each, and ore to carry. */
    const setup = (depots: number[], logistics: object = {}) => {
      const sim = makeSim({ logistics: { startStock: [], relayFetch: true, ...logistics } });
      for (const col of depots) command(sim, 'logistics/placeDepot', { col, row: 30 });
      run(sim, 1);
      depots.forEach((_, depot) => command(sim, 'logistics/setPorters', { depot, count: 1 }));
      run(sim, 1);
      return { sim, s: log(sim), net: p(sim).net, ore: goodId(sim, 'ore') };
    };

    it('brings a marked site its goods before older requests, but after food', () => {
      const { sim, s, net, ore } = setup([20], { firstGoods: ['fish'] });
      const old = net.addSite(23, 31);
      const marked = net.addSite(17, 31);
      const eaters = net.addSite(20, 33);
      net.request(old, 'ore', 20);
      net.request(marked, 'ore', 2);
      net.request(eaters, 'fish', 1);
      add(s.dStock, 0, ore, 22);
      add(s.dStock, 0, goodId(sim, 'fish'), 1);
      first(sim, 17, 31);
      run(sim, 1000);
      const got = p(sim).delivered.map((e) => e.site);
      expect(got.slice(0, 3)).toEqual([eaters, marked, marked]);
      expect(got.slice(3)).toContain(old);
    });

    it('brings a marked site its food before other food', () => {
      const { sim, s, net } = setup([20], { firstGoods: ['fish'] });
      const old = net.addSite(23, 31);
      const barracks = net.addSite(17, 31);
      net.request(old, 'fish', 6);
      net.request(barracks, 'fish', 2);
      expect(net.before!(barracks, 'fish')).toBe(6);
      add(s.dStock, 0, goodId(sim, 'fish'), 8);
      first(sim, 17, 31);
      run(sim, 1);
      expect(net.before!(barracks, 'fish')).toBe(0);
      expect(net.before!(barracks, 'fish', true)).toBeGreaterThan(0);
      run(sim, 1000);
      const got = p(sim).delivered.map((e) => e.site);
      expect(got.slice(0, 2)).toEqual([barracks, barracks]);
      expect(got).toHaveLength(8);
    });

    it('sends food to the area of a marked site before other areas', () => {
      const got = (mark: boolean) => {
        const { sim, s, net } = setup([20, 33, 46], {
          firstGoods: ['fish'],
          relayTurn: 0,
          relayFetch: false,
        });
        const others = net.addSite(17, 31);
        const barracks = net.addSite(49, 31);
        net.request(others, 'fish', 20);
        net.request(barracks, 'fish', 4);
        add(s.dStock, 1, goodId(sim, 'fish'), 24);
        // The other area's depot is served first, so only the mark can put food ahead of its.
        s.dPriority[0] = 1;
        if (mark) first(sim, 49, 31);
        run(sim, 900);
        return units(p(sim).delivered, barracks, 'fish');
      };
      expect(got(false)).toBe(0);
      expect(got(true)).toBe(4);
    });

    it('brings a marked site the good it asks the least of first', () => {
      const { sim, s, net, ore } = setup([20]);
      const site = net.addSite(17, 31);
      net.request(site, 'ore', 4);
      net.request(site, 'tools', 1);
      add(s.dStock, 0, ore, 4);
      add(s.dStock, 0, goodId(sim, 'tools'), 1);
      first(sim, 17, 31);
      run(sim, 1000);
      expect(p(sim).delivered.map((e) => e.good)).toEqual(['tools', 'ore', 'ore', 'ore', 'ore']);
    });

    it('lets marked sites take turns, by the oldest order there is something for', () => {
      const { sim, s, net, ore } = setup([20], { firstGoods: [] });
      const mill = net.addSite(17, 31);
      const bakery = net.addSite(23, 31);
      // Nobody has fish: that old order is no reason to serve the mill before the bakery.
      net.request(mill, 'fish', 1);
      net.request(bakery, 'tools', 4);
      net.request(mill, 'ore', 2);
      add(s.dStock, 0, ore, 9);
      add(s.dStock, 0, goodId(sim, 'tools'), 4);
      first(sim, 17, 31);
      first(sim, 23, 31);
      run(sim, 1000);
      const [m, b] = [mill, bakery];
      expect(p(sim).delivered.map((e) => e.site)).toEqual([b, b, b, b, m, m]);
    });

    it('sends no surplus away while a marked site waits for goods that lie there', () => {
      const warehouse = {
        type: 'warehouse',
        addOn: true,
        levels: [{ radius: 0, storage: 100, porterSlots: 0 }],
      };
      const left = (mark: boolean, good = 'tools') => {
        const { sim, s, net, ore } = setup([20], {
          overflow: { atPercent: 50, toPercent: 20, types: ['warehouse'], hq: true },
          depotLevels: [{ radius: 6, storage: 40, porterSlots: 1 }],
          depotTypes: [warehouse],
        });
        command(sim, 'logistics/placeDepot', { col: 24, row: 30, type: 'warehouse' });
        run(sim, 1);
        const bakery = net.addSite(17, 31);
        net.request(bakery, good, 4);
        add(s.dStock, 0, ore, 26);
        add(s.dStock, 0, goodId(sim, 'tools'), 4);
        if (mark) first(sim, 17, 31);
        while (units(p(sim).delivered, bakery, 'tools') < 4 && sim.tick < 1500) run(sim, 1);
        const then = s.dStock[0]![ore] ?? 0;
        run(sim, 1500);
        return [then, s.dStock[0]![ore] ?? 0];
      };
      const marked = left(true);
      expect(marked[0]).toBe(26);
      expect(left(false)[0]).toBeLessThan(26);
      // Once it is served, the depot empties as before. Nor does it wait for what nobody has.
      expect(marked[1]).toBeLessThan(26);
      expect(left(true, 'fish')[0]).toBeLessThan(26);
    });

    it('takes at most three marks, on buildings and sites only, until one is freed', () => {
      const { sim, s, net } = setup([20]);
      const sites = [16, 18, 22, 24].map((col) => net.addSite(col, 32));
      for (const col of [16, 18, 20, 22, 24]) first(sim, col, col === 20 ? 30 : 32);
      first(sim, 40, 40);
      run(sim, 1);
      expect(s.sFirst).toEqual(sites.slice(0, 3));
      first(sim, 18, 32, false);
      first(sim, 24, 32);
      run(sim, 1);
      expect(s.sFirst).toEqual([sites[0], sites[2], sites[3]]);
      expect(sites.map((site) => net.isFirst!(site))).toEqual([true, false, true, true]);
      // A building that is gone or built frees its mark by itself.
      net.removeSite(sites[0]!);
      p(sim).built(sites[2]!);
      run(sim, 1);
      expect(s.sFirst).toEqual([sites[3]]);
    });

    it('keeps the mark on a finished building until its workers have tools', () => {
      const { sim, s, net } = setup([20]);
      const old = net.addSite(23, 31);
      const bakery = net.addSite(17, 31);
      net.request(old, 'tools', 5);
      first(sim, 17, 31);
      run(sim, 1);
      p(sim).built(bakery, true);
      net.request(bakery, 'tools', 1);
      run(sim, 1);
      expect(s.sFirst).toEqual([bakery]);
      add(s.dStock, 0, goodId(sim, 'tools'), 2);
      run(sim, 1000);
      expect(p(sim).delivered.map((e) => e.site)).toEqual([bakery, old]);
      p(sim).equipped(bakery);
      run(sim, 1);
      expect(s.sFirst).toEqual([]);
    });

    it('gets goods another area wants for itself, but not what a First site there needs', () => {
      const got = (marks: number[]) => {
        const { sim, s, net, ore } = setup([20, 33], { relayTurn: 0 });
        const near = net.addSite(15, 31);
        const far = net.addSite(36, 31);
        net.request(near, 'ore', 60);
        net.request(far, 'ore', 2);
        add(s.dStock, 0, ore, 60);
        for (const col of marks) first(sim, col, 31);
        run(sim, 1500);
        return units(p(sim).delivered, far, 'ore');
      };
      expect(got([])).toBe(0);
      expect(got([36])).toBe(2);
      expect(got([15, 36])).toBe(0);
    });

    it('asks population for a porter where a First site is, and says who is left without one', () => {
      const { sim, s, net } = setup([20, 33]);
      const [from, to] = [s.dSite[0]!, s.dSite[1]!];
      const site = net.addSite(36, 31);
      net.request(net.addSite(37, 33), 'ore', 1);
      net.request(site, 'ore', 1);
      const state = () => sim.snapshot().modules['logistics'] as { first: FirstSnapshot };
      const { porters, lend, urgent, built } = p(sim);
      porters(to, 0);
      run(sim, 2);
      expect(urgent.get(to)).toBe(false);
      first(sim, 36, 31);
      run(sim, 2);
      expect(urgent.get(to)).toBe(true);
      expect(urgent.get(from)).toBe(false);
      porters(to, 1);
      lend([{ to, from }]);
      run(sim, 2);
      expect(state().first).toMatchObject({ lent: [{ to: 1, from: 0 }], left: [] });
      built(site);
      run(sim, 2);
      expect(urgent.get(to)).toBe(false);
      expect(state().first.left).toEqual([]);
      // The porter goes back: the other building there still waits.
      porters(to, 0);
      lend([]);
      run(sim, 2);
      expect(state().first).toEqual({ max: 3, sites: [], lent: [], left: [1] });
      // Porters of its own: nothing to tell any more.
      porters(to, 2);
      run(sim, 2);
      expect(state().first.left).toEqual([]);
    });
  });

  it('a site that is ahead gets a good before all others, down to the last unit, but after First ones', () => {
    const order = (mark: boolean) => {
      const sim = makeSim({ logistics: { startStock: [] } });
      command(sim, 'logistics/placeDepot', { col: 20, row: 30 });
      run(sim, 1);
      const { net } = p(sim);
      const [home, charter, forge] = [net.addSite(23, 31), net.addSite(17, 31), net.addSite(20, 33)];
      for (const site of [home, forge, charter]) net.request(site, 'ore', 2);
      net.ahead!(charter, true);
      if (mark) command(sim, 'logistics/setFirst', { col: 20, row: 33, on: true });
      add(log(sim).dStock, 0, goodId(sim, 'ore'), 2);
      run(sim, 600);
      const got = [home, charter, forge].map((site) => units(p(sim).delivered, site, 'ore'));
      return { got, waits: sim.query('site-waits', ['23', '31']) };
    };
    expect(order(false).got).toEqual([0, 2, 0]);
    expect(order(true).got).toEqual([0, 0, 2]);
  });

  describe('fetching from the next depot when nobody is in (relayFetch)', () => {
    /** Two depots with one porter each: ore in the first, wanted by a site of the second. */
    const setup = (logistics: object = {}, depots = [20, 33]) => {
      const sim = makeSim({ logistics: { startStock: [], relayFetch: true, relayTurn: 0, ...logistics } });
      for (const col of depots) command(sim, 'logistics/placeDepot', { col, row: 30 });
      run(sim, 1);
      depots.forEach((_, depot) => command(sim, 'logistics/setPorters', { depot, count: 1 }));
      run(sim, 1);
      const s = log(sim);
      const ore = goodId(sim, 'ore');
      const { net } = p(sim);
      add(s.dStock, 0, ore, 200);
      // The first depot's porter always has work of its own.
      net.request(net.addSite(15, 31), 'ore', 150);
      run(sim, 1);
      return { sim, s, ore, net };
    };
    const porterOf = (s: LogisticsState, d: number) =>
      s.pState.findIndex((st, i) => st !== Porter.Gone && s.pDepot[i] === d);
    const until = (sim: Simulation, done: () => boolean) => {
      for (let i = 0; i < 2000 && !done(); i++) sim.step();
      expect(done()).toBe(true);
    };
    /** Every unit there is: in stock, in piles, in hands or set aside, and delivered. */
    const all = (sim: Simulation, g: number) => {
      const s = log(sim);
      const held = s.pState.filter(
        (st, i) => (st === Porter.Carry || st === Porter.Collect) && s.pGood[i] === g,
      ).length;
      const inStock = [...s.dStock, ...s.sPile].reduce((n, row) => n + (row[g] ?? 0), 0);
      const given = p(sim).delivered.reduce((n, e) => n + (e.good === s.goods[g] ? e.amount : 0), 0);
      return held + inStock + given;
    };
    const settled = (s: LogisticsState) => [...s.dInbound, ...s.dIncoming].flat().every((n) => n === 0);

    it('brings goods a busy depot has no porter for, and only then', () => {
      const got = (relayFetch: boolean) => {
        const { sim, net } = setup({ relayFetch });
        const site = net.addSite(36, 31);
        net.request(site, 'ore', 2);
        run(sim, 1500);
        return units(p(sim).delivered, site, 'ore');
      };
      expect(got(false)).toBe(0);
      expect(got(true)).toBe(2);
    });

    it('leaves it to the porters of the depot that has the goods while one is in', () => {
      const { sim, s, net } = setup();
      command(sim, 'logistics/setPorters', { depot: 0, count: 2 });
      run(sim, 1);
      // Nothing left to do at home: both of its porters come in.
      s.rOpen.fill(0);
      until(sim, () => s.pState.every((st) => st === Porter.Idle || st === Porter.Gone));
      net.request(net.addSite(36, 31), 'ore', 1);
      run(sim, 1);
      expect(s.pState[porterOf(s, 1)]).toBe(Porter.Idle);
      expect(s.dInbound[1]).toContain(1);
    });

    it('goes one depot at a time, each fetching to its own', () => {
      const { sim, s, net } = setup({}, [20, 33, 46]);
      const site = net.addSite(49, 31);
      net.request(site, 'ore', 1);
      run(sim, 1);
      // The next depot on the way sends its porter, not the one that asked.
      expect(s.pState[porterOf(s, 1)]).toBe(Porter.Collect);
      expect(s.pDest[porterOf(s, 1)]).toBe(1);
      expect(s.pState[porterOf(s, 2)]).toBe(Porter.Idle);
      run(sim, 1500);
      expect(units(p(sim).delivered, site, 'ore')).toBe(1);
      expect(settled(s)).toBe(true);
    });

    it('says how many of a depot’s porters are out fetching', () => {
      const { sim, s, net } = setup();
      const fetching = () => (sim.query('depots', []) as { fetching?: number }[]).map((d) => d.fetching ?? 0);
      expect(fetching()).toEqual([0, 0]);
      net.request(net.addSite(36, 31), 'ore', 1);
      run(sim, 1);
      expect(fetching()).toEqual([0, 1]);
      until(sim, () => s.pState[porterOf(s, 1)] === Porter.Carry);
      expect(fetching()).toEqual([0, 1]);
      until(sim, () => s.pDestKind[porterOf(s, 1)] !== 2);
      expect(fetching()).toEqual([0, 0]);
    });

    it('loses and doubles nothing when a depot goes or is cut off while someone is fetching', () => {
      for (const when of [Porter.Collect, Porter.Carry]) {
        // The depot in the middle goes: its porter, with whatever it carried.
        const mid = setup({}, [20, 33, 46]);
        const site = mid.net.addSite(49, 31);
        mid.net.request(site, 'ore', 1);
        until(mid.sim, () => mid.s.pState[porterOf(mid.s, 1)] === when);
        const before = all(mid.sim, mid.ore);
        command(mid.sim, 'logistics/removeDepot', { depot: 1 });
        run(mid.sim, 1);
        // A unit still on the shelf stays; one in hand goes with the porter, as ever.
        expect(all(mid.sim, mid.ore)).toBe(before - (when === Porter.Carry ? 1 : 0));
        expect(settled(mid.s)).toBe(true);
        // Cut off now, and served again when a depot joins them.
        command(mid.sim, 'logistics/placeDepot', { col: 33, row: 30 });
        run(mid.sim, 3000);
        expect(units(p(mid.sim).delivered, site, 'ore')).toBe(1);
        expect(settled(mid.s)).toBe(true);

        // The depot that asked goes: the unit still comes in where it was bound for.
        const end = setup({}, [20, 33, 46]);
        end.net.request(end.net.addSite(49, 31), 'ore', 1);
        until(end.sim, () => end.s.pState[porterOf(end.s, 1)] === when);
        const there = all(end.sim, end.ore);
        command(end.sim, 'logistics/removeDepot', { depot: 2 });
        run(end.sim, 1500);
        expect(all(end.sim, end.ore)).toBe(there);
        expect(end.s.dStock[1]![end.ore]).toBe(1);
        expect(settled(end.s)).toBe(true);
      }
    });

    it('leaves a unit set aside with the rest when its depot falls to ruin', () => {
      const { sim, s, ore, net } = setup();
      net.request(net.addSite(36, 31), 'ore', 1);
      run(sim, 1);
      expect(s.pState[porterOf(s, 1)]).toBe(Porter.Collect);
      const carried = s.pState[porterOf(s, 0)] === Porter.Carry ? 1 : 0;
      const before = all(sim, ore);
      p(sim).ruin({ col: 20, row: 30 });
      run(sim, 1);
      expect(s.dLevel[0]).toBe(-1);
      expect(all(sim, ore)).toBe(before - carried);
      expect(s.pState[porterOf(s, 1)]).toBe(Porter.Home);
    });

    it('leaves food set aside in the ruin too, as old as it was', () => {
      const { sim, s, net } = setup();
      const fish = goodId(sim, 'fish');
      add(s.dStock, 0, fish, 3);
      net.spoil!(new Map([['fish', 8]]), 5);
      net.request(net.addSite(36, 31), 'fish', 1);
      run(sim, 1);
      expect(s.pGood[porterOf(s, 1)]).toBe(fish);
      expect(s.dStock[0]![fish]).toBe(2);
      net.spoil!(new Map([['fish', 8]]), 6);
      p(sim).ruin({ col: 20, row: 30 });
      run(sim, 1);
      expect(all(sim, fish)).toBe(3);
      // In store since day 5, so all of it goes bad together.
      net.spoil!(new Map([['fish', 8]]), 13);
      expect(all(sim, fish)).toBe(0);
    });
  });

  it('stores a good a depot denies at a neighbour that allows it', () => {
    const sim = makeSim({ logistics: { startStock: [] } });
    command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
    command(sim, 'logistics/placeDepot', { col: 43, row: 30 });
    run(sim, 1);
    command(sim, 'network/setLine', { network: 0, good: 'planks', min: 50, max: 50 });
    command(sim, 'logistics/setStoreRule', { depot: 0, good: 'planks', rule: 'deny' });
    run(sim, 1);
    const { net } = p(sim);
    const sawmill = net.addSite(27, 30);
    expect(log(sim).sDepot[sawmill]).toBe(0);
    net.offer(sawmill, 'planks', 4);
    net.offer(sawmill, 'logs', 2);
    command(sim, 'network/setLine', { network: 0, good: 'logs', min: 50, max: 50 });
    run(sim, 1500);
    const s = log(sim);
    const planks = s.goods.indexOf('planks');
    const logs = s.goods.indexOf('logs');
    expect(units(p(sim).pickedUp, sawmill, 'planks')).toBe(4);
    expect(s.dStock[0]![planks] ?? 0).toBe(0);
    expect(s.dStock[1]![planks]).toBe(4);
    // Other goods still go to the nearest depot.
    expect(s.dStock[0]![logs]).toBe(2);
    const snap = sim.snapshot().modules['logistics'] as { depots: { rules: object }[] };
    expect(snap.depots[0]!.rules).toEqual({ planks: 'deny' });
  });

  it('leaves a denied good at the doorstep when no depot nearby takes it', () => {
    const sim = makeSim({ logistics: { startStock: [] } });
    command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
    command(sim, 'logistics/placeDepot', { col: 43, row: 30 });
    run(sim, 1);
    command(sim, 'network/setLine', { network: 0, good: 'planks', min: 50, max: 50 });
    command(sim, 'logistics/setStoreRule', { depot: 0, good: 'planks', rule: 'deny', network: true });
    run(sim, 1);
    const { net } = p(sim);
    const sawmill = net.addSite(27, 30);
    net.offer(sawmill, 'planks', 3);
    run(sim, 800);
    expect(units(p(sim).pickedUp, sawmill, 'planks')).toBe(0);
    // A building that asks still gets them straight from the doorstep.
    const builder = net.addSite(33, 31);
    net.request(builder, 'planks', 2);
    run(sim, 800);
    expect(units(p(sim).delivered, builder, 'planks')).toBe(2);
  });

  it('keeps denied stock until it is used, and clears it out on request', () => {
    const sim = makeSim({ logistics: { startStock: [] } });
    command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
    command(sim, 'logistics/placeDepot', { col: 43, row: 30 });
    run(sim, 1);
    command(sim, 'network/addStock', { network: 0, good: 'stone', amount: 6 });
    command(sim, 'logistics/setStoreRule', { depot: 0, good: 'stone', rule: 'deny' });
    run(sim, 600);
    const s = log(sim);
    const stone = s.goods.indexOf('stone');
    expect(s.dStock[0]![stone]).toBe(6);

    command(sim, 'logistics/setStoreRule', { depot: 0, good: 'stone', rule: 'clear' });
    run(sim, 1500);
    expect(s.dStock[0]![stone]).toBe(0);
    expect(s.dStock[1]![stone]).toBe(6);
    expect(p(sim).net.stock(0, 'stone')).toBe(6);

    // Back to allow: nothing moves back on its own.
    command(sim, 'logistics/setStoreRule', { depot: 0, good: 'stone', rule: 'allow' });
    run(sim, 600);
    expect(s.dStock[1]![stone]).toBe(6);
  });

  it('hashes games without store rules as before', () => {
    const sim = makeSim();
    command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
    run(sim, 2);
    const before = sim.hash();
    delete log(sim).dRule;
    expect(sim.hash()).toBe(before);
    // An old save without rules still runs.
    run(sim, 50);
    command(sim, 'logistics/setStoreRule', { depot: 0, good: 'logs', rule: 'deny' });
    run(sim, 1);
    expect(log(sim).dRule![0]).toBeDefined();
  });

  describe('depot types', () => {
    const MOUNTAIN = {
      depotTypes: [
        {
          type: 'mountain-depot',
          levels: [
            { radius: 3, storage: 20, porterSlots: 2 },
            { radius: 4, storage: 30, porterSlots: 3 },
          ],
        },
      ],
    };
    const starts: { site: number; kind: string }[] = [];
    const sites = defineModule<object, object>({
      id: 'sites',
      defaults: {},
      init: () => ({}),
      on: { 'construction/start': (_s, e) => void starts.push({ site: e.site, kind: e.kind }) },
      commands: { 'sites/finish': (_s, d, ctx) => ctx.emit('construction/finished', { site: d as number }) },
      hash: () => {},
    });

    it("sizes a typed depot by its type's levels and upgrades it within them", () => {
      const sim = makeSim({ logistics: MOUNTAIN });
      command(sim, 'logistics/placeDepot', { col: 30, row: 30, type: 'mountain-depot' });
      command(sim, 'logistics/placeDepot', { col: 50, row: 30 });
      run(sim, 2);
      const s = log(sim);
      expect(s.dType).toEqual([1, 0]);
      expect(s.dStaff[0]).toBe(2);
      const { net } = p(sim);
      expect(net.networkOf(net.addSite(33, 30))).toBe(0);
      expect(net.networkOf(net.addSite(34, 30))).toBe(-1);
      const snap = sim.snapshot().modules['logistics'] as { depots: { type?: string; radius: number }[] };
      expect(snap.depots.map((d) => [d.type, d.radius])).toEqual([
        ['mountain-depot', 3],
        [undefined, 6],
      ]);
      command(sim, 'logistics/upgradeDepot', { depot: 0 });
      command(sim, 'logistics/upgradeDepot', { depot: 0 });
      run(sim, 2);
      expect(s.dLevel[0]).toBe(1);
      expect(s.dStaff[0]).toBe(3);
      expect(net.networkOf(net.addSite(34, 30))).toBe(0);
    });

    it('turns down an unknown depot type', () => {
      const sim = makeSim({ logistics: MOUNTAIN });
      command(sim, 'logistics/placeDepot', { col: 30, row: 30, type: 'sky-depot' });
      run(sim, 2);
      expect(log(sim).dLevel).toEqual([]);
    });

    it("builds a typed depot as a site of its type's kind and keeps the type when finished", () => {
      starts.length = 0;
      const sim = new Simulation({
        seed: 1,
        modules: [timeModule, worldModule, pathfindingModule, fullBunksModule, logisticsModule, probe, sites],
        config: [
          {
            time: { ticksPerDay: 200, daysPerSeason: 5 },
            world: { widthChunks: 2, heightChunks: 2, generator: 'flat' },
            pathfinding: { profiles: [PORTER] },
          },
          { logistics: { ...MOUNTAIN, constructDepots: true } },
        ],
      });
      command(sim, 'logistics/placeDepot', { col: 20, row: 20 });
      command(sim, 'logistics/placeDepot', { col: 30, row: 30, type: 'mountain-depot' });
      run(sim, 1);
      expect(starts.map((x) => x.kind)).toEqual(['depot', 'mountain-depot']);
      const snap = () =>
        sim.snapshot().modules['logistics'] as { building: { radius: number; type?: string }[] };
      expect(snap().building).toEqual([
        { col: 20, row: 20, radius: 6 },
        { col: 30, row: 30, radius: 3, type: 'mountain-depot' },
      ]);
      sim.enqueue({ tick: sim.tick, player: 0, type: 'sites/finish', data: starts[1]!.site });
      sim.enqueue({ tick: sim.tick, player: 0, type: 'sites/finish', data: starts[0]!.site });
      run(sim, 2);
      expect(log(sim).dType).toEqual([1, 0]);
    });

    it('looks for a way to a depot site it cannot reach once a day, not every tick', () => {
      starts.length = 0;
      const sim = new Simulation({
        seed: 1,
        modules: [timeModule, worldModule, pathfindingModule, fullBunksModule, logisticsModule, probe, sites],
        config: [
          {
            time: { ticksPerDay: 200, daysPerSeason: 5 },
            world: { widthChunks: 2, heightChunks: 2, generator: 'flat', cliffStep: 4 },
            pathfinding: { profiles: [PORTER] },
            logistics: { constructDepots: true },
          },
        ],
      });
      // A plateau with no way up, from column 50 on.
      const { height } = sim.stateOf<{ height: DenseLayerWriter }>('world');
      const plateau = (h: number) => {
        for (let row = 0; row < 128; row++) for (let col = 50; col < 128; col++) height.set(col, row, h);
      };
      plateau(8);
      command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
      run(sim, 1);
      sim.enqueue({ tick: sim.tick, player: 0, type: 'sites/finish', data: starts[0]!.site });
      run(sim, 2);
      const s = log(sim);
      add(s.dStock, 0, goodId(sim, 'planks'), 5);
      command(sim, 'logistics/placeDepot', { col: 70, row: 30 });
      run(sim, 2);
      const far = starts[1]!.site;

      const { service } = sim.stateOf<PathfindingState>('pathfinding');
      const route = service!.route.bind(service);
      let searches = 0;
      service!.route = (...args) => (searches++, route(...args));
      p(sim).net.request(far, 'planks', 2);
      run(sim, 500);
      expect(searches).toBe(1);
      run(sim, 600);
      expect(searches).toBe(2);
      expect(units(p(sim).delivered, far, 'planks')).toBe(0);

      // A way up opens: the goods come.
      plateau(0);
      for (let c = 0; c < 4; c++) service!.invalidate(c);
      run(sim, 1500);
      expect(units(p(sim).delivered, far, 'planks')).toBe(2);
      expect(s.noWay?.size).toBe(0);
    });

    it('keeps two depots linked when the way round lies outside the smaller one’s field', () => {
      const sim = makeSim({
        world: { cliffStep: 4 },
        logistics: {
          depotLevels: [
            { radius: 6, storage: 80, porterSlots: 4 },
            { radius: 10, storage: 80, porterSlots: 4 },
          ],
        },
      });
      // A wall between the depots, 19 tiles to either side: only the bigger field reaches its ends.
      const { height } = sim.stateOf<{ height: DenseLayerWriter }>('world');
      for (let row = 11; row <= 49; row++) height.set(37, row, 40);
      command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
      command(sim, 'logistics/placeDepot', { col: 42, row: 30 });
      run(sim, 2);
      command(sim, 'logistics/upgradeDepot', { depot: 0 });
      run(sim, 2);
      const s = log(sim);
      expect(s.dLevel).toEqual([1, 0]);
      expect(s.fields[0]!.costAt(42, 30)).toBeGreaterThan(0);
      expect(s.fields[1]!.costAt(30, 30)).toBe(-1);

      add(s.dStock, 0, goodId(sim, 'planks'), 5);
      const { net } = p(sim);
      const site = net.addSite(44, 30);
      net.request(site, 'planks', 2);
      run(sim, 2000);
      expect(units(p(sim).delivered, site, 'planks')).toBe(2);
    });

    it('hashes games without typed depots as before', () => {
      const sim = makeSim({ logistics: MOUNTAIN });
      command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
      run(sim, 2);
      expect(log(sim).dType).toBeUndefined();
      const plain = makeSim();
      command(plain, 'logistics/placeDepot', { col: 30, row: 30 });
      run(plain, 2);
      expect(sim.hash()).toBe(plain.hash());
    });
  });

  describe('add-ons: warehouses and porter lodges', () => {
    const ADDONS = {
      depotLevels: [
        { radius: 6, storage: 4, porterSlots: 1 },
        { radius: 8, storage: 4, porterSlots: 1 },
      ],
      depotTypes: [
        { type: 'warehouse', addOn: true, levels: [{ radius: 0, storage: 50, porterSlots: 0 }] },
        { type: 'porter-lodge', addOn: true, levels: [{ radius: 0, storage: 0, porterSlots: 3 }] },
      ],
    };
    const snapDepots = (sim: Simulation) =>
      (
        sim.snapshot().modules['logistics'] as {
          depots: { id: number; parent?: number; addOns?: number[] }[];
        }
      ).depots;

    it('joins the network of the depot whose area holds it, with no area of its own', () => {
      const sim = makeSim({ logistics: ADDONS });
      command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
      command(sim, 'logistics/placeDepot', { col: 34, row: 30, type: 'warehouse' });
      command(sim, 'logistics/placeDepot', { col: 30, row: 34, type: 'porter-lodge' });
      run(sim, 2);
      const s = log(sim);
      expect(s.dNetwork.slice(0, 3)).toEqual([0, 0, 0]);
      expect(s.dStaff.slice(0, 3)).toEqual([1, 0, 3]);
      expect(snapDepots(sim).map((d) => [d.id, d.parent, d.addOns])).toEqual([
        [0, undefined, [1, 2]],
        [1, 0, undefined],
        [2, 0, undefined],
      ]);
      const { net, world } = p(sim);
      // The warehouse doesn't stretch the area: a tile 7 from the depot is still outside.
      expect(net.networkOf(net.addSite(39, 30))).toBe(-1);
      // Add-ons go only inside a depot's area.
      expect(world.canBuild(50, 50, 'depot', 'warehouse')).toBe('no-depot');
      expect(world.canBuild(50, 50, 'depot')).toBeNull();
      expect(world.canBuild(26, 27, 'depot', 'porter-lodge')).toBeNull();
    });

    it('stores piles in the nearest warehouse and counts its stock as network stock', () => {
      const sim = makeSim({ logistics: ADDONS });
      command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
      command(sim, 'logistics/placeDepot', { col: 34, row: 30, type: 'warehouse' });
      command(sim, 'network/setLine', { network: 0, good: 'planks', min: 0, max: 40 });
      run(sim, 2);
      const { net } = p(sim);
      const mill = net.addSite(35, 32);
      net.offer(mill, 'planks', 10);
      run(sim, 1500);
      const s = log(sim);
      const g = s.goodIndex.get('planks')!;
      // Next to the mill, the warehouse takes it all; the depot (4 room) gets none.
      expect(s.dStock[1]![g]).toBe(10);
      expect(s.dStock[0]![g] ?? 0).toBe(0);
      expect(net.stock(0, 'planks')).toBe(10);
    });

    it('delivers from warehouse stock, the porter walking over to fetch it', () => {
      const sim = makeSim({ logistics: ADDONS });
      command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
      command(sim, 'logistics/placeDepot', { col: 34, row: 30, type: 'warehouse' });
      run(sim, 2);
      const s = log(sim);
      add(s.dStock, 1, goodId(sim, 'stone'), 5);
      const { net } = p(sim);
      const site = net.addSite(27, 33);
      net.request(site, 'stone', 3);
      let collected = false;
      for (let i = 0; i < 800; i++) {
        run(sim, 1);
        if (s.pState.includes(Porter.Collect)) collected = true;
      }
      expect(collected).toBe(true);
      expect(units(p(sim).delivered, site, 'stone')).toBe(3);
      expect(s.dStock[1]![goodId(sim, 'stone')]).toBe(2);
    });

    it("lets lodge porters serve the depot's area from the lodge, home again after", () => {
      const sim = makeSim({
        logistics: { ...ADDONS, depotLevels: [{ radius: 6, storage: 4, porterSlots: 0 }] },
      });
      command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
      command(sim, 'logistics/placeDepot', { col: 33, row: 33, type: 'porter-lodge' });
      run(sim, 2);
      const s = log(sim);
      expect(s.dStaff.slice(0, 2)).toEqual([0, 3]);
      const { net } = p(sim);
      const a = net.addSite(34, 33);
      const b = net.addSite(27, 27);
      net.offer(a, 'logs', 2);
      net.request(b, 'logs', 2);
      run(sim, 1);
      // They set out from the lodge, not the depot.
      const out = s.pState.map((st, i) => (st === Porter.Fetch ? s.pDepot[i] : -1)).filter((d) => d >= 0);
      expect(out).toEqual([1, 1]);
      run(sim, 800);
      expect(units(p(sim).delivered, b, 'logs')).toBe(2);
      // All home in the lodge.
      expect(s.pState.filter((st) => st === Porter.Idle).length).toBe(3);
      for (let i = 0; i < s.pState.length; i++)
        if (s.pState[i] === Porter.Idle) expect(s.pTile[i]).toBe(33 * s.width + 33);
    });

    it('goes idle outside every area: lodge porters leave, stock stays; back when a depot covers it', () => {
      const sim = makeSim({ logistics: ADDONS });
      command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
      command(sim, 'logistics/placeDepot', { col: 34, row: 30, type: 'warehouse' });
      command(sim, 'logistics/placeDepot', { col: 30, row: 34, type: 'porter-lodge' });
      command(sim, 'logistics/placeDepot', { col: 60, row: 60 });
      run(sim, 2);
      const s = log(sim);
      add(s.dStock, 1, goodId(sim, 'stone'), 5);
      command(sim, 'logistics/removeDepot', { depot: 0 });
      run(sim, 2);
      expect(s.dParent.slice(1, 3)).toEqual([-1, -1]);
      expect(s.dNetwork.slice(1, 3)).toEqual([-1, -1]);
      expect(s.dStaff[2]).toBe(0);
      expect(s.dStock[1]![goodId(sim, 'stone')]).toBe(5);
      expect(p(sim).net.stock(3, 'stone')).toBe(0);
      command(sim, 'logistics/placeDepot', { col: 31, row: 31 });
      run(sim, 2);
      expect(s.dParent.slice(1, 3)).toEqual([4, 4]);
      expect(s.dStaff[2]).toBe(3);
      expect(p(sim).net.stock(4, 'stone')).toBe(5);
    });

    it('keeps add-ons out of the relay graph and relays warehouse stock to another depot', () => {
      const sim = makeSim({ logistics: ADDONS });
      command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
      command(sim, 'logistics/placeDepot', { col: 33, row: 31, type: 'warehouse' });
      command(sim, 'logistics/placeDepot', { col: 43, row: 30 });
      run(sim, 2);
      const s = log(sim);
      expect([...s.netAreas]).toEqual([[0, [0, 2]]]);
      add(s.dStock, 1, goodId(sim, 'iron'), 2);
      const { net } = p(sim);
      const smith = net.addSite(46, 32);
      net.request(smith, 'iron', 2);
      run(sim, 2000);
      expect(units(p(sim).delivered, smith, 'iron')).toBe(2);
    });

    it('clears a warehouse out to the depot on request', () => {
      const sim = makeSim({
        logistics: { ...ADDONS, depotLevels: [{ radius: 6, storage: 20, porterSlots: 2 }] },
      });
      command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
      command(sim, 'logistics/placeDepot', { col: 34, row: 30, type: 'warehouse' });
      run(sim, 2);
      const s = log(sim);
      const g = goodId(sim, 'fish');
      add(s.dStock, 1, g, 3);
      command(sim, 'logistics/setStoreRule', { depot: 1, good: 'fish', rule: 'clear' });
      run(sim, 600);
      expect(s.dStock[1]![g]).toBe(0);
      expect(s.dStock[0]![g]).toBe(3);
    });

    describe('a store that gets too full', () => {
      const overflow = { atPercent: 90, toPercent: 50, types: ['warehouse'], hq: true };
      const setup = (more: object = {}) => {
        const sim = makeSim({
          logistics: {
            ...ADDONS,
            depotLevels: [{ radius: 6, storage: 20, porterSlots: 2 }],
            overflow,
            ...more,
          },
        });
        command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
        command(sim, 'logistics/placeDepot', { col: 42, row: 30 });
        command(sim, 'logistics/placeDepot', { col: 44, row: 32, type: 'warehouse' });
        run(sim, 2);
        return { sim, s: log(sim), held: (d: number) => log(sim).dStock[d]!.reduce((a, n) => a + n, 0) };
      };

      it('carries the biggest surplus to the nearest warehouse with room, down to toPercent', () => {
        const { sim, s, held } = setup();
        add(s.dStock, 0, goodId(sim, 'stone'), 14);
        add(s.dStock, 0, goodId(sim, 'fish'), 4);
        run(sim, 4000);
        expect(held(0)).toBe(10);
        expect(s.dStock[0]![goodId(sim, 'fish')]).toBe(4);
        expect(s.dStock[2]![goodId(sim, 'stone')]).toBe(8);
        expect(held(1)).toBe(0);
        expect(s.dOver).toEqual([0]);
      });

      it('leaves a store below atPercent alone, and one with nowhere to send to', () => {
        const below = setup();
        add(below.s.dStock, 0, goodId(below.sim, 'stone'), 17);
        run(below.sim, 1500);
        expect(below.held(0)).toBe(17);
        const none = setup({ overflow: { ...overflow, types: [], hq: true } });
        add(none.s.dStock, 0, goodId(none.sim, 'stone'), 20);
        run(none.sim, 1500);
        expect(none.held(0)).toBe(20);
      });

      it('gets emptied even while the area keeps every porter busy', () => {
        const { sim, s, held } = setup({ depotLevels: [{ radius: 6, storage: 20, porterSlots: 1 }] });
        const { net } = p(sim);
        const a = net.addSite(27, 27);
        const b = net.addSite(33, 33);
        net.offer(a, 'logs', 500);
        net.request(b, 'logs', 500);
        add(s.dStock, 0, goodId(sim, 'stone'), 20);
        run(sim, 3000);
        expect(held(0)).toBeLessThan(18);
        expect(units(p(sim).delivered, b, 'logs')).toBeGreaterThan(0);
      });

      it('keeps what its own area asks for', () => {
        const { sim, s } = setup({ depotLevels: [{ radius: 6, storage: 20, porterSlots: 0 }] });
        const { net } = p(sim);
        const site = net.addSite(27, 27);
        add(s.dStock, 0, goodId(sim, 'stone'), 20);
        net.request(site, 'stone', 20);
        command(sim, 'logistics/setPorters', { depot: 0, count: 0 });
        run(sim, 500);
        expect(s.dStock[0]![goodId(sim, 'stone')]).toBe(20);
      });
    });

    it("takes a unit from a full doorstep into a warehouse nearby, carried by the building's worker", () => {
      const sim = makeSim({ logistics: { ...ADDONS, dropIn: { radius: 3, types: ['warehouse'] } } });
      command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
      command(sim, 'logistics/placeDepot', { col: 34, row: 30, type: 'warehouse' });
      run(sim, 2);
      const { net } = p(sim);
      const near = net.addSite(35, 32);
      const far = net.addSite(26, 30);
      net.offer(near, 'bricks', 3);
      net.offer(far, 'bricks', 3);
      const ticks = net.dropIn!(near, 'bricks');
      expect(ticks).toBeGreaterThan(0);
      expect(log(sim).sPile[near]![log(sim).goodIndex.get('bricks')!]).toBe(2);
      // Too far from any warehouse, or a good nobody has: nothing.
      expect(net.dropIn!(far, 'bricks')).toBe(0);
      expect(net.dropIn!(near, 'gold')).toBe(0);
      const s = log(sim);
      const g = s.goodIndex.get('bricks')!;
      expect(s.dIncoming[1]![g]).toBe(1);
      expect(net.stock(0, 'bricks')).toBe(1);
      run(sim, ticks);
      expect(s.dStock[1]![g]).toBe(1);
      expect(s.dIncoming[1]![g]).toBe(0);
    });

    it('turns down an add-on with an area in the config', () => {
      expect(() =>
        makeSim({
          logistics: {
            depotTypes: [{ type: 'w', addOn: true, levels: [{ radius: 2, storage: 5, porterSlots: 0 }] }],
          },
        }),
      ).toThrow(/radius must be 0/);
    });

    it('is deterministic with add-ons', () => {
      const hash = () => {
        const sim = makeSim({ logistics: ADDONS }, 5);
        command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
        command(sim, 'logistics/placeDepot', { col: 34, row: 30, type: 'warehouse' });
        command(sim, 'logistics/placeDepot', { col: 30, row: 34, type: 'porter-lodge' });
        command(sim, 'logistics/placeDepot', { col: 42, row: 32 });
        command(sim, 'network/setLine', { network: 0, good: 'logs', min: 0, max: 30 });
        run(sim, 1);
        const { net } = p(sim);
        const a = net.addSite(26, 27);
        const b = net.addSite(45, 35);
        for (let i = 0; i < 20; i++) {
          net.offer(a, 'logs', 3);
          net.request(b, 'logs', 2);
          run(sim, 60);
        }
        return sim.hash();
      };
      expect(hash()).toBe(hash());
    });
  });

  it('is deterministic', () => {
    const hash = () => {
      const sim = makeSim({}, 9);
      command(sim, 'logistics/placeDepot', { col: 30, row: 30 });
      command(sim, 'logistics/placeDepot', { col: 43, row: 33 });
      run(sim, 1);
      const { net } = p(sim);
      const a = net.addSite(26, 27);
      const b = net.addSite(47, 36);
      command(sim, 'network/setLine', { network: 0, good: 'logs', min: 50, max: 50 });
      for (let i = 0; i < 20; i++) {
        net.offer(a, 'logs', 3);
        net.request(b, 'logs', 2);
        run(sim, 60);
      }
      return sim.hash();
    };
    expect(hash()).toBe(hash());
  });
});
