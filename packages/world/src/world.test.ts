import { Hasher } from '@game/sim';
import { describe, expect, it } from 'vitest';
import { axialToOffset, hexDistance, neighbor, offsetToAxial } from './hex';
import { CHUNK_SIZE, LayerRegistry } from './layers';

describe('hex', () => {
  it('round-trips offset and axial coordinates', () => {
    for (let row = -3; row < 7; row++) {
      for (let col = -3; col < 7; col++) {
        const a = offsetToAxial(col, row);
        expect(axialToOffset(a.q, a.r)).toEqual({ col, row });
      }
    }
  });

  it('puts all six neighbours at distance 1', () => {
    for (const [col, row] of [
      [4, 4],
      [4, 5],
    ] as const) {
      const here = offsetToAxial(col, row);
      const seen = new Set<string>();
      for (let dir = 0; dir < 6; dir++) {
        const n = neighbor(col, row, dir);
        seen.add(`${n.col},${n.row}`);
        expect(hexDistance(here, offsetToAxial(n.col, n.row))).toBe(1);
      }
      expect(seen.size).toBe(6);
    }
  });
});

describe('LayerRegistry', () => {
  it('stores dense values per chunk and tracks changed chunks', () => {
    const layers = new LayerRegistry({ widthChunks: 2, heightChunks: 2 });
    const height = layers.registerDense({ id: 'height', owner: 'world', type: 'i16', defaultValue: 5 });
    expect(height.get(70, 70)).toBe(5);
    height.set(70, 3, -12);
    expect(layers.denseLayer('height').get(70, 3)).toBe(-12);
    expect(layers.takeDirtyChunks()).toEqual([1]);
    expect(layers.takeDirtyChunks()).toEqual([]);
    expect(layers.widthTiles).toBe(2 * CHUNK_SIZE);
  });

  it('hashes sparse layers independently of insertion order', () => {
    const hashOf = (order: [number, number][]) => {
      const layers = new LayerRegistry({ widthChunks: 1, heightChunks: 1 });
      const markers = layers.registerSparse({ id: 'markers', owner: 'test' });
      for (const [col, row] of order) markers.set(col, row, col + row);
      const h = new Hasher();
      layers.hash(h);
      return h.digest();
    };
    expect(
      hashOf([
        [1, 2],
        [3, 4],
      ]),
    ).toBe(
      hashOf([
        [3, 4],
        [1, 2],
      ]),
    );
  });

  it('refuses to register a layer id twice', () => {
    const layers = new LayerRegistry({ widthChunks: 1, heightChunks: 1 });
    layers.registerDense({ id: 'a', owner: 'x', type: 'u8' });
    expect(() => layers.registerSparse({ id: 'a', owner: 'y' })).toThrow(/already registered/);
  });
});
