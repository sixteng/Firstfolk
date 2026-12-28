import { hexDistance, offsetSteps, offsetToAxial } from '@game/world';
import { describe, expect, it } from 'vitest';
import { borderEdges, ownerColour } from './borders';
import { areaEdges } from './highlights';

describe('borders', () => {
  it("run along the same sides as an area's outline, whichever way the side is counted", () => {
    const tiles: { col: number; row: number }[] = [];
    for (let row = 0; row < 30; row++)
      for (let col = 0; col < 30; col++)
        if (hexDistance(offsetToAxial(14, 15), offsetToAxial(col, row)) <= 6) tiles.push({ col, row });
    const own = new Set(tiles.map((t) => `${t.col},${t.row}`));
    // As the simulation tells them: tile and side in World's order.
    const edges = tiles.flatMap(({ col, row }) =>
      offsetSteps(row).flatMap(([dc, dr], dir) =>
        own.has(`${col + dc},${row + dr}`) ? [] : [col, row, dir],
      ),
    );
    const drawn = borderEdges([{ owner: 2, edges: Int32Array.from(edges) }]);
    const keys = (list: { col: number; row: number; side: number }[]) =>
      list.map((e) => `${e.col},${e.row},${e.side}`).sort();
    expect(keys(drawn)).toEqual(keys(areaEdges(tiles)));
    expect(drawn.every((e) => e.owner === 2)).toBe(true);
  });

  it('tell owners apart, and are empty without land', () => {
    expect(ownerColour(2)).not.toBe(ownerColour(1));
    expect(borderEdges([])).toEqual([]);
  });
});
