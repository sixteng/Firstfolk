import type { ProductionSnapshot } from '@game/production';
import { describe, expect, it } from 'vitest';
import { SimConsole } from '../console/simConsole';
import { createGameSim, FOUND_AT_START } from './createGameSim';

const flat = {
  id: 'small-flat',
  version: '0.0.0',
  title: 'Small flat test map',
  dependencies: ['base'],
  config: {
    world: { widthChunks: 2, heightChunks: 2, generator: 'flat' },
    production: { construction: false },
  },
};

type Tile = { col: number; row: number };

/** The base game with its HQ, a console, and one workshop of a type near it. */
function start(type: string) {
  const { sim } = createGameSim(5, [flat], [FOUND_AT_START]);
  const c = new SimConsole(sim, { seed: 5 });
  const ask = (line: string) => {
    const r = c.exec(line);
    if (!r.ok) throw new Error(`${line}: ${r.text}`);
    return r.value;
  };
  ask('step 10');
  const hq = (ask('depots') as (Tile & { network: number })[])[0]!;
  ask(`unlock ${type}; step`);
  const at = ask(`build-spot building:${type} ${hq.col} ${hq.row} 5`) as Tile;
  ask(`place ${type} ${at.col} ${at.row}; step 5`);
  const stock = (good: string) =>
    (ask('stock') as { good: string; stock: number }[]).find((l) => l.good === good)?.stock ?? 0;
  const building = () => (c.sim.snapshot().modules['production'] as ProductionSnapshot).buildings[0]!;
  return { ask, stock, building };
}

describe('Keep and Make up to', () => {
  it('Keep never stops a workshop, and Make up to does', () => {
    const { ask, stock } = start('sawmill');
    ask('add-stock logs 60; add-stock planks -100');
    // Keep far below and far above what is made: the workshop only looks at Make up to.
    ask('line planks 0 12; step 6000');
    const made = stock('planks');
    expect(made).toBeGreaterThanOrEqual(12);
    ask('line planks 200 12; step 3000');
    expect(stock('planks')).toBe(made);
    ask('add-stock logs 60; line planks 1 30; step 8000');
    expect(stock('planks')).toBeGreaterThanOrEqual(30);
  });

  it('lets workers eat below Keep: a town never starves next to its own bread', () => {
    const { ask, stock, building } = start('sawmill');
    ask('add-stock logs 60; add-stock bread 12; line bread 500 0; line fish 500 0; step');
    const before = stock('bread');
    ask('step 3000');
    expect(stock('bread')).toBeLessThan(before);
    expect(building().rationTier).not.toBeNull();
  });
});
