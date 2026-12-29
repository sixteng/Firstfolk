import { describe, expect, it } from 'vitest';
import { RIVALS_DEFAULTS } from './config';
import { choose, type Search } from './search';
import type { Ctx } from './town';

/** Just enough of a game to choose in: every way is `steps(col)` long, or missing. */
function game(steps: (col: number) => number | null) {
  const asked: number[] = [];
  const services: Record<string, unknown> = {
    land: { claims: () => [{ col: 0, row: 0, radius: 8 }] },
    world: { doorOf: () => null },
    pathfinding: {
      profile: () => 0,
      route(_p: number, col: number) {
        asked.push(col);
        const n = steps(col);
        return n === null ? null : new Int32Array(n);
      },
    },
  };
  const ctx = { service: (id: string) => services[id], rng: { nextInt: () => 0 } } as unknown as Ctx;
  return { ctx, asked };
}

const search = (): Search => ({
  next: 0,
  found: [10, 20, 30].map((col) => ({ col, row: 5, score: 100 - col })),
});

describe('choosing a place to live', () => {
  it('looks for one way a call, and goes on to the next place', () => {
    const { ctx, asked } = game((col) => (col === 10 ? null : col === 20 ? RIVALS_DEFAULTS.maxWalk + 1 : 50));
    const s = search();
    expect(choose(RIVALS_DEFAULTS, s, ctx)).toBeNull();
    expect(asked).toEqual([10]);
    expect(choose(RIVALS_DEFAULTS, s, ctx)).toBeNull();
    expect(asked).toEqual([10, 20]);
    expect(choose(RIVALS_DEFAULTS, s, ctx)).toEqual({ col: 30, row: 5 });
  });

  it('is done when no place is left', () => {
    const { ctx } = game(() => null);
    const s = search();
    for (let k = 0; k < 3; k++) expect(choose(RIVALS_DEFAULTS, s, ctx)).toBeNull();
    expect(s.found).toEqual([]);
  });
});
