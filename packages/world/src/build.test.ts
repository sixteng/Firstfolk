import { defineModule, Simulation } from '@game/sim';
import { timeModule } from '@game/time';
import { describe, expect, it } from 'vitest';
import type { BuildKind } from './build';
import { offsetSteps } from './hex';
import type { DenseLayerWriter } from './layers';
import { FOOTPRINT_LAYER, FOOTPRINT_WALL, worldModule, type WorldService } from './world';

/** A module that adds vetoes in init and places things with a command, like real modules do. */
function probe(vetoes: { id: string; priority: number; reason: string; at: number }[]) {
  return defineModule<{ placed: number }, object>({
    id: 'probe',
    needs: ['world'],
    defaults: {},
    init(ctx) {
      const world = ctx.service('world');
      for (const v of vetoes) {
        world.addBuildVeto({
          id: v.id,
          priority: v.priority,
          check: (col) => (col === v.at ? v.reason : null),
        });
      }
      return { placed: 0 };
    },
    commands: {
      place(s, d, ctx) {
        const { col, row, kind } = d as { col: number; row: number; kind: BuildKind };
        if (ctx.service('world').permitBuild(col, row, kind)) s.placed++;
      },
    },
    hash: (s, h) => void h.u32(s.placed),
  });
}

function makeSim(vetoes: Parameters<typeof probe>[0] = [], world: object = {}) {
  const service: { world?: WorldService } = {};
  const grab = defineModule({
    id: 'grab',
    needs: ['world'],
    defaults: {},
    init: (ctx) => void (service.world = ctx.service('world')),
    hash: () => {},
  });
  const sim = new Simulation({
    seed: 1,
    modules: [timeModule, worldModule, probe(vetoes), grab],
    config: [{ world: { widthChunks: 1, heightChunks: 1, generator: 'flat', ...world } }],
  });
  return { sim, world: service.world! };
}

