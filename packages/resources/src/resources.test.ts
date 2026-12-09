import {
  createProductionModule,
  fixedWorkforceModule,
  instantNetworkModule,
  parseProduction,
  type InstantNetworkState,
  type ResourceService,
} from '@game/production';
import { defineModule, Simulation, type ConfigLayer } from '@game/sim';
import { timeModule } from '@game/time';
import {
  hexDistance,
  offsetSteps,
  offsetToAxial,
  chunkData,
  worldModule,
  type WorldService,
  type WorldState,
} from '@game/world';
import { describe, expect, it } from 'vitest';
import { resourcesModule, type ResourceSourceConfig, type ResourceSurvey } from './index';

/** Reaches the services the way production would. */
const probe = defineModule<{ world: WorldService; resources: ResourceService }, object>({
  id: 'probe',
  needs: ['world', 'resources'],
  defaults: {},
  init: (ctx) => ({ world: ctx.service('world'), resources: ctx.service('resources') }),
  hash: () => {},
});

const TICKS_PER_DAY = 50;
const DAYS_PER_SEASON = 2;

const SOURCES: ResourceSourceConfig[] = [
  { name: 'stone-deposit', kind: 'deposit', reach: 2, deposits: ['stone'], perCycle: 10 },
  { name: 'forest', kind: 'trees', reach: 3 },
  {
    name: 'water-body',
    kind: 'fish',
    reach: 2,
    perCycle: 5,
    freezeSeasons: ['winter'],
    freezeBelowTemperature: 256,
  },
  { name: 'field', kind: 'terrain', reach: 2, terrains: ['grass'], minFertility: 1 },
];

function makeSim(generator: 'flat' | 'continents', config: ConfigLayer = {}) {
  const sim = new Simulation({
    seed: 7,
    modules: [timeModule, worldModule, resourcesModule, probe],
    config: [
      {
        time: { ticksPerDay: TICKS_PER_DAY, daysPerSeason: DAYS_PER_SEASON },
        world: {
          generator,
          widthChunks: 16,
          heightChunks: 16,
          trees: { stages: 3, ticksPerStage: 20, reseedPercent: 0 },
          deposits: [
            {
              name: 'stone',
              terrains: ['mountain'],
              weight: 1,
              northBias: 0,
              nearWater: false,
              minAmount: 25,
              maxAmount: 25,
              minRadius: 0,
              maxRadius: 0,
            },
          ],
        },
        resources: { sources: SOURCES },
      },
      config,
    ],
  });
  const state = sim.stateOf<WorldState>('world');
  const { world, resources } = sim.stateOf<{ world: WorldService; resources: ResourceService }>('probe');
  return { sim, state, world, resources };
}

type Tile = { col: number; row: number };

/** The first tile, chunk by chunk, that passes a test. */
function find(state: WorldState, test: (col: number, row: number) => boolean): Tile {
  const { widthChunks, heightChunks } = state.layers.size;
  for (let cy = 0; cy < heightChunks; cy++) {
    for (let cx = 0; cx < widthChunks; cx++) {
      for (let row = cy * 64; row < cy * 64 + 64; row++) {
        for (let col = cx * 64; col < cx * 64 + 64; col++) if (test(col, row)) return { col, row };
      }
    }
  }
  throw new Error('No such tile');
}

/** A water tile next to a land tile, and that land tile. */
function shoreOf(state: WorldState): { water: Tile; shore: Tile } {
  let shore: Tile | null = null;
  const water = find(state, (c, r) => {
    if (state.waterBody.get(c, r) === 0) return false;
    for (const [dc, dr] of offsetSteps(r)) {
      if (state.layers.inBounds(c + dc, r + dr) && state.waterBody.get(c + dc, r + dr) === 0) {
        shore = { col: c + dc, row: r + dr };
        return true;
      }
    }
    return false;
  });
  return { water, shore: shore! };
}

