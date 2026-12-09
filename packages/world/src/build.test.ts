import { defineModule, Simulation } from '@game/sim';
import { timeModule } from '@game/time';
import { describe, expect, it } from 'vitest';
import type { BuildKind } from './build';
import { worldModule, type WorldService } from './world';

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
