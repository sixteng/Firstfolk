import { defineModule, Simulation } from '@game/sim';
import { timeModule } from '@game/time';
import {
  hexDistance,
  offsetSteps,
  offsetToAxial,
  type DenseLayerWriter,
  type WorldService,
} from '@game/world';
import { worldModule } from '@game/world';
import { describe, expect, it } from 'vitest';
import { pathfindingModule, type PathfindingService } from './index';

/** Owns a cost layer and holds the services, the way logistics would. */
interface Probe {
  pf: PathfindingService;
  band: DenseLayerWriter;
  terrainAt: (col: number, row: number) => number;
  forest: number;
}
const probe = defineModule<Probe, object>({
  id: 'probe',
  needs: ['world', 'pathfinding'],
  defaults: {},
  init(ctx) {
    const world = ctx.service('world');
    return {
      pf: ctx.service('pathfinding'),
      band: world.layers.registerDense({ id: 'path-band', owner: 'probe', type: 'u8' }),
      terrainAt: (col, row) => world.layers.denseLayer('terrain').get(col, row),
      forest: world.terrainId('forest'),
    };
  },
  hash: () => {},
});

function setup(forestCost = 90) {
  const sim = new Simulation({
    seed: 3,
    modules: [timeModule, worldModule, pathfindingModule, probe],
    config: [
      {
        world: { widthChunks: 2, heightChunks: 2, generator: 'flat' },
        pathfinding: {
          profiles: [
            {
              name: 'porter',
              terrain: [
                { terrain: 'grass', cost: 60 },
                { terrain: 'forest', cost: forestCost },
              ],
              slopeUp: 0,
              slopeDown: 0,
              modifiers: [{ layer: 'path-band', percent: [100, 50] }],
            },
          ],
        },
      },
    ],
  });
  return sim.stateOf<Probe>('probe');
}

const W = 128;
const at = (t: number) => ({ col: t % W, row: Math.floor(t / W) });

function routeCost(pf: PathfindingService, sc: number, sr: number, tiles: Int32Array): number {
  let cost = 0;
  let c = sc;
  let r = sr;
  for (const t of tiles) {
    const n = at(t);
    expect(hexDistance(offsetToAxial(c, r), offsetToAxial(n.col, n.row))).toBe(1);
    cost += pf.stepCost(0, c, r, n.col, n.row);
    c = n.col;
    r = n.row;
  }
  return cost;
}

describe('pathfinding', () => {
  it('finds a connected route that ends on the goal', () => {
    const { pf } = setup();
    const route = pf.route(0, 10, 10, 40, 25)!;
    expect(route).not.toBeNull();
    expect(at(route[route.length - 1]!)).toEqual({ col: 40, row: 25 });
    expect(routeCost(pf, 10, 10, route)).toBeGreaterThan(0);
    expect(pf.route(0, 5, 5, 5, 5)).toEqual(new Int32Array(0));
  });

  it('finds the same routes again, whatever was looked for in between', () => {
    const { pf } = setup();
    const asked: [number, number, number, number][] = [
      [10, 10, 100, 90],
      [100, 90, 12, 14],
      [60, 5, 61, 120],
    ];
    const fresh = asked.map((a) => setup().pf.route(0, ...a));
    for (let round = 0; round < 3; round++)
      asked.forEach((a, i) => expect(pf.route(0, ...a)).toEqual(fresh[i]));
  });

  it('agrees with the cost field on the cheapest cost', () => {
    const { pf } = setup();
    const field = pf.field(0, 30, 30, 20);
    for (const [c, r] of [
      [40, 35],
      [15, 22],
      [30, 49],
    ] as const) {
      const route = pf.route(0, 30, 30, c, r)!;
      expect(routeCost(pf, 30, 30, route)).toBe(field.costAt(c, r));
      const out = field.pathFromOrigin(c, r)!;
      expect(routeCost(pf, 30, 30, out)).toBe(field.costAt(c, r));
      const back = field.pathToOrigin(c, r)!;
      expect(at(back[back.length - 1]!)).toEqual({ col: 30, row: 30 });
      expect(back.length).toBe(out.length);
    }
  });

  it('walks around impassable terrain', () => {
    const { pf, terrainAt, forest } = setup(0);
    let forestTiles = 0;
    for (let r = 0; r < 64; r++) for (let c = 0; c < 64; c++) if (terrainAt(c, r) === forest) forestTiles++;
    expect(forestTiles).toBeGreaterThan(100);
    const route = pf.route(0, 2, 2, 60, 60)!;
    expect(route).not.toBeNull();
    for (const t of route) {
      const { col, row } = at(t);
      expect(terrainAt(col, row)).not.toBe(forest);
    }
  });

  it('uses layer cost rules, rebuilt only after invalidate', () => {
    const { pf, band } = setup();
    const before = pf.stepCost(0, 10, 10, 11, 10);
    band.set(11, 10, 1);
    // Cached table: the change is not seen until the owner reports it.
    expect(pf.stepCost(0, 10, 10, 11, 10)).toBe(before);
    pf.invalidate(0);
    expect(pf.stepCost(0, 10, 10, 11, 10)).toBe(Math.floor(before / 2));
  });

  it('prefers a cheap worn line', () => {
    const { pf, band } = setup();
    // A worn line one row off the straight line, cheap enough to detour onto.
    for (let col = 5; col <= 60; col++) band.set(col, 21, 1);
    pf.invalidate(0);
    const route = pf.route(0, 5, 20, 60, 20)!;
    const onLine = [...route].filter((t) => at(t).row === 21).length;
    expect(onLine).toBeGreaterThan(40);
  });
});

