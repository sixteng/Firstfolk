import { CHUNK_SHIFT, CHUNK_SIZE, type WorldChunkData, type WorldOverview } from '@game/world';

/** Pixels along each side of a chunk's sharper square in the minimap's picture. */
export const CHUNK_PIXELS = 32;
const STEP = CHUNK_SIZE / CHUNK_PIXELS;

/** How a tile looks from far above, as 0xRRGGBB. */
export interface MapColours {
  /** Terrain with height: snow, and peaks lighter than valleys. Water in its own colour. */
  ground(terrain: number, height: number): number;
  isWater(terrain: number): boolean;
  /** Rivers, and the shallows of the sea. */
  river: number;
  /** Land under trees. */
  trees: number;
}

const put = (out: Uint8ClampedArray, p: number, hex: number) => {
  out[p] = (hex >> 16) & 255;
  out[p + 1] = (hex >> 8) & 255;
  out[p + 2] = hex & 255;
  out[p + 3] = 255;
};

/** The whole map as RGBA, one pixel per overview cell, north row first. */
export function overviewPixels(data: WorldOverview, colours: MapColours): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(data.w * data.h * 4);
  for (let c = 0; c < data.w * data.h; c++)
    put(out, c * 4, data.river[c] ? colours.river : colours.ground(data.terrain[c]!, data.height[c]!));
  return out;
}

/**
 * One loaded chunk as RGBA, `CHUNK_PIXELS` a side, north row first: sharper
 * than the overview's few cells, with the trees that stand now. A pixel is
 * water when a quarter of its tiles are, so narrow rivers don't break up.
 */
export function chunkPixels(chunk: WorldChunkData, colours: MapColours): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(CHUNK_PIXELS * CHUNK_PIXELS * 4);
  const tiles = STEP * STEP;
  for (let py = 0; py < CHUNK_PIXELS; py++) {
    for (let px = 0; px < CHUNK_PIXELS; px++) {
      let water = 0;
      let waterHex = colours.river;
      let trees = 0;
      let r = 0;
      let g = 0;
      let b = 0;
      for (let k = 0; k < tiles; k++) {
        const i = ((py * STEP + Math.floor(k / STEP)) << CHUNK_SHIFT) + px * STEP + (k % STEP);
        const terrain = chunk.terrain?.[i] ?? 0;
        const hex = colours.ground(terrain, chunk.height?.[i] ?? 0);
        if (colours.isWater(terrain)) {
          water++;
          waterHex = hex;
          continue;
        }
        if ((chunk.trees?.[i] ?? 0) > 0) trees++;
        r += (hex >> 16) & 255;
        g += (hex >> 8) & 255;
        b += hex & 255;
      }
      const p = (py * CHUNK_PIXELS + px) * 4;
      if (water * 4 >= tiles) {
        put(out, p, waterHex);
        continue;
      }
      const land = tiles - water;
      const wood = trees / land;
      const mix = (sum: number, shift: number) =>
        (sum / land) * (1 - wood) + ((colours.trees >> shift) & 255) * wood;
      out[p] = mix(r, 16);
      out[p + 1] = mix(g, 8);
      out[p + 2] = mix(b, 0);
      out[p + 3] = 255;
    }
  }
  return out;
}
