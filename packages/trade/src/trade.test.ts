import { fullBunksModule, logisticsModule } from '@game/logistics';
import { pathfindingModule } from '@game/pathfinding';
import { fixedWorkforceModule } from '@game/production';
import { Simulation, type ConfigLayer } from '@game/sim';
import { timeModule } from '@game/time';
import { worldModule } from '@game/world';
import { describe, expect, it } from 'vitest';
import { Caravan, tradeModule, type TradeState, type TradeWait } from './index';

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
    modules: [
      timeModule,
      worldModule,
      pathfindingModule,
      fullBunksModule,
      logisticsModule,
      fixedWorkforceModule,
      tradeModule,
    ],
    config: [
      {
        time: { ticksPerDay: 200, daysPerSeason: 5 },
        world: { widthChunks: 2, heightChunks: 2, generator: 'flat' },
        pathfinding: { profiles: [PORTER] },
        trade: { planEvery: 10 },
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
const trade = (sim: Simulation) => sim.stateOf<TradeState>('trade');
const stock = (sim: Simulation, network: number, good: string) =>
  (sim.query('stock', [String(network)]) as { good: string; stock: number }[]).find((l) => l.good === good)
    ?.stock ?? 0;

/**
 * Network A (depot 0 at 20,30) and network B (depot 1 at 50,30), far enough
 * apart not to touch, each with a trade house: house 0 in A, house 1 in B.
 */
function twoNetworks(sim: Simulation): void {
  command(sim, 'logistics/placeDepot', { col: 20, row: 30 });
  command(sim, 'logistics/placeDepot', { col: 50, row: 30 });
  run(sim, 1);
  command(sim, 'trade/placeHouse', { col: 23, row: 30 });
  command(sim, 'trade/placeHouse', { col: 47, row: 30 });
  run(sim, 1);
}

/** Network ids are the lowest depot id in each network. */
const A = 0;
const B = 1;

describe('trade', () => {
  it('places trade houses only inside a depot area and staffs their caravans', () => {
    const sim = makeSim();
    twoNetworks(sim);
    command(sim, 'trade/placeHouse', { col: 100, row: 100 });
    run(sim, 20);
    const s = trade(sim);
    expect(s.hAlive).toEqual([1, 1]);
    expect(s.hDrivers).toEqual([2, 2]);
    expect(s.cState.filter((st) => st === Caravan.Idle)).toHaveLength(4);
    expect(sim.query('trade-houses', [])).toMatchObject([
      { id: 0, network: A },
      { id: 1, network: B },
    ]);
  });

  it('imports what a stock line lacks below Min from a network with surplus, by caravan, without over-ordering', () => {
    const sim = makeSim();
    twoNetworks(sim);
    command(sim, 'network/addStock', { network: B, good: 'iron', amount: 30 });
    command(sim, 'network/setLine', { network: A, good: 'iron', min: 10, max: 10 });
    run(sim, 40);
    // Pulled, and the order counts toward the Min at once.
    expect(sim.query('trade-orders', [])).toMatchObject([
      { from: 1, to: 0, good: 'iron', amount: 6 },
      { from: 1, to: 0, good: 'iron', amount: 4 },
    ]);
    let travelled = false;
    for (let i = 0; i < 1500; i++) {
      sim.step();
      if (trade(sim).cState.includes(Caravan.Out)) travelled = true;
    }
    expect(travelled).toBe(true);
    expect(stock(sim, A, 'iron')).toBe(10);
    expect(stock(sim, B, 'iron')).toBe(20);
    expect(trade(sim).oFrom).toHaveLength(0);
  });

  it('lets one order grow, and sends it off full, or a day after its first piece lay ready', () => {
    /** One piece at a time comes into B, every 60 ticks; A wants far more. Loads of all caravans that left. */
    const loads = (every: number, ticks: number) => {
      const sim = makeSim({ trade: { caravan: { waitTicks: 200 } } });
      twoNetworks(sim);
      command(sim, 'network/setLine', { network: A, good: 'iron', min: 100, max: 100 });
      const left: { tick: number; load: number }[] = [];
      let first = -1;
      for (let i = 0; i < ticks; i++) {
        if (i % every === 0) command(sim, 'network/addStock', { network: B, good: 'iron', amount: 1 });
        const before = [...trade(sim).cState];
        sim.step();
        const s = trade(sim);
        // Never two orders side by side that both have room left.
        expect(s.oAmount.filter((n) => n < 6).length).toBeLessThanOrEqual(1);
        if (first < 0 && s.oGathered[0]! > 0) first = sim.tick;
        s.cState.forEach((st, c) => {
          if (st === Caravan.Out && before[c] === Caravan.Idle)
            left.push({ tick: sim.tick - first, load: s.cAmount[c]! });
        });
      }
      return left;
    };
    // Six pieces, a full load, come within the day: it doesn't wait on.
    const quick = loads(20, 400);
    expect(quick[0]!.load).toBe(6);
    expect(quick[0]!.tick).toBeLessThan(190);
    // Slower: after a day it goes with what is there.
    const slow = loads(60, 400);
    expect(slow[0]!.load).toBeGreaterThan(1);
    expect(slow[0]!.load).toBeLessThan(6);
    expect(Math.abs(slow[0]!.tick - 200)).toBeLessThanOrEqual(2);
  });

  it("never takes stock below the supplier's Min", () => {
    const sim = makeSim();
    twoNetworks(sim);
    command(sim, 'network/addStock', { network: B, good: 'iron', amount: 30 });
    command(sim, 'network/setLine', { network: B, good: 'iron', min: 25, max: 25 });
    command(sim, 'network/setLine', { network: A, good: 'iron', min: 10, max: 10 });
    run(sim, 1500);
    expect(stock(sim, A, 'iron')).toBe(5);
    expect(stock(sim, B, 'iron')).toBe(25);
  });

  it("exports stock between the supplier's Min and Max, and the supplier makes no order back", () => {
    const sim = makeSim();
    twoNetworks(sim);
    command(sim, 'network/addStock', { network: B, good: 'iron', amount: 60 });
    command(sim, 'network/setLine', { network: B, good: 'iron', min: 30, max: 60 });
    command(sim, 'network/setLine', { network: A, good: 'iron', min: 10, max: 10 });
    run(sim, 1500);
    expect(stock(sim, A, 'iron')).toBe(10);
    expect(stock(sim, B, 'iron')).toBe(50);
    // B is below its Max but above its Min: it imports nothing, so nothing goes back.
    expect(trade(sim).oFrom).toHaveLength(0);
  });

  it('imports to Min by default, and to Max when the line says so', () => {
    const sim = makeSim();
    twoNetworks(sim);
    command(sim, 'network/addStock', { network: B, good: 'iron', amount: 60 });
    command(sim, 'network/setLine', { network: A, good: 'iron', min: 6, max: 30 });
    run(sim, 1500);
    expect(stock(sim, A, 'iron')).toBe(6);
    command(sim, 'network/setLine', { network: A, good: 'iron', min: 6, max: 30, toMax: true });
    run(sim, 2500);
    expect(stock(sim, A, 'iron')).toBe(30);
    expect(sim.query('trade-balance', [String(A)])).toMatchObject([
      { good: 'iron', min: 6, max: 30, importTo: 'make', stock: 30, spare: 24 },
    ]);
  });

  it('keeps the two numbers apart: only Keep holds goods back, whatever Make up to says', () => {
    const sim = makeSim();
    twoNetworks(sim);
    command(sim, 'network/addStock', { network: B, good: 'iron', amount: 60 });
    // B makes only 5 but keeps 20: all above 20 may go, though far past Make up to.
    command(sim, 'network/setLine', { network: B, good: 'iron', min: 20, max: 5 });
    // A keeps more than it makes: trade fills it to Keep.
    command(sim, 'network/setLine', { network: A, good: 'iron', min: 50, max: 0 });
    run(sim, 3000);
    expect(stock(sim, B, 'iron')).toBe(20);
    // Stored, not left on the doorstep, although A makes none.
    expect(stock(sim, A, 'iron')).toBe(40);
  });

  it('says why goods wait, on both sides, without changing the game', () => {
    const sim = makeSim();
    twoNetworks(sim);
    const waits = (n: number) => sim.query('trade-waits', [String(n)]) as TradeWait[];
    command(sim, 'network/setLine', { network: A, good: 'iron', min: 10, max: 10 });
    run(sim, 20);
    expect(waits(A)).toMatchObject([{ good: 'iron', way: 'in', why: 'none', short: 10 }]);
    expect(waits(B)).toEqual([]);

    command(sim, 'network/addStock', { network: B, good: 'iron', amount: 31 });
    command(sim, 'network/setLine', { network: B, good: 'iron', min: 40, max: 40 });
    run(sim, 100);
    const hash = sim.hash();
    expect(waits(A)).toEqual([
      { good: 'iron', way: 'in', why: 'kept', short: 10, other: B, keep: 40, stock: 31, promised: 0 },
    ]);
    expect(waits(B)).toMatchObject([
      // B is short of its own Keep, and A holds none.
      { good: 'iron', way: 'in', why: 'none', short: 9 },
      { good: 'iron', way: 'out', why: 'kept', short: 10, other: A, keep: 40, stock: 31 },
    ]);
    expect(sim.hash()).toBe(hash);

    // Free to go: ordered, so nothing waits.
    command(sim, 'network/setLine', { network: B, good: 'iron', min: 0, max: 40 });
    run(sim, 1500);
    expect(stock(sim, A, 'iron')).toBe(10);
    expect(waits(A)).toEqual([]);

    command(sim, 'trade/removeHouse', { house: 0 });
    command(sim, 'network/setLine', { network: A, good: 'iron', min: 20, max: 10 });
    run(sim, 20);
    expect(waits(A)).toMatchObject([{ why: 'no-post', short: 10 }]);
  });

  it('imports nothing when the line says so, whatever its numbers, and still exports', () => {
    const sim = makeSim();
    twoNetworks(sim);
    command(sim, 'network/addStock', { network: B, good: 'iron', amount: 60 });
    command(sim, 'network/setLine', { network: A, good: 'iron', min: 20, max: 40, importTo: 'nothing' });
    // A new number without a word on imports leaves them off.
    run(sim, 1);
    command(sim, 'network/setLine', { network: A, good: 'iron', min: 20, max: 90 });
    run(sim, 1500);
    expect(stock(sim, A, 'iron')).toBe(0);
    expect(sim.query('trade-waits', [String(A)])).toEqual([]);
    expect(sim.query('trade-balance', [String(A)])).toMatchObject([{ importTo: 'nothing', max: 90 }]);
    const off = sim.hash();
    command(sim, 'network/setLine', { network: A, good: 'iron', min: 5, max: 90, importTo: 'keep' });
    command(sim, 'network/setLine', { network: B, good: 'iron', min: 10, max: 0, importTo: 'nothing' });
    run(sim, 1500);
    expect(sim.hash()).not.toBe(off);
    expect(stock(sim, A, 'iron')).toBe(5);
    expect(stock(sim, B, 'iron')).toBe(55);
  });

  it('evens out two hubs instead of passing goods back and forth', () => {
    const sim = makeSim();
    twoNetworks(sim);
    command(sim, 'network/addStock', { network: B, good: 'iron', amount: 20 });
    command(sim, 'network/setLine', { network: A, good: 'iron', min: 0, max: 20, toMax: true });
    command(sim, 'network/setLine', { network: B, good: 'iron', min: 0, max: 20, toMax: true });
    run(sim, 1500);
    expect(stock(sim, A, 'iron')).toBe(10);
    expect(stock(sim, B, 'iron')).toBe(10);
    let orders = 0;
    for (let i = 0; i < 1000; i++) {
      sim.step();
      orders += trade(sim).oFrom.length;
    }
    expect(orders).toBe(0);
  });

  it("replays older saves' Keep commands: available = Min 0, import to Max", () => {
    const sim = makeSim();
    twoNetworks(sim);
    command(sim, 'network/addStock', { network: B, good: 'iron', amount: 30 });
    command(sim, 'network/setKeep', { network: B, good: 'iron', amount: 30, flag: 'available' });
    command(sim, 'network/setLine', { network: A, good: 'iron', min: 10, max: 10 });
    run(sim, 1500);
    expect(stock(sim, A, 'iron')).toBe(10);
    expect(stock(sim, B, 'iron')).toBe(20);
    // B lacks 10 of its Max and imports to Max, but A's line is Min 10 = Max: nothing goes back.
    expect(trade(sim).oFrom).toHaveLength(0);
    expect(sim.query('trade-balance', [String(B)])).toMatchObject([
      { good: 'iron', min: 0, max: 30, importTo: 'make' },
    ]);
  });

  it('trades only between linked houses once a house has links', () => {
    const sim = makeSim();
    twoNetworks(sim);
    command(sim, 'logistics/placeDepot', { col: 20, row: 90 });
    run(sim, 1);
    command(sim, 'trade/placeHouse', { col: 23, row: 90 });
    run(sim, 1);
    command(sim, 'trade/link', { a: 0, b: 2 });
    command(sim, 'network/addStock', { network: B, good: 'iron', amount: 30 });
    command(sim, 'network/setLine', { network: A, good: 'iron', min: 10, max: 10 });
    run(sim, 300);
    expect(stock(sim, A, 'iron')).toBe(0);
    expect(trade(sim).oFrom).toHaveLength(0);

    command(sim, 'trade/link', { a: 0, b: 1 });
    run(sim, 1500);
    expect(stock(sim, A, 'iron')).toBe(10);
  });

  it('serves the higher priority importer first when there is not enough', () => {
    const sim = makeSim();
    twoNetworks(sim);
    command(sim, 'logistics/placeDepot', { col: 50, row: 90 });
    run(sim, 1);
    command(sim, 'trade/placeHouse', { col: 50, row: 87 });
    run(sim, 1);
    command(sim, 'trade/setPriority', { house: 2, priority: 5 });
    command(sim, 'network/addStock', { network: B, good: 'iron', amount: 6 });
    command(sim, 'network/setLine', { network: A, good: 'iron', min: 6, max: 6 });
    command(sim, 'network/setLine', { network: 2, good: 'iron', min: 6, max: 6 });
    run(sim, 1500);
    expect(stock(sim, 2, 'iron')).toBe(6);
    expect(stock(sim, A, 'iron')).toBe(0);
  });

  it('wears the trade route in', () => {
    const sim = makeSim();
    twoNetworks(sim);
    command(sim, 'network/addStock', { network: B, good: 'iron', amount: 60 });
    command(sim, 'network/setLine', { network: A, good: 'iron', min: 60, max: 60 });
    run(sim, 2500);
    // Halfway between the houses, far outside both depot areas: only caravans walk there.
    const tiles = sim.query('wear', ['35', '30', '3']) as { wear: number }[];
    const wear = Math.max(0, ...tiles.map((t) => t.wear));
    expect(wear).toBeGreaterThan(0);
  });

  it('sends goods back when the importing house is removed', () => {
    const sim = makeSim();
    twoNetworks(sim);
    command(sim, 'network/addStock', { network: B, good: 'iron', amount: 30 });
    command(sim, 'network/setLine', { network: A, good: 'iron', min: 10, max: 10 });
    command(sim, 'network/setLine', { network: B, good: 'iron', min: 1, max: 1 });
    run(sim, 15);
    command(sim, 'trade/removeHouse', { house: 0 });
    run(sim, 1500);
    expect(stock(sim, A, 'iron')).toBe(0);
    expect(stock(sim, B, 'iron')).toBe(30);
    expect(trade(sim).oFrom).toHaveLength(0);
  });

  it('is deterministic', () => {
    const play = () => {
      const sim = makeSim({}, 7);
      twoNetworks(sim);
      command(sim, 'network/addStock', { network: B, good: 'iron', amount: 40 });
      command(sim, 'network/setLine', { network: A, good: 'iron', min: 25, max: 25 });
      run(sim, 800);
      return sim.hash();
    };
    expect(play()).toBe(play());
  });
});
