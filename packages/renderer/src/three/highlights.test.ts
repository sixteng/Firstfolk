import { offsetToWorld } from '@game/world';
import { describe, expect, it } from 'vitest';
import { areaEdges, worldToOffset } from './highlights';

describe('worldToOffset', () => {
  it('finds the tile whose centre a point is nearest', () => {
    for (const [col, row] of [
      [0, 0],
      [5, 3],
      [12, 8],
      [63, 64],
    ] as const) {
      const p = offsetToWorld(col, row, 1);
      expect(worldToOffset(p.x, p.y, 1)).toEqual({ col, row });
      expect(worldToOffset(p.x + 0.4, p.y - 0.4, 1)).toEqual({ col, row });
    }
  });
});

describe('areaEdges', () => {
  it('outlines a lone tile on all six sides', () => {
    expect(areaEdges([{ col: 4, row: 4 }])).toHaveLength(6);
  });
  it('leaves out the sides two neighbouring tiles share', () => {
    // Same row, next column: side 0 faces +x.
    const edges = areaEdges([
      { col: 4, row: 4 },
      { col: 5, row: 4 },
    ]);
    expect(edges).toHaveLength(10);
    expect(edges).not.toContainEqual({ col: 4, row: 4, side: 0 });
    expect(edges).not.toContainEqual({ col: 5, row: 4, side: 3 });
  });
  it('counts a tile listed twice once', () => {
    expect(
      areaEdges([
        { col: 1, row: 1 },
        { col: 1, row: 1 },
      ]),
    ).toHaveLength(6);
  });
});