describe('buildings (entryLayer)', () => {
  function withBuildings() {
    const holder = defineModule<{ pf: PathfindingService; world: WorldService }, object>({
      id: 'holder',
      needs: ['world', 'pathfinding'],
      defaults: {},
      init: (ctx) => ({ pf: ctx.service('pathfinding'), world: ctx.service('world') }),
      hash: () => {},
    });
    const sim = new Simulation({
      seed: 3,
      modules: [timeModule, worldModule, pathfindingModule, holder],
      config: [
        {
          world: { widthChunks: 2, heightChunks: 2, generator: 'flat' },
          pathfinding: {
            profiles: [
              {
                name: 'porter',
                terrain: [
                  { terrain: 'grass', cost: 60 },
                  { terrain: 'forest', cost: 60 },
                ],
                slopeUp: 0,
                slopeDown: 0,
                modifiers: [],
                entryLayer: 'footprint',
              },
            ],
          },
        },
      ],
    });
    return sim.stateOf<{ pf: PathfindingService; world: WorldService }>('holder');
  }

  it('can be weighed in a cost field before they stand', () => {
    const { pf, world } = withBuildings();
    const width = world.layers.widthTiles;
    const entries = () => {
      const walls = new Map<number, number>();
      const layer = world.layers.denseLayer('footprint');
      for (let r = 18; r <= 22; r++)
        for (let c = 23; c <= 27; c++) if (layer.get(c, r)) walls.set(r * width + c, layer.get(c, r));
      return walls;
    };
    const open = pf.field(0, 20, 20, 8);
    world.occupy(25, 20);
    const walls = entries();
    const built = pf.field(0, 20, 20, 8);
    world.vacate(25, 20);
    expect(walls.size).toBe(6);
    expect([...pf.field(0, 20, 20, 8, walls).cost]).toEqual([...built.cost]);
    // Only for that one field.
    expect([...pf.field(0, 20, 20, 8).cost]).toEqual([...open.cost]);
    expect([...built.cost]).not.toEqual([...open.cost]);
  });

  it('go round a building and enter it only by its door', () => {
    const { pf, world } = withBuildings();
    const straight = pf.route(0, 20, 20, 30, 20)!;
    expect(straight.length).toBe(10);
    // A building in the middle of the straight line.
    expect(world.occupy(25, 20)).toBeGreaterThanOrEqual(0);
    const door = world.doorOf(25, 20)!;
    const round = pf.route(0, 20, 20, 30, 20)!;
    expect([...round]).not.toContain(20 * W + 25);
    expect(round.length).toBeGreaterThan(10);
    // Into the building: the last step comes from the door.
    const into = pf.route(0, 20, 20, 25, 20)!;
    expect(at(into[into.length - 2]!)).toEqual(door);
    // Out of it: the first step is the door.
    const out = pf.route(0, 25, 20, 30, 20)!;
    expect(at(out[0]!)).toEqual(door);
    // Walls are walls: from a side neighbour straight in costs nothing, i.e. is no step.
    expect(pf.stepCost(0, 26, 20, 25, 20)).toBe(0);
    expect(pf.stepCost(0, door.col, door.row, 25, 20)).toBeGreaterThan(0);
    // The other neighbours lie under its walls: routes keep off them, though anyone caught there may leave.
    const walls = offsetSteps(20)
      .map(([dc, dr]) => ({ col: 25 + dc, row: 20 + dr }))
      .filter((t) => t.col !== door.col || t.row !== door.row);
    expect(walls).toHaveLength(5);
    for (const t of walls) {
      expect([...round]).not.toContain(t.row * W + t.col);
      expect(pf.stepCost(0, t.col + 1, t.row + 2, t.col, t.row)).toBe(0);
    }
    expect(pf.stepCost(0, 26, 20, 27, 20)).toBeGreaterThan(0);
    // Gone again: the straight line is back.
    world.vacate(25, 20);
    expect(pf.route(0, 20, 20, 30, 20)!.length).toBe(10);
  });

  it('cost fields reach a building through its door', () => {
    const { pf, world } = withBuildings();
    world.occupy(25, 20);
    const door = world.doorOf(25, 20)!;
    const field = pf.field(0, 20, 20, 10);
    const path = field.pathFromOrigin(25, 20)!;
    expect(at(path[path.length - 2]!)).toEqual(door);
  });
});

