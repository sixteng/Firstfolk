import {
  createProductionModule,
  fixedWorkforceModule,
  instantNetworkModule,
  parseProduction,
  type InstantNetworkState,
  type ResourceService,
} from '@game/production';
import { defineModule, Simulation, type ConfigLayer } from '@game/sim';
import { knowledgeModule } from '@game/knowledge';
import { seasonsModule } from '@game/seasons';
import { timeModule } from '@game/time';
import {
  hexDistance,
  offsetSteps,
  offsetToAxial,
  chunkData,
  worldModule,
  type DenseLayerWriter,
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
    modules: [timeModule, worldModule, knowledgeModule, resourcesModule, probe],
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

  it('names the nearest water or find to face, frozen or not, and nothing for spread-out resources', () => {
    const { sim, state, resources } = makeSim('continents');
    const { water, shore } = shoreOf(state);
    const winter = 3 * DAYS_PER_SEASON * TICKS_PER_DAY;
    while (sim.tick <= winter) sim.step();
    expect(resources.canWork('water-body', shore.col, shore.row)).toBe(false);
    const faced = resources.facing!('water-body', shore.col, shore.row)!;
    expect(state.waterBody.get(faced.col, faced.row)).toBeGreaterThan(0);
    // The shore touches water, so the nearest is a neighbour.
    expect(hexDistance(offsetToAxial(faced.col, faced.row), offsetToAxial(shore.col, shore.row))).toBe(1);
    expect(water).toBeDefined();
    const at = find(state, (c, r) => state.deposits.get(c, r) !== undefined);
    expect(resources.facing!('stone-deposit', at.col + 1, at.row)).toEqual(at);
    expect(resources.facing!('forest', at.col + 1, at.row)).toBeNull();
    expect(resources.facing!('field', at.col + 1, at.row)).toBeNull();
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
        seasonsModule,
        worldModule,
        knowledgeModule,
        resourcesModule,
        fixedWorkforceModule,
        instantNetworkModule,
        createProductionModule(data),
      ],
      config: [
        {
          world: { generator: 'flat', widthChunks: 1, heightChunks: 1, trees: { reseedPercent: 0 } },
          resources: { sources: [{ name: 'forest', kind: 'trees', reach: 2 }] },
          instantNetwork: { defaultMax: 1000 },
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

describe('planting (forester)', () => {
  const CENTRE = { col: 20, row: 20 };
  const REACH = 2;

  /** Stands in for logistics: a tile taken by a building, and path wear. */
  const blocker = defineModule<{ band: DenseLayerWriter; taken: Set<number> }, object>({
    id: 'blocker',
    needs: ['world'],
    defaults: {},
    init(ctx) {
      const world = ctx.service('world');
      const taken = new Set<number>();
      world.addBuildVeto({
        id: 'test/taken',
        priority: 100,
        check: (col, row) => (taken.has(row * world.layers.widthTiles + col) ? 'occupied' : null),
      });
      const band = world.layers.registerDense({ id: 'path-band', owner: 'blocker', type: 'u8' });
      return { band, taken };
    },
    hash: () => {},
  });

  function makePlanter(planting: Partial<ResourceSourceConfig> = {}) {
    const sim = new Simulation({
      seed: 5,
      modules: [timeModule, worldModule, knowledgeModule, blocker, resourcesModule, probe],
      config: [
        {
          time: { ticksPerDay: TICKS_PER_DAY, daysPerSeason: DAYS_PER_SEASON },
          world: {
            generator: 'flat',
            widthChunks: 1,
            heightChunks: 1,
            trees: { stages: 3, ticksPerStage: 20, reseedPercent: 0 },
          },
          resources: {
            sources: [
              { name: 'forest', kind: 'trees', reach: REACH },
              { name: 'field', kind: 'terrain', reach: 2, terrains: ['grass'], minFertility: 1 },
              {
                name: 'planting',
                kind: 'plant',
                reach: REACH,
                terrains: ['grass', 'forest'],
                maxPathBand: 1,
                ...planting,
              },
            ],
          },
        },
      ],
    });
    const state = sim.stateOf<WorldState>('world');
    const { world, resources } = sim.stateOf<{ world: WorldService; resources: ResourceService }>('probe');
    const block = sim.stateOf<{ band: DenseLayerWriter; taken: Set<number> }>('blocker');
    // Start from bare land in reach, so every tile is a candidate.
    const tiles = around(CENTRE, REACH);
    for (const t of tiles) world.clearTree(t.col, t.row);
    return { sim, state, world, resources, block, tiles };
  }

  function around(centre: Tile, reach: number): Tile[] {
    const here = offsetToAxial(centre.col, centre.row);
    const out: Tile[] = [];
    for (let row = centre.row - reach; row <= centre.row + reach; row++) {
      for (let col = centre.col - reach - 1; col <= centre.col + reach + 1; col++) {
        if (hexDistance(here, offsetToAxial(col, row)) <= reach) out.push({ col, row });
      }
    }
    return out;
  }

  /** Plant until nothing in reach is free. Returns how many saplings went in. */
  function plantAll(resources: ResourceService): number {
    let n = 0;
    while (resources.canWork('planting', CENTRE.col, CENTRE.row) && n < 100) {
      resources.take('planting', CENTRE.col, CENTRE.row);
      n++;
    }
    return n;
  }

  it('plants a sapling on the nearest free tile, and World grows it into a fellable tree', () => {
    const { sim, state, world, resources, tiles } = makePlanter();
    expect(resources.canWork('forest', CENTRE.col, CENTRE.row)).toBe(false);
    resources.take('planting', CENTRE.col, CENTRE.row);
    expect(state.trees.get(CENTRE.col, CENTRE.row)).toBe(1);

    expect(plantAll(resources)).toBe(tiles.length - 1);
    for (const t of tiles) expect(state.trees.get(t.col, t.row)).toBeGreaterThan(0);
    expect(sim.query('resource', ['planting', String(CENTRE.col), String(CENTRE.row)])).toMatchObject({
      canWork: false,
      left: 0,
      growing: tiles.length,
    });

    for (let i = 0; i < 20 * world.matureTreeStage + 5; i++) sim.step();
    for (const t of tiles) expect(state.trees.get(t.col, t.row)).toBe(world.matureTreeStage);
    expect(resources.canWork('forest', CENTRE.col, CENTRE.row)).toBe(true);

    // A felled tile is free again.
    resources.take('forest', CENTRE.col, CENTRE.row);
    expect(resources.canWork('planting', CENTRE.col, CENTRE.row)).toBe(true);
  });

  it('leaves built-on tiles and worn paths free, but plants on lightly trodden ones', () => {
    const { state, world, resources, block } = makePlanter();
    const width = world.layers.widthTiles;
    block.taken.add(CENTRE.row * width + CENTRE.col);
    block.band.set(CENTRE.col + 1, CENTRE.row, 2);
    block.band.set(CENTRE.col - 1, CENTRE.row, 1);
    block.band.set(CENTRE.col, CENTRE.row + 1, 5); // muddy
    plantAll(resources);
    expect(state.trees.get(CENTRE.col, CENTRE.row)).toBe(0);
    expect(state.trees.get(CENTRE.col + 1, CENTRE.row)).toBe(0);
    expect(state.trees.get(CENTRE.col, CENTRE.row + 1)).toBe(0);
    expect(state.trees.get(CENTRE.col - 1, CENTRE.row)).toBe(1);
  });

  it("keeps off the land a placed building works, such as a farm's fields", () => {
    const { state, world, resources, tiles } = makePlanter({ avoid: ['field'] });
    const forest = world.terrainId('forest');
    const farm = { col: CENTRE.col + 2, row: CENTRE.row };
    resources.claim!('field', farm.col, farm.row, true);
    plantAll(resources);
    const near = (t: Tile) =>
      hexDistance(offsetToAxial(t.col, t.row), offsetToAxial(farm.col, farm.row)) <= 2;
    for (const t of tiles) {
      const planted = state.trees.get(t.col, t.row) > 0;
      // Field land in the farm's reach stays free; everything else is planted.
      expect(planted).toBe(!near(t) || state.terrain.get(t.col, t.row) === forest);
    }
  });

  it('plants on fertile land that no farm works', () => {
    const { state, resources, tiles } = makePlanter({ avoid: ['field'] });
    resources.claim!('field', CENTRE.col, CENTRE.row, true);
    resources.claim!('field', CENTRE.col, CENTRE.row, false);
    plantAll(resources);
    for (const t of tiles) expect(state.trees.get(t.col, t.row)).toBeGreaterThan(0);
  });

  it('checks its config', () => {
    expect(() => makePlanter({ terrains: [] })).toThrow(/list its terrains/);
    expect(() => makePlanter({ avoid: ['forest'] })).toThrow(/not a terrain source/);
    expect(() => makePlanter({ maxPathBand: -1 })).toThrow(/maxPathBand/);
  });

  it('lets a forester with an output-less recipe replant the land around it', () => {
    const data = parseProduction({
      goods: [{ id: 'logs', name: 'Logs', group: 'building', endUse: true }],
      buildings: [
        { id: 'forester', name: 'Forester', maxWorkers: 1, extraction: true },
        { id: 'woodcutter', name: 'Woodcutter', maxWorkers: 1, extraction: true },
      ],
      recipes: [
        {
          id: 'logs',
          building: 'woodcutter',
          workTicks: 5,
          outputs: [{ good: 'logs', amount: 1 }],
          resource: 'forest',
        },
        { id: 'plant-trees', building: 'forester', workTicks: 10, outputs: [], resource: 'planting' },
      ],
    }).data;
    const sim = new Simulation({
      seed: 3,
      modules: [
        timeModule,
        seasonsModule,
        worldModule,
        knowledgeModule,
        resourcesModule,
        fixedWorkforceModule,
        instantNetworkModule,
        createProductionModule(data),
      ],
      config: [
        {
          time: { ticksPerDay: TICKS_PER_DAY, daysPerSeason: DAYS_PER_SEASON },
          world: {
            generator: 'flat',
            widthChunks: 1,
            heightChunks: 1,
            trees: { stages: 3, ticksPerStage: 20, reseedPercent: 0 },
          },
          resources: {
            sources: [
              { name: 'forest', kind: 'trees', reach: 2 },
              { name: 'planting', kind: 'plant', reach: 2, terrains: ['grass', 'forest'] },
            ],
          },
          instantNetwork: { defaultMax: 1000 },
          production: { toolGood: '' },
        },
      ],
    });
    const state = sim.stateOf<WorldState>('world');
    const place = (building: string, col: number, row: number) =>
      sim.enqueue({ tick: sim.tick, player: 0, type: 'production/place', data: { building, col, row } });
    const tiles = around({ col: 10, row: 10 }, 2);
    const mature = () => tiles.filter((t) => state.trees.get(t.col, t.row) === 3).length;
    // A woodcutter clears the area first.
    place('woodcutter', 10, 10);
    for (let i = 0; i < 400; i++) sim.step();
    expect(mature()).toBe(0);

    place('forester', 10, 10);
    for (let i = 0; i < 400; i++) sim.step();
    // The forester planted, and the woodcutter felled what grew: both keep working.
    const logs = sim.stateOf<InstantNetworkState>('instantNetwork').stock.get('0|logs') ?? 0;
    expect(logs).toBeGreaterThan(tiles.length);
    const snapshot = sim.snapshot().modules['production'] as {
      buildings: { type: string; status: number }[];
    };
    expect(snapshot.buildings.find((b) => b.type === 'forester')!.status).toBe(0);
  });
});
