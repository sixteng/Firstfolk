import { defineModule, Simulation } from '@game/sim';
import { describe, expect, it } from 'vitest';
import { timeModule } from '@game/time';
import {
  CHUNK_SHIFT,
  worldModule,
  type WorldService,
  type WorldSnapshot,
  type WorldState,
} from '@game/world';
import baseMod from '@game/mod-base/mod.json';
import baseProduction from '@game/mod-base/production.json';
import { parseProduction } from '@game/production';
import { createGameSim } from './createGameSim';

function hashAfter(seed: number, ticks: number): number {
  const { sim } = createGameSim(seed);
  for (let i = 0; i < ticks; i++) sim.step();
  return sim.hash();
}

describe('game simulation', () => {
  it('is deterministic: same seed gives the same state hash', () => {
    expect(hashAfter(1234, 1500)).toBe(hashAfter(1234, 1500));
  });

  it('gives a different state for a different seed', () => {
    expect(hashAfter(1, 10)).not.toBe(hashAfter(2, 10));
  });

  it('loads the base game as a mod', () => {
    const { mods, sim } = createGameSim(1);
    expect(mods.map((m) => m.id)).toEqual(['base']);
    const world = sim.snapshot().modules['world'] as WorldSnapshot;
    expect(world.widthChunks).toBe(128);
    expect(world.overview?.w).toBe(512);
    expect(world.starts).toHaveLength(1);
    // Only the start changed the map: the start depot and HQ clear their tiles.
    const start = world.starts![0]!;
    const startChunk = (start.row >> CHUNK_SHIFT) * world.widthChunks + (start.col >> CHUNK_SHIFT);
    expect(world.chunks.every((c) => c.index === startChunk)).toBe(true);
  });

  it('maps every resource the base recipes name onto the world', () => {
    const named = parseProduction(baseProduction)
      .data.recipes.map((r) => r.resource)
      .filter(Boolean);
    const sources = (baseMod.config.resources.sources as { name: string }[]).map((s) => s.name);
    expect(named.filter((name) => !sources.includes(name))).toEqual([]);
  });
});

/** Reaches the World service the way another module would. */
const probe = defineModule<{ world: WorldService }, object>({
  id: 'probe',
  needs: ['world'],
  defaults: {},
  init: (ctx) => ({ world: ctx.service('world') }),
  hash: () => {},
});

/** A small map with the real generator, for World behaviour that needs Time. */
function smallWorld(seed = 7) {
  const sim = new Simulation({
    seed,
    modules: [timeModule, worldModule, probe],
    config: [
      {
        time: { ticksPerDay: 50 },
        world: {
          widthChunks: 16,
          heightChunks: 16,
          trees: { stages: 3, ticksPerStage: 20, reseedPercent: 100 },
          deposits: [
            {
              name: 'stone',
              terrains: ['mountain'],
              weight: 1,
              northBias: 0,
              nearWater: false,
              minAmount: 100,
              maxAmount: 100,
              minRadius: 1,
              maxRadius: 2,
            },
          ],
        },
      },
    ],
  });
  const state = sim.stateOf<WorldState>('world');
  const world = sim.stateOf<{ world: WorldService }>('probe').world;
  return { sim, state, world };
}

function find(state: WorldState, test: (col: number, row: number) => boolean): { col: number; row: number } {
  for (let row = 0; row < state.layers.heightTiles; row++) {
    for (let col = 0; col < state.layers.widthTiles; col++) if (test(col, row)) return { col, row };
  }
  throw new Error('No such tile');
}