describe('resources', () => {
  it('mines a deposit in reach down to nothing, then stops', () => {
    const { state, world, resources } = makeSim('continents');
    const at = find(state, (c, r) => state.deposits.get(c, r) !== undefined);
    const start = world.deposit(at.col, at.row)!.amount;
    expect(resources.canWork('stone-deposit', at.col + 1, at.row)).toBe(true);
    resources.take('stone-deposit', at.col + 1, at.row);
    expect(world.deposit(at.col, at.row)!.amount).toBe(start - 10);
    // Drain every stone tile in reach.
    let cycles = 0;
    while (resources.canWork('stone-deposit', at.col + 1, at.row)) {
      resources.take('stone-deposit', at.col + 1, at.row);
      cycles++;
      expect(cycles).toBeLessThan(1000);
    }
    expect(world.deposit(at.col, at.row)).toBeNull();
  });

  it('shows visible deposits as outcrops that look used up as they are mined', () => {
    const { sim, state, world } = makeSim('continents', {
      world: {
        deposits: [
          {
            name: 'stone',
            visible: true,
            terrains: ['mountain'],
            weight: 1,
            northBias: 0,
            nearWater: false,
            minAmount: 30,
            maxAmount: 30,
            minRadius: 0,
            maxRadius: 0,
          },
        ],
      },
    });
    const at = find(state, (c, r) => state.deposits.get(c, r) !== undefined);
    const index = (at.row >> 6) * state.layers.size.widthChunks + (at.col >> 6);
    const local = ((at.row & 63) << 6) | (at.col & 63);
    const stageOf = () => {
      const o = chunkData(state, index).outcrops;
      for (let k = 0; k < o.length; k += 3) if (o[k] === local) return o[k + 2];
      return null;
    };
    expect(stageOf()).toBe(0);
    world.mine(at.col, at.row, 5);
    expect(stageOf()).toBe(1);
    world.mine(at.col, at.row, 20);
    expect(stageOf()).toBe(3);
    world.mine(at.col, at.row, 5);
    expect(stageOf()).toBeNull();
    sim.step();
  });

  it('never runs out when depositsRunOut is off', () => {
    const { state, world, resources } = makeSim('continents', { resources: { depositsRunOut: false } });
    const at = find(state, (c, r) => state.deposits.get(c, r) !== undefined);
    const start = world.deposit(at.col, at.row)!.amount;
    for (let i = 0; i < 50; i++) resources.take('stone-deposit', at.col, at.row);
    expect(world.deposit(at.col, at.row)!.amount).toBe(start);
  });

  it('fells the nearest mature tree and runs out when the forest is cut', () => {
    const { sim, state, world, resources } = makeSim('flat');
    const at = find(state, (c, r) => state.trees.get(c, r) === world.matureTreeStage);
    expect(resources.canWork('forest', at.col, at.row)).toBe(true);
    resources.take('forest', at.col, at.row);
    expect(state.trees.get(at.col, at.row)).toBe(0);
    // The felled tree leaves a stump that rots away in time.
    expect(state.stumps.get(at.col, at.row)).toBe(1);
    while (resources.canWork('forest', at.col, at.row)) resources.take('forest', at.col, at.row);
    // A forester could plant again; World grows the sapling into a fellable tree.
    expect(world.plantTree(at.col, at.row)).toBe(true);
    expect(resources.canWork('forest', at.col, at.row)).toBe(false);
    for (let i = 0; i < 20 * world.matureTreeStage + 5; i++) sim.step();
    expect(resources.canWork('forest', at.col, at.row)).toBe(true);
  });

  it('catches fish from a water body in reach, and not from frozen water', () => {
    const { sim, state, world, resources } = makeSim('continents');
    const { water, shore } = shoreOf(state);
    const body = state.waterBody.get(water.col, water.row);
    const full = world.fishStock(body);
    expect(resources.canWork('water-body', shore.col, shore.row)).toBe(true);
    resources.take('water-body', shore.col, shore.row);
    expect(world.fishStock(body)).toBe(full - 5);

    // Seasons: spring, summer, autumn, winter. This test's water is always cold enough to freeze.
    const winter = 3 * DAYS_PER_SEASON * TICKS_PER_DAY;
    while (sim.tick <= winter) sim.step();
    expect(resources.canWork('water-body', shore.col, shore.row)).toBe(false);
    while (sim.tick <= winter + DAYS_PER_SEASON * TICKS_PER_DAY) sim.step();
    expect(resources.canWork('water-body', shore.col, shore.row)).toBe(true);
  });

  it('explains in the console why water cannot be fished', () => {
    const { sim, state } = makeSim('continents');
    const { water, shore } = shoreOf(state);
    const body = state.waterBody.get(water.col, water.row);
    const ask = () =>
      sim.query('resource', ['water-body', String(shore.col), String(shore.row)]) as ResourceSurvey;
    expect(ask()).toMatchObject({ canWork: true, reason: null });
    while (sim.tick <= 3 * DAYS_PER_SEASON * TICKS_PER_DAY) sim.step();
    expect(ask()).toMatchObject({ canWork: false, reason: 'frozen' });
    expect(ask().bodies).toContainEqual({ body, stock: expect.any(Number), frozen: true });
    expect(() => sim.query('resource', ['gold', '1', '1'])).toThrow(/No resource "gold"/);
  });

  it('works land of the right terrain without using it up', () => {
    const { state, world, resources } = makeSim('flat');
    const grass = world.terrainId('grass');
    const at = find(state, (c, r) => state.terrain.get(c, r) === grass);
    for (let i = 0; i < 10; i++) resources.take('field', at.col, at.row);
    expect(resources.canWork('field', at.col, at.row)).toBe(true);
    expect(resources.canWork('no-such-resource', at.col, at.row)).toBe(false);
  });

  it('farms cleared forest with clearGround, but never under a tree or a building', () => {
    const { sim, state, world, resources } = makeSim('flat', {
      resources: {
        sources: [
          ...SOURCES,
          { name: 'plot', kind: 'terrain', reach: 0, terrains: ['grass', 'forest'], clearGround: true },
        ],
      },
    });
    const forest = world.terrainId('forest');
    const at = find(state, (c, r) => state.terrain.get(c, r) === forest && state.trees.get(c, r) > 0);
    expect(resources.canWork('plot', at.col, at.row)).toBe(false);
    // Felled and rotted away, or cleared: the forest floor takes a field.
    world.clearTree(at.col, at.row);
    expect(resources.canWork('plot', at.col, at.row)).toBe(true);
    sim.step();
    expect(world.plantTree(at.col, at.row)).toBe(true);
    expect(resources.canWork('plot', at.col, at.row)).toBe(false);
    // A building stands on grass: no field under it.
    const grass = world.terrainId('grass');
    const meadow = find(state, (c, r) => state.terrain.get(c, r) === grass && state.trees.get(c, r) === 0);
    expect(resources.canWork('plot', meadow.col, meadow.row)).toBe(true);
    world.occupy(meadow.col, meadow.row);
    expect(resources.canWork('plot', meadow.col, meadow.row)).toBe(false);
  });

  it('rejects sources that name unknown deposits', () => {
    expect(() =>
      makeSim('flat', {
        resources: { sources: [{ name: 'gold', kind: 'deposit', reach: 2, deposits: ['gold'] }] },
      }),
    ).toThrow(/unknown deposit kind "gold"/);
  });

  it('lets a woodcutter cut down the forest around it, then stop', () => {
    const data = parseProduction({
      goods: [{ id: 'logs', name: 'Logs', group: 'building', endUse: true }],
      buildings: [{ id: 'woodcutter', name: 'Woodcutter', maxWorkers: 1, extraction: true }],
      recipes: [
        {
          id: 'logs',
          building: 'woodcutter',
          workTicks: 5,
          outputs: [{ good: 'logs', amount: 1 }],
          resource: 'forest',
        },
      ],
    }).data;
    const sim = new Simulation({
      seed: 3,
      modules: [
        timeModule,
        worldModule,
        resourcesModule,
        fixedWorkforceModule,
        instantNetworkModule,
        createProductionModule(data),
      ],
      config: [
        {
          world: { generator: 'flat', widthChunks: 1, heightChunks: 1, trees: { reseedPercent: 0 } },
          resources: { sources: [{ name: 'forest', kind: 'trees', reach: 2 }] },
          instantNetwork: { defaultKeep: 1000 },
          production: { toolGood: '' },
        },
      ],
    });
    const state = sim.stateOf<WorldState>('world');
    const here = offsetToAxial(10, 10);
    let mature = 0;
    for (let row = 8; row <= 12; row++) {
      for (let col = 7; col <= 13; col++) {
        if (hexDistance(here, offsetToAxial(col, row)) <= 2 && state.trees.get(col, row) === 4) mature++;
      }
    }
    sim.enqueue({
      tick: sim.tick,
      player: 0,
      type: 'production/place',
      data: { building: 'woodcutter', col: 10, row: 10 },
    });
    for (let i = 0; i < 2000; i++) sim.step();
    const logs = sim.stateOf<InstantNetworkState>('instantNetwork').stock.get('0|logs') ?? 0;
    expect(mature).toBeGreaterThan(0);
    expect(logs).toBeGreaterThan(0);
    expect(logs).toBe(mature);
  });
});
