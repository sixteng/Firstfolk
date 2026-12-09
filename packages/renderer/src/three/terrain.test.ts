import { CHUNK_SIZE, offsetSteps } from '@game/world';
import { describe, expect, it } from 'vitest';
import { buildTerrain, CORNERS, DIRS, surfaceHeight, type TerrainSource } from './terrain';

describe('surfaceHeight', () => {
  const hn = [1, 2, 3, 4, 5, 6];
  it('is the tile height at the centre', () => {
    expect(surfaceHeight(0, 0, 7, hn)).toBeCloseTo(7);
  });
  it('is the mean of the three tiles at each corner', () => {
    for (let k = 0; k < 6; k++) {
      const [x, z] = CORNERS[k]!;
      expect(surfaceHeight(x * 0.999, z * 0.999, 7, hn)).toBeCloseTo((7 + hn[k]! + hn[(k + 1) % 6]!) / 3, 1);
    }
  });
  it('is halfway between the corners at an edge midpoint', () => {
    const [x, z] = DIRS[0]!;
    const half = 0.8660254 * 0.999;
    const expected = ((7 + hn[5]! + hn[0]!) / 3 + (7 + hn[0]! + hn[1]!) / 3) / 2;
    expect(surfaceHeight(x * half, z * half, 7, hn)).toBeCloseTo(expected, 1);
  });
});

describe('buildTerrain', () => {
  // A ramp rising to the east, and a bump.
  const heightAt = (col: number, row: number) => col * 0.25 + (col === 10 && row === 10 ? 3 : 0);
  const source = (loaded: (col: number, row: number) => boolean): TerrainSource => ({
    cols: CHUNK_SIZE * 2,
    rows: CHUNK_SIZE * 2,
    height: (col, row) => (loaded(col, row) ? heightAt(col, row) : null),
    colour: (col, row, out) => {
      out.setRGB(col / 128, row / 128, 0.5);
      return loaded(col, row);
    },
  });

  it('puts each tile centre at its height and shares corners with the neighbours', () => {
    const { geometry, missing } = buildTerrain(
      { col: 0, row: 0 },
      source(() => true),
      () => 0,
    );
    expect(missing).toBe(false);
    const pos = geometry.getAttribute('position');
    const centre = (col: number, row: number) => (row * CHUNK_SIZE + col) * 7;
    expect(pos.getY(centre(10, 10))).toBeCloseTo(heightAt(10, 10));
    // Tile (10,10) and its east neighbour share corners 5 and 0 of (10,10) as corners 3 and 2 of theirs.
    const east = offsetSteps(10)[0]!;
    const a = centre(10, 10);
    const b = centre(10 + east[0], 10 + east[1]);
    expect(pos.getY(a + 1 + 5)).toBeCloseTo(pos.getY(b + 1 + 3));
    expect(pos.getY(a + 1 + 0)).toBeCloseTo(pos.getY(b + 1 + 2));
    expect(pos.getX(a + 1 + 0)).toBeCloseTo(pos.getX(b + 1 + 2));
    expect(pos.getZ(a + 1 + 0)).toBeCloseTo(pos.getZ(b + 1 + 2));
  });

  it('notes when a neighbouring chunk was missing', () => {
    const { missing } = buildTerrain(
      { col: 0, row: 0 },
      source((col) => col < CHUNK_SIZE),
      () => 0,
    );
    expect(missing).toBe(true);
  });

  it('faces every triangle up', () => {
    const { geometry } = buildTerrain(
      { col: 0, row: 0 },
      source(() => true),
      () => 0,
    );
    const pos = geometry.getAttribute('position');
    const index = geometry.getIndex()!;
    for (let t = 0; t < 600; t += 3) {
      const [i, j, k] = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
      const ux = pos.getX(j) - pos.getX(i);
      const uz = pos.getZ(j) - pos.getZ(i);
      const vx = pos.getX(k) - pos.getX(i);
      const vz = pos.getZ(k) - pos.getZ(i);
      // y of (u × v) is uz*vx - ux*vz.
      expect(uz * vx - ux * vz).toBeGreaterThan(0);
    }
  });
});