describe('build rules', () => {
  it('allows flat dry land and refuses off the map', () => {
    const { sim, world } = makeSim();
    expect(world.canBuild(5, 5, 'building')).toBeNull();
    expect(world.canBuild(-1, 5, 'house')).toBe('off-map');
    expect(world.canBuild(5, 64, 'depot')).toBe('off-map');
    expect(sim.query('can-build', ['hq', '5', '5'])).toMatchObject({ ok: true, reason: null });
    expect(() => sim.query('can-build', ['castle', '5', '5'])).toThrow(/kind/);
  });

  it('refuses unbuildable terrain and steep ground', () => {
    const { world } = makeSim([], { build: { unbuildableTerrains: ['grass'], maxSlope: 3 } });
    // The flat map is grass with a sprinkle of forest.
    expect(world.canBuild(5, 5, 'building')).toBe('bad-ground');

    const real = new Simulation({
      seed: 1,
      modules: [timeModule, worldModule],
      config: [{ world: { widthChunks: 1, heightChunks: 1 } }],
    });
    const reasons = new Set<unknown>();
    for (let row = 0; row < 64; row++) {
      for (let col = 0; col < 64; col++) {
        reasons.add(
          (real.query('can-build', ['building', String(col), String(row)]) as { reason: unknown }).reason,
        );
      }
    }
    expect(reasons).toContain('too-steep');
    expect(reasons).toContain(null);
  });

  it('takes only mountain buildings on mountain ground, on steeper ground there', () => {
    const { sim, world } = makeSim([], {
      build: {
        unbuildableTerrains: [],
        maxSlope: 3,
        mountain: { terrains: ['mountain'], buildings: ['coal-mine'], maxSlope: 4 },
      },
    });
    const ws = sim.stateOf<{ terrain: DenseLayerWriter; height: DenseLayerWriter }>('world');
    for (let row = 10; row < 30; row++)
      for (let col = 10; col < 30; col++) ws.terrain.set(col, row, world.terrainId('mountain'));
    expect(world.canBuild(20, 20, 'building')).toBe('mountain');
    expect(world.canBuild(20, 20, 'building', 'sawmill')).toBe('mountain');
    expect(world.canBuild(20, 20, 'house')).toBe('mountain');
    expect(world.canBuild(20, 20, 'building', 'coal-mine')).toBeNull();
    expect(sim.query('can-build', ['building:coal-mine', '20', '20'])).toMatchObject({ ok: true });
    // A step of 4: too steep elsewhere, fine for a mine.
    ws.height.set(21, 20, 4);
    expect(world.canBuild(20, 20, 'building', 'coal-mine')).toBeNull();
    ws.terrain.set(20, 20, world.terrainId('grass'));
    expect(world.canBuild(20, 20, 'building', 'coal-mine')).toBe('too-steep');
  });

  it('puts a mountain-only depot type on mountain ground and nowhere else', () => {
    const { sim, world } = makeSim([], {
      build: {
        unbuildableTerrains: [],
        maxSlope: 3,
        mountain: {
          terrains: ['mountain'],
          buildings: ['coal-mine', 'mountain-depot'],
          only: ['mountain-depot'],
          maxSlope: 4,
        },
      },
    });
    const ws = sim.stateOf<{ terrain: DenseLayerWriter }>('world');
    for (let row = 10; row < 30; row++)
      for (let col = 10; col < 30; col++) ws.terrain.set(col, row, world.terrainId('mountain'));
    expect(world.canBuild(20, 20, 'depot', 'mountain-depot')).toBeNull();
    expect(world.canBuild(20, 20, 'depot')).toBe('mountain');
    // Only a depot may name it: a house can't sneak up by naming a mountain building.
    expect(world.canBuild(20, 20, 'house', 'coal-mine')).toBe('mountain');
    expect(world.canBuild(40, 40, 'depot', 'mountain-depot')).toBe('not-mountain');
    expect(world.canBuild(40, 40, 'depot')).toBeNull();
    expect(sim.query('can-build', ['depot', '20', '20', 'mountain-depot'])).toMatchObject({ ok: true });
  });

  it('keeps the pad away from cliff edges', () => {
    const { sim, world } = makeSim([], { cliffStep: 4 });
    const { height } = sim.stateOf<{ height: DenseLayerWriter }>('world');
    // A cliff between columns 22 and 23.
    for (let row = 0; row < 64; row++) for (let col = 23; col < 64; col++) height.set(col, row, 8);
    expect(world.canBuild(20, 20, 'building')).toBeNull();
    // Its neighbour 22 stands at the edge: the pad would touch the cliff.
    expect(world.canBuild(21, 20, 'building')).toBe('cliff');
    expect(world.canBuild(25, 20, 'building')).toBeNull();
  });

  it('asks vetoes by priority then id, not in the order they were added', () => {
    const { world } = makeSim([
      { id: 'late', priority: 50, reason: 'late', at: 3 },
      { id: 'b', priority: 10, reason: 'b', at: 3 },
      { id: 'a', priority: 10, reason: 'a', at: 3 },
    ]);
    expect(world.canBuild(3, 3, 'house')).toBe('a');
    expect(world.canBuild(-3, 3, 'house')).toBe('off-map');
    expect(world.canBuild(4, 3, 'house')).toBeNull();
    expect(() => world.addBuildVeto({ id: 'a', priority: 0, check: () => null })).toThrow(/twice/);
  });

  it('keeps rejected commands for the HUD and in the state hash', () => {
    const { sim } = makeSim([{ id: 'x', priority: 10, reason: 'nope', at: 3 }]);
    const run = (col: number) => {
      sim.enqueue({ tick: sim.tick, player: 0, type: 'place', data: { col, row: 2, kind: 'building' } });
      sim.step();
    };
    run(4);
    const before = sim.hash();
    expect(sim.query('rejections', [])).toEqual([]);
    run(3);
    expect(sim.query('rejections', [])).toEqual([
      { seq: 1, tick: 1, kind: 'building', col: 3, row: 2, reason: 'nope' },
    ]);
    expect(sim.stateOf<{ placed: number }>('probe').placed).toBe(1);
    const snap = sim.snapshot().modules['world'] as { rejections: unknown[] };
    expect(snap.rejections).toHaveLength(1);
    expect(sim.hash()).not.toBe(before);
    for (let i = 0; i < 10; i++) run(3);
    const kept = sim.query('rejections', []) as { seq: number }[];
    expect(kept).toHaveLength(8);
    expect(kept.at(-1)!.seq).toBe(11);
  });

  it('finds the nearest buildable tile', () => {
    const { sim } = makeSim([{ id: 'x', priority: 10, reason: 'nope', at: 32 }]);
    expect(sim.query('build-spot', ['house', '32', '32', '0'])).toBeNull();
    const spot = sim.query('build-spot', ['house', '32', '32']) as { col: number; row: number };
    expect(spot.col).not.toBe(32);
    expect(Math.abs(spot.row - 32) + Math.abs(spot.col - 32)).toBeLessThanOrEqual(2);
  });
});

