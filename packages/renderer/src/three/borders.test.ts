import { hexDistance, offsetToAxial } from '@game/world';
import { describe, expect, it } from 'vitest';
import { borderEdges } from './borders';
import { areaEdges } from './highlights';

const within = (claims: { col: number; row: number; radius: number }[]) => {
  const out: { col: number; row: number }[] = [];
  for (let row = 0; row < 60; row++)
    for (let col = 0; col < 60; col++)
      if (claims.some((c) => hexDistance(offsetToAxial(c.col, c.row), offsetToAxial(col, row)) <= c.radius))
        out.push({ col, row });
  return out;
};
const keys = (edges: { col: number; row: number; side: number }[]) =>
  edges.map((e) => `${e.col},${e.row},${e.side}`).sort();

describe('borders', () => {
  it('goes once around all claims together, with no line where they overlap', () => {
    const claims = [
      { col: 25, row: 25, radius: 10 },
      { col: 36, row: 27, radius: 5 },
      // Wholly inside the first: adds nothing.
      { col: 24, row: 22, radius: 3 },
      // On its own.
      { col: 50, row: 50, radius: 4 },
    ];
    expect(keys(borderEdges(claims))).toEqual(keys(areaEdges(within(claims))));
  });

  it('is empty without land', () => {
    expect(borderEdges([])).toEqual([]);
  });
});
