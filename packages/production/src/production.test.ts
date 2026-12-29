import { defineModule, Simulation, type ConfigLayer, type SimModule } from '@game/sim';
import { seasonsModule } from '@game/seasons';
import { timeModule } from '@game/time';
import { worldModule } from '@game/world';
import { describe, expect, it } from 'vitest';
import { parseProduction, type ProductionData } from './data';
import type { InstantNetworkState } from './standIns/instantNetwork';
import {
  createProductionModule,
  fixedWorkforceModule,
  instantNetworkModule,
  Status,
  terrainResourcesModule,
  type ExtensionType,
  type ProductionSnapshot,
  type ProductionState,
} from './index';

const g = (good: string, amount = 1) => ({ good, amount });

/** Extension types for the tests: cheap and quick to build. */
const ext = (id: string, more: Partial<ExtensionType>): ExtensionType => ({
  id,
  name: id,
  cost: [g('planks', 2)],
  ticks: 10,
  workers: 0,
  porters: 0,
  inputSavePercent: 0,
  doorstepBonus: 0,
  bufferBonus: 0,
  ...more,
});
const PLANKS = { defaultMax: 1000, startStock: [g('tools', 20), g('planks', 20)] };
const EXTENSIONS: ExtensionType[] = [
  ext('gear', { inputSavePercent: 20 }),
  ext('shed', { doorstepBonus: 6, bufferBonus: 2 }),
  ext('workplace', { workers: 1 }),
];

/** A small world: woodcutter → sawmill (planks + offcuts), a bakery with swappable fuel, a mine that eats. */
const DATA: ProductionData = parseProduction({
  goods: [
    { id: 'beer', name: 'Beer', group: 'food', endUse: true },
    { id: 'bread', name: 'Bread', group: 'food', endUse: true },
    { id: 'coal', name: 'Coal', group: 'fuel' },
    { id: 'firewood', name: 'Firewood', group: 'fuel' },
    { id: 'fish', name: 'Fish', group: 'food', endUse: true, spoilDays: 2 },
    { id: 'flour', name: 'Flour', group: 'food' },
    { id: 'logs', name: 'Logs', group: 'building' },
    { id: 'meat', name: 'Meat', group: 'food', endUse: true },
    { id: 'offcuts', name: 'Offcuts', group: 'building', endUse: true },
    { id: 'ore', name: 'Ore', group: 'metal', endUse: true },
    { id: 'planks', name: 'Planks', group: 'building', endUse: true },
    { id: 'tools', name: 'Tools', group: 'metal', endUse: true },
  ],
  buildings: [
    { id: 'bakery', name: 'Bakery', maxWorkers: 2 },
    { id: 'mine', name: 'Mine', maxWorkers: 1, extraction: true, rations: true },
    { id: 'sawmill', name: 'Sawmill', maxWorkers: 1 },
    { id: 'woodcutter', name: 'Woodcutter', maxWorkers: 2, extraction: true },
    { id: 'woodshed', name: 'Woodshed', maxWorkers: 1 },
  ],
  recipes: [
    {
      id: 'bread',
      building: 'bakery',
      workTicks: 10,
      inputs: [[g('flour')], [g('coal'), g('firewood', 2)]],
      outputs: [g('bread')],
    },
    {
      id: 'firewood',
      building: 'woodshed',
      workTicks: 10,
      inputs: [[g('offcuts', 2), g('logs')]],
      outputs: [g('firewood', 2)],
    },
    { id: 'logs', building: 'woodcutter', workTicks: 10, outputs: [g('logs')], resource: 'anywhere' },
    { id: 'ore', building: 'mine', workTicks: 100, outputs: [g('ore')], resource: 'anywhere' },
    {
      id: 'planks',
      building: 'sawmill',
      workTicks: 10,
      inputs: [[g('logs')]],
      outputs: [g('planks', 2)],
      byproducts: [g('offcuts')],
    },
  ],
  rationTiers: [
    {
      id: 'fine',
      name: 'Fine',
      rank: 3,
      speedBonus: 100,
      meal: [[g('bread'), g('fish')], [g('meat')], [g('beer')]],
    },
    { id: 'good', name: 'Good', rank: 2, speedBonus: 50, meal: [[g('bread'), g('fish')], [g('meat')]] },
    { id: 'simple', name: 'Simple', rank: 1, speedBonus: 0, meal: [[g('bread'), g('fish')]] },
  ],
}).data;

const TICKS_PER_DAY = 100;

/** Reaches milestones on command, as the eras or the Charter would. */
const milestones = defineModule<object, object>({
  id: 'testMilestones',
  defaults: {},
  init: () => ({}),
  tick() {},
  commands: {
    'test/milestone'(_s, d, ctx) {
      ctx.emit('unlocks/milestone', { name: (d as { name: string }).name });
    },
  },
  hash() {},
});

function makeSim(
  config: ConfigLayer = {},
  data = DATA,
  seed = 1,
  extra: SimModule<object, object>[] = [],
): Simulation {
  return new Simulation({
    seed,
    modules: [
      timeModule,
      seasonsModule,
      worldModule,
      terrainResourcesModule,
      fixedWorkforceModule,
      instantNetworkModule,
      createProductionModule(data),
      ...extra,
    ],
    config: [
      {
        time: { ticksPerDay: TICKS_PER_DAY, daysPerSeason: 10 },
        world: { widthChunks: 1, heightChunks: 1, generator: 'flat' },
        terrainResources: { everywhere: ['anywhere'] },
        instantNetwork: { defaultMax: 1000, startStock: [g('tools', 20)] },
        production: { toolLifeTicks: 100_000, mealTicks: 1000 },
      },
      config,
    ],
  });
}

let nextTick = 0;
function command(sim: Simulation, type: string, data: unknown): void {
  nextTick = sim.tick;
  sim.enqueue({ tick: nextTick, player: 0, type, data });
}

function run(sim: Simulation, ticks: number): void {
  for (let i = 0; i < ticks; i++) sim.step();
}

const net = (sim: Simulation) => sim.stateOf<InstantNetworkState>('instantNetwork');
const stock = (sim: Simulation, good: string, network = 0) => net(sim).stock.get(`${network}|${good}`) ?? 0;
const building = (sim: Simulation, id = 0) =>
  (sim.snapshot().modules['production'] as ProductionSnapshot).buildings.find((b) => b.id === id)!;
const prod = (sim: Simulation) => sim.stateOf<ProductionState>('production');

function place(sim: Simulation, type: string, col = 5, row = 5): void {
  command(sim, 'production/place', { building: type, col, row });
  sim.step();
}

