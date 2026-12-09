import { describe, expect, it } from 'vitest';
import { footing } from './footing';
import { surfaceHeight } from './terrain';

describe('footing', () => {
  it('stands at the ground on flat land, with no foundation below', () => {
    expect(footing(() => 2, 5, 7, 0.3, 1, 0.8)).toEqual({ base: 2, low: 2 });
  });

  it('stands at the uphill edge of a slope and reaches down to the downhill one', () => {
    // Rising 0.5 per unit to the east.
    const f = footing((x) => x * 0.5, 0, 0, 0, 1, 0.5);
    expect(f.base).toBeCloseTo(0.5);
    expect(f.low).toBeCloseTo(-0.5);
  });

  it('turns the footprint with the building', () => {
    // Long along its own x; turned a quarter, that runs along the world's z.
    const f = footing((_, z) => z, 0, 0, Math.PI / 2, 2, 0.5);
    expect(f.base).toBeCloseTo(2);
    expect(f.low).toBeCloseTo(-2);
  });

  it('never leaves the floor below the smooth terrain under the footprint', () => {
    // One high neighbour (north-east) beside a flat tile: the case that sank buildings.
    const hn = [0, 6 * 0.42, 0, 0, 0, 0];
    const ground = (x: number, z: number) => surfaceHeight(x, z, 0, hn);
    const hx = 0.8;
    const hz = 0.6;
    const { base, low } = footing(ground, 0, 0, 0, hx, hz);
    expect(base).toBeGreaterThan(0);
    expect(low).toBeCloseTo(0);
    for (let i = 0; i <= 10; i++)
      for (let k = 0; k <= 10; k++) {
        const x = -hx + (i / 10) * 2 * hx;
        const z = -hz + (k / 10) * 2 * hz;
        // The surface is a fan of planes, so its highest point over the box is at a sample or a fan edge:
        // the floor may be below the surface only by a sliver between samples.
        expect(ground(x, z)).toBeLessThanOrEqual(base + 0.05);
      }
  });
});