describe('cliffs', () => {
  /** A plateau 6 high east of column 30, with a ramp up at rows 40..42. */
  function plateau() {
    const holder = defineModule<{ pf: PathfindingService }, object>({
      id: 'holder',
      needs: ['world', 'pathfinding'],
      defaults: {},
      init: (ctx) => ({ pf: ctx.service('pathfinding') }),
      hash: () => {},
    });
    const sim = new Simulation({
      seed: 3,
      modules: [timeModule, worldModule, pathfindingModule, holder],
      config: [
        {
          world: { widthChunks: 2, heightChunks: 2, generator: 'flat', cliffStep: 4 },
          pathfinding: {
            profiles: [
              {
                name: 'porter',
                terrain: [
                  { terrain: 'grass', cost: 60 },
                  { terrain: 'forest', cost: 60 },
                ],
                slopeUp: 0,
                slopeDown: 0,
                modifiers: [],
              },
            ],
          },
        },
      ],
    });
    const { height } = sim.stateOf<{ height: DenseLayerWriter }>('world');
    for (let row = 0; row < W; row++) {
      for (let col = 30; col < W; col++) height.set(col, row, 6);
      if (row >= 40 && row <= 42) height.set(29, row, 3);
    }
    return sim.stateOf<{ pf: PathfindingService }>('holder').pf;
  }

  it('a step of more than cliffStep is no step at all', () => {
    const pf = plateau();
    expect(pf.stepCost(0, 29, 20, 30, 20)).toBe(0);
    expect(pf.stepCost(0, 30, 20, 29, 20)).toBe(0);
    expect(pf.stepCost(0, 29, 41, 30, 41)).toBeGreaterThan(0);
    expect(pf.stepCost(0, 28, 41, 29, 41)).toBeGreaterThan(0);
  });

  it('routes go up the ramp, and fields leave the plateau out where it has none', () => {
    const pf = plateau();
    const route = pf.route(0, 20, 20, 40, 20)!;
    expect(route).not.toBeNull();
    // Up by the ramp: the route crosses column 29/30 on rows 40..42.
    expect([...route].some((t) => at(t).row >= 40 && at(t).row <= 42 && at(t).col === 29)).toBe(true);
    const field = pf.field(0, 25, 20, 8);
    expect(field.costAt(28, 20)).toBeGreaterThan(0);
    expect(field.costAt(31, 20)).toBe(-1);
  });
});