describe('world', () => {
  it('generating chunks to look at them never changes the state hash', () => {
    const a = smallWorld();
    const b = smallWorld();
    for (let i = 0; i < 256; i += 3) a.state.height.chunk(i);
    a.sim.step();
    b.sim.step();
    expect(a.sim.hash()).toBe(b.sim.hash());
  });

  it('regrows a felled tree through the growth stages', () => {
    const { sim, state, world } = smallWorld();
    const mature = world.matureTreeStage;
    const at = find(state, (c, r) => state.trees.get(c, r) === mature);
    expect(world.takeTree(at.col, at.row)).toBe(true);
    expect(world.takeTree(at.col, at.row)).toBe(false);
    expect(state.trees.get(at.col, at.row)).toBe(0);
    for (let i = 0; i < 20 * mature + 5; i++) sim.step();
    expect(state.trees.get(at.col, at.row)).toBe(mature);
  });

  it('clears a tile for a building: the tree goes and does not grow back', () => {
    const { sim, state, world } = smallWorld();
    const mature = world.matureTreeStage;
    const at = find(state, (c, r) => state.trees.get(c, r) === mature);
    // Felled with reseeding on, so a sapling is booked; then something is built there.
    expect(world.takeTree(at.col, at.row)).toBe(true);
    expect(world.clearTree(at.col, at.row)).toBe(false);
    for (let i = 0; i < 20 * mature + 5; i++) sim.step();
    expect(state.trees.get(at.col, at.row)).toBe(0);
    expect(state.treeGrowth.get(at.col, at.row)).toBeUndefined();

    const other = find(state, (c, r) => state.trees.get(c, r) === mature && !(c === at.col && r === at.row));
    expect(world.clearTree(other.col, other.row)).toBe(true);
    expect(state.trees.get(other.col, other.row)).toBe(0);
  });

  it('starts with the HQ and stock next to the start depot, and no trees under them', () => {
    const { sim } = createGameSim(5);
    const houses = sim.query('houses', []) as {
      quarters: boolean;
      network: number;
      col: number;
      row: number;
    }[];
    const depots = sim.query('depots', []) as { col: number; row: number }[];
    expect(houses.filter((h) => h.quarters)).toMatchObject([{ network: 0 }]);
    expect(sim.query('population', [])).toMatchObject([{ network: 0, pop: 20 }]);
    expect(depots).toHaveLength(1);
    for (const t of [...houses, ...depots]) {
      expect((sim.query('tile', [String(t.col), String(t.row)]) as { tree: number }).tree).toBe(0);
    }
    expect(sim.query('stock', [])).toContainEqual({ good: 'tools', stock: 16, keep: 20 });
  });

  it('mines deposits down to nothing', () => {
    const { state, world } = smallWorld();
    let tile: { col: number; row: number } | null = null;
    for (let i = 0; i < 256 && !tile; i++) {
      const tiles = state.deposits.tilesInChunk(i);
      if (tiles.length > 0) {
        const t = tiles[0]!;
        tile = { col: t % state.layers.widthTiles, row: Math.floor(t / state.layers.widthTiles) };
      }
    }
    expect(tile).not.toBeNull();
    const { col, row } = tile!;
    expect(world.terrainId('mountain')).toBe(state.terrain.get(col, row));
    const start = world.deposit(col, row)!.amount;
    expect(world.mine(col, row, 30)).toBe(Math.min(30, start));
    expect(world.mine(col, row, 100000)).toBe(Math.max(0, start - 30));
    expect(world.deposit(col, row)).toBeNull();
  });

  it('lets fish stocks recover day by day', () => {
    const { sim, state, world } = smallWorld();
    const at = find(state, (c, r) => state.waterBody.get(c, r) > 0);
    const body = state.waterBody.get(at.col, at.row);
    const full = world.fishStock(body);
    expect(full).toBeGreaterThan(0);
    expect(world.takeFish(body, full)).toBe(full);
    expect(world.fishStock(body)).toBe(0);
    for (let i = 0; i < 51; i++) sim.step();
    expect(world.fishStock(body)).toBeGreaterThan(0);
    expect(world.fishStock(body)).toBeLessThan(full);
  });
});

describe('logistics in the game', () => {
  it('porters from the first settlers carry a woodcutter’s logs into the start depot', async () => {
    const { logisticsModule } = await import('@game/logistics');
    type L = import('@game/logistics').LogisticsState;
    const small = {
      id: 'small-flat',
      version: '0.0.0',
      title: 'Small flat test map',
      dependencies: ['base'],
      config: { world: { widthChunks: 2, heightChunks: 2, generator: 'flat' } },
    };
    const { sim } = createGameSim(5, [small]);
    expect(logisticsModule.id).toBe('logistics');
    const s = sim.stateOf<L>('logistics');
    expect(s.dLevel).toEqual([0]);
    const col = s.dCol[0]!;
    const row = s.dRow[0]!;
    sim.enqueue({ tick: 0, player: 0, type: 'population/found', data: { col: col + 2, row } });
    sim.enqueue({
      tick: 0,
      player: 0,
      type: 'production/place',
      data: { building: 'woodcutter', col: col - 3, row: row + 2 },
    });
    sim.enqueue({
      tick: 0,
      player: 0,
      type: 'network/addStock',
      data: { network: 0, good: 'tools', amount: 5 },
    });
    for (let i = 0; i < 6000; i++) sim.step();
    expect(s.dStaff[0]).toBe(4);
    const logs = s.goods.indexOf('logs');
    expect(logs).toBeGreaterThanOrEqual(0);
    expect(s.dStock[0]![logs]).toBeGreaterThan(0);
    expect(s.wear.size).toBeGreaterThan(0);
  });
});