describe('production', () => {
  it('works until the network holds its Max, then idles', () => {
    const sim = makeSim();
    command(sim, 'network/setLine', { network: 0, good: 'logs', min: 5, max: 5 });
    place(sim, 'woodcutter');
    run(sim, 300);
    expect(stock(sim, 'logs')).toBe(5);
    expect(building(sim).status).toBe(Status.AtMax);
  });

  it('scales output in a straight line with active workers', () => {
    const produced = (workers: number) => {
      const sim = makeSim();
      place(sim, 'woodcutter');
      command(sim, 'production/setWorkers', { id: 0, count: workers });
      run(sim, 400);
      return stock(sim, 'logs');
    };
    const one = produced(1);
    expect(one).toBeGreaterThan(10);
    expect(Math.abs(produced(2) - 2 * one)).toBeLessThanOrEqual(2);
  });

  it('keeps a day-by-day history of what a building made, used and did', () => {
    const sim = makeSim();
    place(sim, 'woodcutter');
    place(sim, 'sawmill', 6, 5);
    run(sim, 3 * TICKS_PER_DAY);
    type Stats = {
      day: number;
      made: Record<string, number[]>;
      used: Record<string, number[]>;
      status: Record<string, number[]>;
    };
    const stats = sim.query('building-stats', ['1']) as Stats;
    expect(stats.day).toBe(3);
    const planks = stats.made['planks']!;
    expect(planks).toHaveLength(4);
    // Day by day, and nothing lost: the history adds up to the stock.
    expect(planks.reduce((a, b) => a + b, 0)).toBe(stock(sim, 'planks'));
    expect(planks[1]).toBeGreaterThan(0);
    expect(stats.used['logs']!.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
    // Every tick of every day is in some status.
    const ticks = Object.values(stats.status).reduce((a, v) => a + v[1]!, 0);
    expect(ticks).toBe(TICKS_PER_DAY);

    // Old days roll off: only the last 12 are kept, and a new day starts empty.
    run(sim, 12 * TICKS_PER_DAY);
    const later = sim.query('building-stats', ['1']) as Stats;
    expect(later.made['planks']).toHaveLength(12);
    expect(later.made['planks']!.reduce((a, b) => a + b, 0)).toBeLessThan(stock(sim, 'planks'));
  });

  it('leaves the state hash alone with statistics', () => {
    const sim = makeSim();
    place(sim, 'woodcutter');
    run(sim, 150);
    const before = sim.hash();
    delete prod(sim).history;
    expect(sim.hash()).toBe(before);
    run(sim, 10);
  });

  it('turns inputs into outputs and byproducts through the network', () => {
    const sim = makeSim();
    place(sim, 'woodcutter');
    place(sim, 'sawmill', 6, 5);
    run(sim, 400);
    expect(stock(sim, 'planks')).toBeGreaterThan(10);
    expect(stock(sim, 'offcuts')).toBeGreaterThan(5);
    expect(stock(sim, 'planks')).toBe(2 * (stock(sim, 'offcuts') + building(sim, 1).doorstep / 3));
  });

  it('has a worker carry a unit into a store nearby when the doorstep is full, then work on', () => {
    // Stands in for a network with a warehouse 3 ticks' walk away: takes a unit off the pile.
    const calls: string[] = [];
    const carrier = defineModule<object, object>({
      id: 'carrier',
      needs: ['network'],
      defaults: {},
      init(ctx) {
        ctx.service('network').dropIn = (site, good) => {
          calls.push(good);
          ctx.emit('network/pickedUp', { site, good, amount: 1 });
          return 6;
        };
        return {};
      },
      hash: () => {},
    });
    const sim = new Simulation({
      seed: 1,
      modules: [
        timeModule,
        seasonsModule,
        worldModule,
        terrainResourcesModule,
        fixedWorkforceModule,
        instantNetworkModule,
        carrier,
        createProductionModule(DATA),
      ],
      config: [
        {
          time: { ticksPerDay: TICKS_PER_DAY, daysPerSeason: 10 },
          world: { widthChunks: 1, heightChunks: 1, generator: 'flat' },
          terrainResources: { everywhere: ['anywhere'] },
          instantNetwork: { defaultMax: 1000, startStock: [g('tools', 20)] },
          production: { toolLifeTicks: 100_000, mealTicks: 1000, dropIn: true },
        },
      ],
    });
    command(sim, 'network/setLine', { network: 0, good: 'offcuts', min: 0, max: 0 });
    command(sim, 'network/addStock', { network: 0, good: 'logs', amount: 100 });
    place(sim, 'sawmill');
    let carrying = 0;
    for (let i = 0; i < 400; i++) {
      run(sim, 1);
      if (building(sim).status === Status.CarryingOut) carrying++;
    }
    // Offcuts pile up (nothing pulls them), so the worker keeps carrying them out instead of stopping.
    expect(calls.length).toBeGreaterThan(3);
    expect(calls.every((x) => x === 'offcuts')).toBe(true);
    expect(carrying).toBeGreaterThanOrEqual(calls.length * 5);
    expect(building(sim).status).not.toBe(Status.DoorstepFull);
  });

  it('piles an unused byproduct on the doorstep until the building stops', () => {
    const sim = makeSim();
    command(sim, 'network/setLine', { network: 0, good: 'offcuts', min: 0, max: 0 });
    command(sim, 'network/addStock', { network: 0, good: 'logs', amount: 100 });
    place(sim, 'sawmill');
    run(sim, 300);
    expect(building(sim).status).toBe(Status.DoorstepFull);
    expect(building(sim).doorstep).toBeGreaterThanOrEqual(6);
    const planks = stock(sim, 'planks');
    run(sim, 100);
    expect(stock(sim, 'planks')).toBe(planks);

    // Once a stock line pulls offcuts, they are taken away and work resumes.
    command(sim, 'network/setLine', { network: 0, good: 'offcuts', min: 50, max: 50 });
    run(sim, 100);
    expect(stock(sim, 'planks')).toBeGreaterThan(planks);
  });

  it('uses the best input it can get, and respects blocked inputs per network', () => {
    const sim = makeSim();
    command(sim, 'network/addStock', { network: 0, good: 'flour', amount: 100 });
    command(sim, 'network/addStock', { network: 0, good: 'coal', amount: 10 });
    command(sim, 'network/addStock', { network: 0, good: 'firewood', amount: 100 });
    command(sim, 'network/setLine', { network: 0, good: 'bread', min: 8, max: 8 });
    place(sim, 'bakery');
    run(sim, 200);
    expect(stock(sim, 'bread')).toBe(8);
    // Coal is preferred; firewood was not touched.
    expect(stock(sim, 'firewood')).toBe(100);

    command(sim, 'production/blockInput', { network: 0, building: 'bakery', good: 'coal', blocked: true });
    command(sim, 'network/setLine', { network: 0, good: 'bread', min: 1000, max: 1000 });
    run(sim, 200);
    expect(stock(sim, 'firewood')).toBeLessThan(100);
    // Coal left in the buffer stays there: blocked goods are not used.
    const coalUsed = 10 - stock(sim, 'coal');
    run(sim, 100);
    expect(10 - stock(sim, 'coal')).toBe(coalUsed);
  });

  it('falls back to the next input when the preferred one runs out', () => {
    const sim = makeSim();
    command(sim, 'network/addStock', { network: 0, good: 'flour', amount: 100 });
    command(sim, 'network/addStock', { network: 0, good: 'coal', amount: 3 });
    command(sim, 'network/addStock', { network: 0, good: 'firewood', amount: 100 });
    place(sim, 'bakery');
    run(sim, 300);
    expect(stock(sim, 'coal')).toBe(0);
    expect(stock(sim, 'bread')).toBeGreaterThan(10);
    // Each bread after the coal ran out burned 2 firewood.
    expect(100 - stock(sim, 'firewood')).toBe(2 * (stock(sim, 'bread') - 3) + firewoodInBuffer(sim));
  });

  it('a sawmill makes firewood from logs while planks are at their Max', () => {
    // As in the base game: firewood is the sawmill's own recipe (offcuts, else logs),
    // so a full plank store never stops it.
    const data: ProductionData = {
      ...DATA,
      recipes: DATA.recipes.map((r) => (r.id === 'firewood' ? { ...r, building: 'sawmill' } : r)),
    };
    const sim = makeSim({}, data);
    command(sim, 'network/setLine', { network: 0, good: 'planks', min: 10, max: 10 });
    command(sim, 'network/setLine', { network: 0, good: 'firewood', min: 20, max: 20 });
    command(sim, 'network/addStock', { network: 0, good: 'planks', amount: 10 });
    command(sim, 'network/addStock', { network: 0, good: 'logs', amount: 100 });
    place(sim, 'sawmill');
    run(sim, 300);
    expect(stock(sim, 'planks')).toBe(10);
    expect(stock(sim, 'firewood')).toBe(20);
    expect(building(sim).status).toBe(Status.AtMax);
  });

  describe('sawmill planks first', () => {
    /** The base game's sawmill: firewood from offcuts, or from logs only once planks are at Max. */
    const sawmillData = (): ProductionData => ({
      ...DATA,
      recipes: DATA.recipes.map((r) =>
        r.id === 'firewood'
          ? { ...r, building: 'sawmill', inputs: [[g('offcuts', 2), { ...g('logs'), onlyAtMax: 'planks' }]] }
          : r,
      ),
    });

    it('turns logs into planks, not firewood, while planks are below their Max', () => {
      const sim = makeSim({}, sawmillData());
      command(sim, 'network/setLine', { network: 0, good: 'planks', min: 40, max: 40 });
      command(sim, 'network/setLine', { network: 0, good: 'firewood', min: 100, max: 100 });
      command(sim, 'network/addStock', { network: 0, good: 'logs', amount: 10 });
      place(sim, 'sawmill');
      run(sim, 400);
      // Every log went into planks; firewood came only from the offcuts.
      expect(stock(sim, 'planks')).toBe(20);
      expect(stock(sim, 'firewood') % 2).toBe(0);
      expect(stock(sim, 'firewood')).toBeLessThanOrEqual(10);
    });

    it('burns logs into firewood once planks are at their Max', () => {
      const sim = makeSim({}, sawmillData());
      command(sim, 'network/setLine', { network: 0, good: 'planks', min: 10, max: 10 });
      command(sim, 'network/setLine', { network: 0, good: 'firewood', min: 20, max: 20 });
      command(sim, 'network/addStock', { network: 0, good: 'planks', amount: 10 });
      command(sim, 'network/addStock', { network: 0, good: 'logs', amount: 100 });
      place(sim, 'sawmill');
      run(sim, 300);
      expect(stock(sim, 'planks')).toBe(10);
      expect(stock(sim, 'firewood')).toBe(20);
    });

    it('makes only what the player leaves switched on', () => {
      const sim = makeSim({}, sawmillData());
      command(sim, 'network/setLine', { network: 0, good: 'planks', min: 100, max: 100 });
      command(sim, 'network/setLine', { network: 0, good: 'firewood', min: 100, max: 100 });
      command(sim, 'network/addStock', { network: 0, good: 'logs', amount: 10 });
      place(sim, 'sawmill');
      command(sim, 'production/setRecipe', { id: 0, recipe: 'planks', on: false });
      run(sim, 300);
      // Planks off: logs go to firewood although planks are far below Max.
      expect(stock(sim, 'planks')).toBe(0);
      expect(stock(sim, 'firewood')).toBe(20);
      expect(building(sim).recipesOff).toEqual(['planks']);
      // The last recipe on stays on.
      command(sim, 'production/setRecipe', { id: 0, recipe: 'firewood', on: false });
      sim.step();
      expect(building(sim).recipesOff).toEqual(['planks']);
      command(sim, 'production/setRecipe', { id: 0, recipe: 'planks', on: true });
      sim.step();
      expect(building(sim).recipesOff).toBeUndefined();
    });

    it('changes the hash only once a recipe is switched off', () => {
      const a = makeSim({}, sawmillData());
      const b = makeSim({}, sawmillData());
      place(a, 'sawmill');
      place(b, 'sawmill');
      expect(a.hash()).toBe(b.hash());
      command(b, 'production/setRecipe', { id: 0, recipe: 'firewood', on: false });
      b.step();
      a.step();
      expect(a.hash()).not.toBe(b.hash());
    });
  });

  it('falls back when a leftover of the preferred input is too little for a cycle', () => {
    // Regression: a sawmill holding 1 offcut (it needs 2) kept asking for offcuts
    // nobody had, and never took the logs in stock. No firewood all winter.
    const sim = makeSim();
    command(sim, 'network/setLine', { network: 0, good: 'offcuts', min: 0, max: 0 });
    command(sim, 'network/addStock', { network: 0, good: 'offcuts', amount: 3 });
    command(sim, 'network/addStock', { network: 0, good: 'logs', amount: 100 });
    place(sim, 'woodshed');
    run(sim, 400);
    expect(stock(sim, 'offcuts')).toBe(0);
    expect(100 - stock(sim, 'logs')).toBeGreaterThan(10);
    expect(stock(sim, 'firewood')).toBeGreaterThan(20);
  });

  it('without a full batch of any alternative, asks for the only one the network makes, or has', () => {
    // A smokehouse in a network with fishers only used to wait for meat for good.
    const smoke = parseProduction({
      goods: ['fish', 'meat', 'smoked', 'tools'].map((id) => ({ id, name: id, group: 'food', endUse: true })),
      buildings: ['fisher', 'hunter', 'smokehouse'].map((id) => ({ id, name: id, maxWorkers: 1 })),
      recipes: [
        { id: 'fish', building: 'fisher', workTicks: 40, inputs: [], outputs: [g('fish')] },
        { id: 'meat', building: 'hunter', workTicks: 40, inputs: [], outputs: [g('meat')] },
        {
          id: 'smoked',
          building: 'smokehouse',
          workTicks: 10,
          inputs: [[g('meat', 2), g('fish', 2)]],
          outputs: [g('smoked')],
        },
      ],
      rationTiers: [],
    }).data;
    const asks = (makers: string[], had: [string, number][] = []) => {
      const sim = makeSim({}, smoke);
      for (const [good, amount] of had) command(sim, 'network/addStock', { network: 0, good, amount });
      makers.forEach((m, i) => place(sim, m, 5 + 4 * i, 10));
      place(sim, 'smokehouse');
      run(sim, 20);
      const of = building(sim, makers.length);
      expect(of.type).toBe('smokehouse');
      return net(sim).reqGood.filter((good) => good !== 'tools');
    };
    expect(new Set(asks(['fisher']))).toEqual(new Set(['fish']));
    expect(new Set(asks(['hunter']))).toEqual(new Set(['meat']));
    // Both made, or neither: the first of the recipe, as before.
    expect(new Set(asks(['fisher', 'hunter']))).toEqual(new Set(['meat']));
    expect(new Set(asks([]))).toEqual(new Set(['meat']));
    // None made: the only one it has.
    expect(new Set(asks([], [['fish', 1]]))).toEqual(new Set(['fish']));
    // What is made wins over a leftover of the other.
    expect(new Set(asks(['fisher'], [['meat', 1]]))).toEqual(new Set(['fish']));
  });

  it('needs a tool per active worker, and tools wear out', () => {
    const sim = makeSim({
      instantNetwork: { startStock: [g('tools', 1)] },
      production: { toolLifeTicks: 50 },
    });
    place(sim, 'woodcutter');
    run(sim, 40);
    // Two workers, one tool: only one works.
    expect(prod(sim).workers[0]).toBe(2);
    run(sim, 100);
    expect(building(sim).status).toBe(Status.NoTools);
    const logs = stock(sim, 'logs');
    expect(logs).toBeGreaterThanOrEqual(4);
    expect(logs).toBeLessThanOrEqual(6);

    command(sim, 'network/addStock', { network: 0, good: 'tools', amount: 2 });
    run(sim, 20);
    expect(building(sim).status).toBe(Status.Working);
  });

  it('keeps tools forever when tool wear is switched off', () => {
    const sim = makeSim({
      instantNetwork: { startStock: [g('tools', 2)] },
      production: { toolLifeTicks: 50, toolWear: false },
    });
    place(sim, 'woodcutter');
    run(sim, 500);
    expect(building(sim).status).toBe(Status.Working);
  });

  describe('fallback tools', () => {
    const data = structuredClone(DATA);
    data.goods.push({ id: 'wooden', name: 'Wooden tools', group: 'metal', endUse: true, spoilDays: 0 });
    const withWood = (startStock: { good: string; amount: number }[], production: object = {}) =>
      makeSim(
        {
          instantNetwork: { startStock },
          production: {
            toolLifeTicks: 100,
            fallbackTools: [{ good: 'wooden', lifeTicks: 25 }],
            ...production,
          },
        },
        data,
      );
    const held = (sim: Simulation, good: string) => {
      const s = prod(sim);
      return s.buffer[0]![s.tables.buildings[s.type[0]!]!.bufferGoods.indexOf(good)]!;
    };

    it('asks for the fallback only while the network has none of the tool good', () => {
      // Tools that last, so nothing wears out while the test looks.
      const lasting = { toolLifeTicks: 10_000, fallbackTools: [{ good: 'wooden', lifeTicks: 10_000 }] };
      const iron = withWood([g('tools', 2), g('wooden', 5)], lasting);
      place(iron, 'woodcutter');
      run(iron, 40);
      expect(building(iron).status).toBe(Status.Working);
      expect(held(iron, 'tools')).toBe(2);
      expect(held(iron, 'wooden')).toBe(0);
      expect(stock(iron, 'wooden')).toBe(5);

      const wood = withWood([g('wooden', 5)], lasting);
      place(wood, 'woodcutter');
      run(wood, 20);
      expect(building(wood).status).toBe(Status.Working);
      expect(held(wood, 'wooden')).toBe(2);
      expect(stock(wood, 'wooden')).toBe(3);

      // Iron tools come back: workers take them, and the wooden ones stop wearing.
      command(wood, 'network/addStock', { network: 0, good: 'tools', amount: 5 });
      run(wood, 20);
      expect(held(wood, 'tools')).toBe(2);
      const woodWear = prod(wood).toolWear[0]![1];
      const woodLeft = held(wood, 'wooden');
      run(wood, 40);
      expect(prod(wood).toolWear[0]![1]).toBe(woodWear);
      expect(held(wood, 'wooden')).toBe(woodLeft);
    });

    it('wears the fallback out faster', () => {
      const used = (good: string) => {
        const sim = withWood([g(good, 40)]);
        place(sim, 'woodcutter');
        run(sim, 201);
        return 40 - stock(sim, good) - held(sim, good);
      };
      const iron = used('tools');
      const wood = used('wooden');
      expect(iron).toBeGreaterThanOrEqual(3);
      expect(wood).toBeGreaterThanOrEqual(3 * iron);
    });

    it('lets one worker use iron and the other wood when iron is short', () => {
      const sim = withWood([g('tools', 1), g('wooden', 5)], {
        toolLifeTicks: 10_000,
        fallbackTools: [{ good: 'wooden', lifeTicks: 10_000 }],
      });
      place(sim, 'woodcutter');
      run(sim, 30);
      expect(held(sim, 'tools')).toBe(1);
      expect(held(sim, 'wooden')).toBe(1);
      expect(building(sim).status).toBe(Status.Working);
    });

    it('counts an iron tool in stock for one building only', () => {
      const lasting = { toolLifeTicks: 10_000, fallbackTools: [{ good: 'wooden', lifeTicks: 10_000 }] };
      const sim = withWood([], lasting);
      for (let i = 0; i < 3; i++) place(sim, 'mine');
      run(sim, 40);
      command(sim, 'network/addStock', { network: 0, good: 'tools', amount: 1 });
      command(sim, 'network/addStock', { network: 0, good: 'wooden', amount: 9 });
      run(sim, 40);
      const s = prod(sim);
      expect(s.workers.slice(0, 3)).toEqual([1, 1, 1]);
      expect(s.status.slice(0, 3)).not.toContain(Status.NoTools);
      expect(stock(sim, 'tools')).toBe(0);
    });

    describe('the next tool, asked for before the old one breaks', () => {
      const early = { toolLifeTicks: 300, nextToolPercent: 33, fallbackTools: [] };
      const TOOLS = (sim: Simulation) => held(sim, 'tools');
      /** Ticks a woodcutter stood without tools. */
      const idle = (sim: Simulation, ticks: number) => {
        let n = 0;
        for (let i = 0; i < ticks; i++) {
          run(sim, 1);
          if (building(sim).status === Status.NoTools) n++;
        }
        return n;
      };
      const start = (tools: number, production: object = early) => {
        const sim = withWood([g('tools', tools)], production);
        command(sim, 'production/place', { building: 'woodcutter', col: 5, row: 5 });
        command(sim, 'production/setWorkers', { id: 0, count: 1 });
        do run(sim, 1);
        while (TOOLS(sim) === 0);
        return sim;
      };

      it('never stands idle while there are tools to spare, and uses no more of them', () => {
        const sim = start(5);
        run(sim, 100);
        expect(TOOLS(sim)).toBe(1);
        run(sim, 130);
        expect(TOOLS(sim)).toBe(2);
        expect(idle(sim, 700)).toBe(0);
        const late = start(5, { ...early, nextToolPercent: 0 });
        run(late, 230);
        expect(TOOLS(late)).toBe(1);
        expect(idle(late, 700)).toBeGreaterThan(0);
        // The reserve stays in stock for buildings without a tool.
        const kept = start(5, { ...early, nextToolReserve: 4 });
        run(kept, 230);
        expect(TOOLS(kept)).toBe(1);
        // As many broken by the same tick: worn out by work only.
        expect(5 - stock(sim, 'tools') - TOOLS(sim)).toBe(5 - stock(late, 'tools') - TOOLS(late));
      });

      it('waits while others ask for every tool there is', () => {
        const sim = start(1);
        // A site that asks for more than there is, and one tool in stock.
        net(sim).reqSite.push(prod(sim).site[0]! + 1000);
        net(sim).siteNetwork[prod(sim).site[0]! + 1000] = 0;
        net(sim).reqGood.push('tools');
        net(sim).reqAmount.push(2);
        net(sim).stock.set('0|tools', 0);
        run(sim, 250);
        expect(prod(sim).toolWear[0]![0]).toBeGreaterThan(200);
        expect(
          net(sim).reqSite.filter((x, i) => x === prod(sim).site[0] && net(sim).reqAmount[i]! > 0),
        ).toEqual([]);
      });
    });

    it('rejects fallbacks that are not goods, or are the tool good', () => {
      expect(() => withWood([], { fallbackTools: [{ good: 'sticks', lifeTicks: 5 }] })).toThrow(/sticks/);
      expect(() => withWood([], { fallbackTools: [{ good: 'tools', lifeTicks: 5 }] })).toThrow(/once/);
      expect(() => withWood([], { fallbackTools: [{ good: 'wooden', lifeTicks: 0 }] })).toThrow(/lifeTicks/);
    });
  });

  it('runs noTools buildings without tools', () => {
    const data = structuredClone(DATA);
    data.buildings.find((b) => b.id === 'woodshed')!.noTools = true;
    const sim = makeSim({ instantNetwork: { startStock: [g('logs', 10)] } }, data);
    place(sim, 'woodshed');
    run(sim, 40);
    expect(stock(sim, 'firewood')).toBeGreaterThan(0);
  });

  it('runs a recipe without outputs whenever its resource can be worked, and only with one', () => {
    const data = structuredClone(DATA);
    data.recipes.push({
      id: 'plant',
      building: 'woodshed',
      workTicks: 10,
      inputs: [],
      outputs: [],
      byproducts: [],
      resource: 'anywhere',
      season: '',
    });
    data.recipes.sort((a, b) => (a.id < b.id ? -1 : 1));
    const sim = makeSim({}, data);
    place(sim, 'woodshed');
    run(sim, 30);
    expect(building(sim).status).toBe(Status.Working);
    expect(building(sim).recipe).toBe('plant');

    data.recipes.find((r) => r.id === 'plant')!.resource = '';
    expect(() => makeSim({}, data)).toThrow(/makes nothing/);
  });

  describe('rations', () => {
    const allFood = [g('tools', 5), g('bread', 100), g('meat', 100), g('beer', 100)];

    function ore(cap: string, food = allFood): { ore: number; tier: string | null; sim: Simulation } {
      const sim = makeSim({ instantNetwork: { startStock: food } });
      command(sim, 'production/setRationCap', { network: 0, building: 'mine', tier: cap });
      place(sim, 'mine');
      run(sim, 2000);
      return { ore: stock(sim, 'ore'), tier: building(sim).rationTier, sim };
    }

    it('eats the best tier up to the cap, and better food works faster', () => {
      const simple = ore('simple');
      const fine = ore('fine');
      expect(simple.tier).toBe('simple');
      expect(fine.tier).toBe('fine');
      // Fine has a +100% bonus in this data: about twice the output.
      expect(fine.ore).toBeGreaterThanOrEqual(2 * simple.ore - 2);
      // Better food costs more raw food.
      expect(stock(fine.sim, 'meat')).toBeLessThan(100);
      expect(stock(simple.sim, 'meat')).toBe(100);
    });

    it('falls back below the cap, never above it', () => {
      const fallback = ore('fine', [g('tools', 5), g('bread', 100)]);
      expect(fallback.tier).toBe('simple');
      expect(fallback.ore).toBeGreaterThan(0);
    });

    it('waits for food when nothing at or below the cap is there', () => {
      const sim = makeSim({ instantNetwork: { startStock: [g('tools', 5), g('meat', 100)] } });
      place(sim, 'mine');
      run(sim, 100);
      expect(building(sim).status).toBe(Status.WaitingForFood);
      expect(stock(sim, 'ore')).toBe(0);
    });

    it('says when its workers go hungry and when they eat again, and loses workers who leave', () => {
      const seen: { site: number; hungry: boolean }[] = [];
      const recorder = defineModule<object, object>({
        id: 'recorder',
        defaults: {},
        init: () => ({}),
        on: {
          'workforce/hungry'(_s, d) {
            seen.push(d);
          },
        },
        commands: {
          'recorder/leave'(_s, d, ctx) {
            ctx.emit('workforce/leave', d as { site: number; count: number });
          },
        },
        hash: () => {},
      });
      const sim = new Simulation({
        seed: 1,
        modules: [
          timeModule,
          seasonsModule,
          worldModule,
          terrainResourcesModule,
          fixedWorkforceModule,
          instantNetworkModule,
          createProductionModule(DATA),
          recorder,
        ],
        config: [
          {
            time: { ticksPerDay: TICKS_PER_DAY, daysPerSeason: 10 },
            world: { widthChunks: 1, heightChunks: 1, generator: 'flat' },
            terrainResources: { everywhere: ['anywhere'] },
            instantNetwork: { defaultMax: 1000, startStock: [g('tools', 5)] },
            production: { toolLifeTicks: 100_000, mealTicks: 1000 },
          },
        ],
      });
      place(sim, 'mine');
      run(sim, 100);
      expect(building(sim).status).toBe(Status.WaitingForFood);
      const site = sim.stateOf<ProductionState>('production').site[0]!;
      expect(seen).toEqual([{ site, hungry: true }]);
      command(sim, 'network/addStock', { network: 0, good: 'bread', amount: 10 });
      run(sim, 50);
      expect(seen[seen.length - 1]).toEqual({ site, hungry: false });

      command(sim, 'recorder/leave', { site, count: 1 });
      sim.step();
      expect(sim.stateOf<ProductionState>('production').workers[0]).toBe(0);
    });

    describe('when everyone eats', () => {
      const everyone = (food: { good: string; amount: number }[], mealTicks = 100) =>
        new Simulation({
          seed: 1,
          modules: [
            timeModule,
            seasonsModule,
            worldModule,
            terrainResourcesModule,
            fixedWorkforceModule,
            instantNetworkModule,
            createProductionModule(DATA),
            hungerLog,
          ],
          config: [
            {
              time: { ticksPerDay: TICKS_PER_DAY, daysPerSeason: 10 },
              world: { widthChunks: 1, heightChunks: 1, generator: 'flat' },
              terrainResources: { everywhere: ['anywhere'] },
              instantNetwork: { defaultMax: 1000, startStock: [g('tools', 5), ...food] },
              production: { toolLifeTicks: 100_000, mealTicks, everyoneEats: true },
            },
          ],
        });
      const hungerLog = defineModule<{ seen: boolean[] }, object>({
        id: 'hungerLog',
        defaults: {},
        init: () => ({ seen: [] }),
        on: { 'workforce/hungry': (s, d) => void s.seen.push(d.hungry) },
        hash: () => {},
      });
      const seen = (sim: Simulation) => sim.stateOf<{ seen: boolean[] }>('hungerLog').seen;

      it('a building without rations in the data eats too, also while it has no work', () => {
        const sim = everyone([g('bread', 10)]);
        // No logs: the sawmill's worker waits, and eats.
        place(sim, 'sawmill');
        run(sim, 350);
        expect(building(sim).status).toBe(Status.WaitingForInputs);
        const eaten = 10 - stock(sim, 'bread') - (building(sim).hungry ? 0 : 1);
        expect(eaten).toBeGreaterThanOrEqual(3);
      });

      it('hungry people go on working, and the hunger leaves with them', () => {
        const sim = everyone([]);
        place(sim, 'woodcutter');
        run(sim, 100);
        expect(building(sim)).toMatchObject({ status: Status.Working, hungry: true });
        expect(stock(sim, 'logs')).toBeGreaterThan(0);
        expect(seen(sim)).toEqual([true]);
        command(sim, 'production/setWorkers', { id: 0, count: 0 });
        run(sim, 5);
        // Nobody works there any more: nobody is hungry there either.
        expect(building(sim).hungry).toBeUndefined();
        expect(seen(sim)).toEqual([true, false]);
      });
    });

    it('lets one building override its network cap', () => {
      const sim = makeSim({ instantNetwork: { startStock: allFood } });
      place(sim, 'mine');
      command(sim, 'production/setBuildingRationCap', { id: 0, tier: 'good' });
      // The current meal lasts 1000 worker-ticks before the next one is chosen.
      run(sim, 1500);
      expect(building(sim).rationTier).toBe('good');
    });
  });

  it('spoils old food in building buffers when spoilage is on', () => {
    const fishLeft = (spoilage: boolean) => {
      // Workers never get tools, so the fish they were sent is never eaten.
      const sim = makeSim({
        instantNetwork: { startStock: [g('fish', 10)] },
        production: { spoilage },
      });
      place(sim, 'mine');
      run(sim, 20);
      const local = prod(sim).tables.buildings[1]!.bufferGoods.indexOf('fish');
      expect(prod(sim).buffer[0]![local]).toBeGreaterThan(0);
      run(sim, 3 * TICKS_PER_DAY);
      return stock(sim, 'fish') + prod(sim).buffer[0]![local]!;
    };
    expect(fishLeft(true)).toBeLessThan(10);
    expect(fishLeft(false)).toBe(10);
  });

  it('only runs seasonal recipes in their season', () => {
    const data = structuredClone(DATA);
    data.recipes.find((r) => r.id === 'logs')!.season = 'summer';
    const sim = makeSim({}, data);
    place(sim, 'woodcutter');
    run(sim, 100);
    expect(building(sim).status).toBe(Status.OutOfSeason);
    // Spring lasts 10 days of 100 ticks.
    run(sim, 1000);
    expect(stock(sim, 'logs')).toBeGreaterThan(0);
  });

  it('bears a quarter in a dry summer, also work ended after it, and only what grows in summer', () => {
    const made = (season: string, firstYear: number, workTicks = 100) => {
      const data = structuredClone(DATA);
      Object.assign(
        data.recipes.find((r) => r.id === 'logs')!,
        {
          season,
          workTicks,
          outputs: [{ good: 'logs', amount: 4 }],
        },
      );
      const sim = makeSim({ seasons: { firstYear, hardWinter: { chance: 0 } } }, data);
      // One worker, who starts as summer does, on day 10.
      place(sim, 'woodcutter');
      command(sim, 'production/setWorkers', { id: 0, count: 1 });
      const amounts: number[] = [];
      let before = 0;
      while (sim.tick < 25 * TICKS_PER_DAY) {
        sim.step();
        const now = stock(sim, 'logs');
        if (now > before) amounts.push(now - before);
        before = Math.max(before, now);
      }
      return new Set(amounts);
    };
    expect(made('summer', 1)).toEqual(new Set([1]));
    expect(made('summer', 1, 1050)).toEqual(new Set([1]));
    expect(made('summer', 2)).toEqual(new Set([4]));
    expect(made('summer', 0)).toEqual(new Set([4]));
    expect(made('autumn', 1)).toEqual(new Set([4]));
    expect(made('', 1)).toEqual(new Set([4]));
  });

  it('keeps settings per network', () => {
    const sim = makeSim({ instantNetwork: { networkWidth: 10 } });
    command(sim, 'network/setLine', { network: 1, good: 'logs', min: 3, max: 3 });
    place(sim, 'woodcutter', 2, 2);
    place(sim, 'woodcutter', 12, 2);
    command(sim, 'network/addStock', { network: 1, good: 'tools', amount: 5 });
    run(sim, 300);
    expect(stock(sim, 'logs', 0)).toBeGreaterThan(20);
    expect(stock(sim, 'logs', 1)).toBe(3);
  });

  it('raises max workers with an extra workplace, and returns everyone on removal', () => {
    const sim = makeSim({
      fixedWorkforce: { pool: 10 },
      production: { extensions: EXTENSIONS },
      instantNetwork: PLANKS,
    });
    place(sim, 'bakery');
    run(sim, 20);
    expect(building(sim).workers).toBe(2);
    command(sim, 'production/extend', { id: 0, extension: 'workplace' });
    run(sim, 3);
    expect(building(sim).extending).toMatchObject({
      extension: 'workplace',
      materials: { planks: { have: 2, need: 2 } },
    });
    expect(building(sim).freeSlots).toBe(1);
    run(sim, 40);
    expect(building(sim).extending).toBeUndefined();
    expect(building(sim).extensions).toEqual(['workplace']);
    expect(building(sim).maxWorkers).toBe(3);
    expect(building(sim).workers).toBe(3);

    command(sim, 'production/remove', { id: 0 });
    sim.step();
    expect(building(sim)).toBeUndefined();
    expect(sim.stateOf<{ free: number }>('fixedWorkforce').free).toBe(10);
  });

  it('allows each type once, no more than the slots, and replacing frees a slot at full price', () => {
    const sim = makeSim({
      fixedWorkforce: { pool: 10 },
      production: { extensions: EXTENSIONS },
      instantNetwork: PLANKS,
    });
    place(sim, 'woodcutter');
    const build = (extension: string, replace?: string) => {
      command(sim, 'production/extend', { id: 0, extension, ...(replace ? { replace } : {}) });
      run(sim, 50);
    };
    build('shed');
    build('shed');
    build('workplace');
    // An extraction building has one slot.
    expect(building(sim).extensions).toEqual(['shed']);
    expect(building(sim).maxWorkers).toBe(2);
    const planks = stock(sim, 'planks');
    build('workplace', 'shed');
    expect(building(sim).extensions).toEqual(['workplace']);
    expect(building(sim).maxWorkers).toBe(3);
    expect(stock(sim, 'planks')).toBe(planks - 2);
    // Gear needs inputs: a woodcutter has none.
    command(sim, 'production/removeExtension', { id: 0, extension: 'workplace' });
    run(sim, 2);
    expect(building(sim).maxWorkers).toBe(2);
    build('gear');
    expect(building(sim).extensions).toEqual([]);
  });

  it("waits for an extension's milestone", () => {
    const sim = makeSim(
      {
        production: {
          extensions: EXTENSIONS,
          extensionUnlocks: [{ extension: 'shed', milestone: 'rank-hamlet' }],
        },
        instantNetwork: PLANKS,
      },
      DATA,
      1,
      [milestones],
    );
    place(sim, 'sawmill');
    const open = () => (sim.snapshot().modules['production'] as ProductionSnapshot).extensionsOpen;
    expect(open()).not.toContain('shed');
    command(sim, 'production/extend', { id: 0, extension: 'shed' });
    run(sim, 2);
    expect(building(sim).extending).toBeUndefined();
    command(sim, 'test/milestone', { name: 'rank-hamlet' });
    run(sim, 2);
    expect(open()).toContain('shed');
    command(sim, 'production/extend', { id: 0, extension: 'shed' });
    run(sim, 2);
    expect(building(sim).extending?.extension).toBe('shed');
  });

  it('uses a fifth fewer inputs with better gear, exactly over many cycles', () => {
    const used = (gear: boolean) => {
      const sim = makeSim({
        production: { extensions: EXTENSIONS },
        instantNetwork: { defaultMax: 1000, startStock: [g('tools', 20), g('logs', 1000), g('planks', 10)] },
      });
      place(sim, 'sawmill');
      if (gear) {
        command(sim, 'production/extend', { id: 0, extension: 'gear' });
        run(sim, 50);
        expect(building(sim).extensions).toEqual(['gear']);
      }
      const before = stock(sim, 'logs') + (prod(sim).buffer[0]![0] ?? 0);
      const made = () => stock(sim, 'offcuts');
      const start = made();
      run(sim, 1000);
      const cycles = made() - start;
      const after = stock(sim, 'logs') + (prod(sim).buffer[0]![0] ?? 0);
      return { cycles, logs: before - after };
    };
    const plain = used(false);
    expect(Math.abs(plain.logs - plain.cycles)).toBeLessThanOrEqual(1);
    const geared = used(true);
    expect(Math.abs(geared.cycles - plain.cycles)).toBeLessThanOrEqual(1);
    // 4 logs every 5 cycles; the part below a unit is carried, never lost.
    expect(Math.abs(geared.logs - Math.floor((geared.cycles * 4) / 5))).toBeLessThanOrEqual(1);
  });

  it('lets more wait on the doorstep with a storage shed', () => {
    const waiting = (shed: boolean) => {
      const sim = makeSim({
        production: { extensions: EXTENSIONS },
        instantNetwork: { defaultMax: 1000, startStock: [g('tools', 20), g('logs', 1000), g('planks', 10)] },
      });
      // Nobody wants offcuts: they stay on the doorstep until it is full.
      command(sim, 'network/setLine', { network: 0, good: 'offcuts', min: 0, max: 0 });
      place(sim, 'sawmill');
      if (shed) command(sim, 'production/extend', { id: 0, extension: 'shed' });
      run(sim, 600);
      expect(building(sim).status).toBe(Status.DoorstepFull);
      return building(sim).doorstep;
    };
    expect(waiting(false)).toBe(6);
    expect(waiting(true)).toBe(12);
  });

  it('cancels an extension waiting for goods: what came goes back, the rest is no longer asked for', () => {
    const sim = makeSim({
      fixedWorkforce: { pool: 10 },
      production: { extensions: [{ ...EXTENSIONS[2]!, cost: [g('planks', 3)] }] },
      instantNetwork: { defaultMax: 1000, startStock: [g('tools', 20), g('planks', 1)] },
    });
    place(sim, 'bakery');
    command(sim, 'production/extend', { id: 0, extension: 'workplace' });
    run(sim, 3);
    expect(building(sim).extending?.materials).toEqual({ planks: { have: 1, need: 3 } });
    expect(stock(sim, 'planks')).toBe(0);

    command(sim, 'production/cancelExtension', { id: 0 });
    run(sim, 3);
    expect(building(sim).extending).toBeUndefined();
    expect(building(sim).extensions).toEqual([]);
    // The plank that came is back in the network, and new planks stay there.
    expect(stock(sim, 'planks')).toBe(1);
    command(sim, 'network/addStock', { network: 0, good: 'planks', amount: 5 });
    run(sim, 5);
    expect(stock(sim, 'planks')).toBe(6);

    // It can start again, and finishes once the goods come and the builder is done.
    command(sim, 'production/extend', { id: 0, extension: 'workplace' });
    run(sim, 50);
    expect(building(sim).extensions).toEqual(['workplace']);
    expect(stock(sim, 'planks')).toBe(3);
  });

  it('ignores malformed commands', () => {
    const sim = makeSim();
    for (const data of [
      null,
      3,
      { building: 'castle', col: 1, row: 1 },
      { building: 'mine', col: 1.5, row: 1 },
    ]) {
      command(sim, 'production/place', data);
    }
    command(sim, 'production/setWorkers', { id: 7, count: 1 });
    command(sim, 'production/setRationCap', { network: 0, building: 'mine', tier: 'royal' });
    sim.step();
    expect(prod(sim).type).toHaveLength(0);
  });

  it('is deterministic', () => {
    const play = (seed: number) => {
      const sim = makeSim({}, DATA, seed);
      command(sim, 'network/addStock', { network: 0, good: 'flour', amount: 50 });
      command(sim, 'network/addStock', { network: 0, good: 'fish', amount: 50 });
      place(sim, 'woodcutter');
      place(sim, 'sawmill', 7, 7);
      place(sim, 'bakery', 9, 3);
      place(sim, 'mine', 3, 9);
      run(sim, 1500);
      return sim.hash();
    };
    expect(play(5)).toBe(play(5));
  });

  it('refuses data with errors', () => {
    const data = structuredClone(DATA);
    data.recipes[0]!.inputs.push([g('unobtainium')]);
    expect(() => makeSim({}, data)).toThrow(/unknown good "unobtainium"/);
    expect(() => makeSim({ production: { toolGood: 'hammers' } })).toThrow(/toolGood/);
  });
});

function firewoodInBuffer(sim: Simulation): number {
  const s = sim.stateOf<ProductionState>('production');
  const local = s.tables.buildings[0]!.bufferGoods.indexOf('firewood');
  return s.buffer[0]![local]!;
}

describe('facing on placement', () => {
  /** Resources that are everywhere, with something to face at a fixed tile. */
  const facingResources = (target: { col: number; row: number }) =>
    defineModule<null, object>({
      id: 'facingResources',
      provides: ['resources'],
      defaults: {},
      init: () => null,
      provide: () => ({
        resources: {
          canWork: () => true,
          take() {},
          placeCheck: () => null,
          facing: (resource) => (resource === 'anywhere' ? target : null),
        },
      }),
      hash() {},
    });

  function sim(target: { col: number; row: number }): Simulation {
    return new Simulation({
      seed: 1,
      modules: [
        timeModule,
        seasonsModule,
        worldModule,
        facingResources(target),
        fixedWorkforceModule,
        instantNetworkModule,
        createProductionModule(DATA),
      ],
      config: [
        {
          time: { ticksPerDay: TICKS_PER_DAY, daysPerSeason: 10 },
          world: { widthChunks: 1, heightChunks: 1, generator: 'flat' },
          instantNetwork: { defaultMax: 1000, startStock: [g('tools', 20)] },
        },
      ],
    });
  }
  /** The turn the building was placed with (its site's, as the network was told). */
  const rotationAt = (sim: Simulation) => net(sim).siteRotation?.[0];

  it('turns a mine to face its find, and a given turn still wins', () => {
    // The find lies due east: door east (direction 0) = rotation 2.
    const a = sim({ col: 13, row: 10 });
    expect((a.query('can-place', ['mine', '10', '10']) as { rotation: number }).rotation).toBe(2);
    command(a, 'production/place', { building: 'mine', col: 10, row: 10 });
    a.step();
    expect(rotationAt(a)).toBe(2);
    // Due west: door west (direction 3) = rotation 5.
    const b = sim({ col: 6, row: 10 });
    command(b, 'production/place', { building: 'mine', col: 10, row: 10 });
    b.step();
    expect(rotationAt(b)).toBe(5);
    // The player's own turn is kept.
    const c = sim({ col: 13, row: 10 });
    command(c, 'production/place', { building: 'mine', col: 10, row: 10, rotation: 0 });
    c.step();
    expect(rotationAt(c)).toBe(0);
  });

  it('leaves buildings with nothing to face to World', () => {
    const a = sim({ col: 13, row: 10 });
    command(a, 'production/place', { building: 'sawmill', col: 10, row: 10 });
    a.step();
    expect(rotationAt(a)).toBeUndefined();
  });
});

describe('construction', () => {
  const site = () =>
    makeSim({
      production: {
        construction: true,
        defaultBuildCost: [g('planks', 2), g('logs', 1)],
        defaultBuildTicks: 50,
      },
      fixedWorkforce: { pool: 5 },
    });
  const free = (sim: Simulation) => sim.stateOf<{ free: number }>('fixedWorkforce').free;

  it('a placed building waits for its goods and a builder, then works', () => {
    const sim = site();
    place(sim, 'woodcutter');
    run(sim, 100);
    // Nothing delivered yet: no builder is sent, nothing is made.
    expect(building(sim).status).toBe(Status.UnderConstruction);
    expect(building(sim).construction).toBe(0);
    expect(building(sim).materials).toEqual({ planks: { have: 0, need: 2 }, logs: { have: 0, need: 1 } });
    expect(building(sim).builders).toBe(0);
    expect(stock(sim, 'logs')).toBe(0);

    // One plank of three units: the builder gets a third of the way, then goes
    // back to the free settlers until more goods come.
    command(sim, 'network/addStock', { network: 0, good: 'planks', amount: 1 });
    let worked = false;
    for (let t = 0; t < 200; t++) {
      sim.step();
      if (building(sim).builders === 1) worked = true;
    }
    expect(worked).toBe(true);
    expect(building(sim).builders).toBe(0);
    expect(free(sim)).toBe(5);
    expect(building(sim).construction).toBe(33);
    expect(building(sim).status).toBe(Status.UnderConstruction);

    command(sim, 'network/addStock', { network: 0, good: 'planks', amount: 1 });
    command(sim, 'network/addStock', { network: 0, good: 'logs', amount: 1 });
    run(sim, 60);
    // Built: the builder went home, workers came, and the woodcutter cuts.
    const b = building(sim);
    expect(b.construction).toBeUndefined();
    expect(b.status).not.toBe(Status.UnderConstruction);
    run(sim, 200);
    expect(building(sim).workers).toBe(2);
    expect(free(sim)).toBe(3);
    expect(stock(sim, 'logs')).toBeGreaterThan(0);
  });

  it('uses the data’s own cost and time when it gives them', () => {
    const data: ProductionData = {
      ...DATA,
      buildings: DATA.buildings.map((b) =>
        b.id === 'woodcutter' ? { ...b, cost: [g('planks', 3)], buildTicks: 20 } : b,
      ),
    };
    const sim = makeSim({ production: { construction: true } }, data);
    expect(sim.query('build-cost', ['woodcutter'])).toEqual({ goods: { planks: 3 }, ticks: 20 });
    command(sim, 'network/addStock', { network: 0, good: 'planks', amount: 3 });
    place(sim, 'woodcutter');
    run(sim, 40);
    expect(building(sim).construction).toBeUndefined();
    expect(stock(sim, 'planks')).toBe(0);
  });

  it('removing a site sends its builder home', () => {
    const sim = site();
    command(sim, 'network/addStock', { network: 0, good: 'planks', amount: 2 });
    command(sim, 'network/addStock', { network: 0, good: 'logs', amount: 1 });
    place(sim, 'woodcutter');
    run(sim, 30);
    expect(free(sim)).toBe(4);
    command(sim, 'production/remove', { id: 0 });
    sim.step();
    expect(free(sim)).toBe(5);
  });
});