describe('building footprints', () => {
  it('give a building a door, clear its yard of trees and keep them clear', () => {
    const { sim, world } = makeSim([], { trees: { stages: 2, ticksPerStage: 5, reseedPercent: 100 } });
    const trees = world.layers.denseLayer('trees');
    const steps = offsetSteps(10);
    // Plant a young tree on every tile of the yard first.
    const yard = [[10, 10], ...steps.map(([dc, dr]) => [10 + dc, 10 + dr])] as [number, number][];
    for (const [c, r] of yard) {
      world.clearTree(c, r);
      sim.step();
      expect(world.plantTree(c, r)).toBe(true);
    }
    const door = world.occupy(10, 10);
    expect(door).toBe(4); // south-west, facing the camera
    expect(world.doorOf(10, 10)).toEqual({ col: 9, row: 11 });
    for (const [c, r] of yard) expect(trees.get(c, r)).toBe(0);
    // Nothing grows back, and nobody can plant there.
    for (let i = 0; i < 40; i++) sim.step();
    for (const [c, r] of yard) {
      expect(trees.get(c, r)).toBe(0);
      expect(world.plantTree(c, r)).toBe(false);
    }
    // Two tiles out is no yard.
    expect(world.plantTree(12, 10)).toBe(true);
    world.vacate(10, 10);
    expect(world.doorOf(10, 10)).toBeNull();
    expect(world.plantTree(10, 10)).toBe(true);
  });

  it('only permit tiles where a door fits, so a placed building always gets one', () => {
    // A generated map with water and slopes, packed with buildings wherever the rules allow.
    const { world } = makeSim([], { generator: 'continents' });
    let placed = 0;
    for (let row = 0; row < 64; row++) {
      for (let col = 0; col < 64; col++) {
        if (world.canBuild(col, row, 'building') !== null) continue;
        expect(world.occupy(col, row), `${col} ${row}`).toBeGreaterThanOrEqual(0);
        placed++;
      }
    }
    expect(placed).toBeGreaterThan(20);
  });

  it('never block a door or wall a building in', () => {
    const { world } = makeSim();
    const footprint = world.layers.denseLayer(FOOTPRINT_LAYER);
    world.occupy(10, 10);
    const door = world.doorOf(10, 10)!;
    expect(door).toEqual({ col: 9, row: 11 });
    expect(world.canBuild(10, 10, 'house')).toBe('occupied');
    expect(world.canBuild(door.col, door.row, 'building')).toBe('doorway');
    // The other neighbours are under its walls: nobody builds or walks there.
    for (const [dc, dr] of offsetSteps(10)) {
      const c = 10 + dc;
      const r = 10 + dr;
      if (c === door.col && r === door.row) expect(footprint.get(c, r)).toBe(0);
      else {
        expect(footprint.get(c, r)).toBe(FOOTPRINT_WALL);
        expect(world.canBuild(c, r, 'building')).toBe('occupied');
      }
    }
    // Two steps out is free, unless the new walls would close the door.
    expect(world.canBuild(12, 10, 'building')).toBeNull();
    expect(world.canBuild(8, 11, 'building')).toBe('doorway');
    // Nor may they close the doorstep, the tile beyond the door: (9, 12), next to (8, 12).
    expect(world.canBuild(8, 12, 'building')).toBe('doorway');
    world.occupy(12, 10);
    expect(footprint.get(11, 10)).toBe(FOOTPRINT_WALL);
    // A wall two buildings share stays up until both are gone.
    world.vacate(10, 10);
    expect(footprint.get(11, 10)).toBe(FOOTPRINT_WALL);
    expect(footprint.get(9, 10)).toBe(0);
    world.vacate(12, 10);
    expect(footprint.get(11, 10)).toBe(0);
  });
});
