import { CHUNK_SIZE, CHUNK_TILES, type WorldChunkData } from '@game/world';
import { describe, expect, it } from 'vitest';
import { CHUNK_PIXELS, chunkPixels, overviewPixels, type MapColours } from './mapImage';

const GRASS = 0;
const SEA = 1;
const colours: MapColours = {
  ground: (t) => (t === SEA ? 0x0000ff : 0x808000),
  isWater: (t) => t === SEA,
  river: 0x00ffff,
  trees: 0x004000,
};
const chunk = (terrain: Uint8Array<ArrayBuffer>, trees: Uint8Array<ArrayBuffer>): WorldChunkData => ({
  index: 0,
  height: null,
  terrain,
  trees,
  deposits: new Int32Array(),
  outcrops: new Int32Array(),
  hints: new Int32Array(),
  layers: {},
});
const at = (px: Uint8ClampedArray, x: number, y: number, w: number) => [
  ...px.slice((y * w + x) * 4, (y * w + x) * 4 + 4),
];

describe('the minimap picture', () => {
  it('draws the overview north first, with rivers over the land', () => {
    const px = overviewPixels(
      {
        cellTiles: 16,
        w: 2,
        h: 2,
        terrain: Uint8Array.of(GRASS, SEA, GRASS, GRASS),
        height: new Int16Array(4),
        river: Uint8Array.of(0, 0, 8, 0),
      },
      colours,
    );
    expect(at(px, 0, 0, 2)).toEqual([128, 128, 0, 255]);
    expect(at(px, 1, 0, 2)).toEqual([0, 0, 255, 255]);
    expect(at(px, 0, 1, 2)).toEqual([0, 255, 255, 255]);
  });

  it('keeps a one-tile river whole and shows trees that stand now', () => {
    const terrain = new Uint8Array(CHUNK_TILES);
    const trees = new Uint8Array(CHUNK_TILES);
    // A river one tile wide down column 9, and trees over the bottom half's east.
    for (let row = 0; row < CHUNK_SIZE; row++) terrain[row * CHUNK_SIZE + 9] = SEA;
    for (let row = CHUNK_SIZE / 2; row < CHUNK_SIZE; row++)
      for (let col = CHUNK_SIZE / 2; col < CHUNK_SIZE; col++) trees[row * CHUNK_SIZE + col] = 3;
    const px = chunkPixels(chunk(terrain, trees), colours);
    const column = Math.floor((9 * CHUNK_PIXELS) / CHUNK_SIZE);
    for (let y = 0; y < CHUNK_PIXELS; y++) expect(at(px, column, y, CHUNK_PIXELS)).toEqual([0, 0, 255, 255]);
    expect(at(px, CHUNK_PIXELS - 1, 0, CHUNK_PIXELS)).toEqual([128, 128, 0, 255]);
    expect(at(px, CHUNK_PIXELS - 1, CHUNK_PIXELS - 1, CHUNK_PIXELS)).toEqual([0, 64, 0, 255]);
  });
});
