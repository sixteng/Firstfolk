import { describe, expect, it } from 'vitest';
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
    const world = sim.snapshot().modules['world'] as { widthChunks: number; chunks: unknown[] };
    expect(world.widthChunks).toBe(2);
    expect(world.chunks).toHaveLength(4);
  });
});
