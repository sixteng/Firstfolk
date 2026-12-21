import { offsetToWorld } from '@game/world';
import { describe, expect, it } from 'vitest';
import { minimapSpans, minimapTile, minimapWindow } from './minimap';

const world = { w: 4000, h: 3000 };
const size = { w: 400, h: 300 };

describe('minimap', () => {
  it('offers doubling steps up to the whole map', () => {
    expect(minimapSpans(2048)).toEqual([128, 256, 512, 1024, 2048]);
    expect(minimapSpans(6144)).toEqual([128, 256, 512, 1024, 2048, 4096, 6144]);
    expect(minimapSpans(64)).toEqual([64]);
  });

  it('starts around the view and stays on the map', () => {
    expect(minimapWindow(null, { x: 1000, y: 1000 }, size, world)).toEqual({ x: 800, y: 850, ...size });
    expect(minimapWindow(null, { x: 10, y: 2990 }, size, world)).toEqual({ x: 0, y: 2700, ...size });
    expect(minimapWindow(null, { x: 10, y: 10 }, world, world)).toEqual({ x: 0, y: 0, ...world });
  });

  it('holds still for small moves and follows big ones', () => {
    const before = { x: 800, y: 850, ...size };
    expect(minimapWindow(before, { x: 1080, y: 1000 }, size, world)).toEqual(before);
    // The view's middle stays within the inner half.
    expect(minimapWindow(before, { x: 1500, y: 1000 }, size, world).x).toBe(1200);
    expect(minimapWindow(before, { x: 700, y: 1000 }, size, world).x).toBe(600);
    // Another step starts around the view again.
    expect(minimapWindow(before, { x: 1080, y: 1000 }, { w: 800, h: 600 }, world).x).toBe(680);
  });

  it('finds the tile that was clicked, never one off the map', () => {
    for (const tile of [
      { col: 120, row: 80 },
      { col: 121, row: 81 },
    ]) {
      const p = offsetToWorld(tile.col, tile.row);
      const w = { x: 100, y: 50, ...size };
      expect(minimapTile(w, (p.x - w.x) / w.w, (p.y - w.y) / w.h, 500, 500)).toEqual(tile);
    }
    expect(minimapTile({ x: 0, y: 0, ...size }, 2, -1, 100, 100)).toEqual({ col: 99, row: 0 });
  });
});
