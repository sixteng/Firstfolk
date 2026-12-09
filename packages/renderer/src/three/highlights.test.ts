import { offsetToWorld } from '@game/world';
import { describe, expect, it } from 'vitest';
import { worldToOffset } from './highlights';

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
