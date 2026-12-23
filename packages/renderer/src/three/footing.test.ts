import { describe, expect, it } from 'vitest';
import {
  BATTER,
  COURSE_HEIGHT,
  courseCount,
  courseScale,
  footing,
  groundLean,
  MAX_BATTER,
  TREAD,
  terraceSteps,
} from './footing';
import { surfaceHeight } from './terrain';

describe('groundLean', () => {
  it('is how steeply the ground rises each way', () => {
    const { gx, gz } = groundLean((x, z) => 3 + 0.5 * x - 0.25 * z, 4, 7, 0.8);
    expect(gx).toBeCloseTo(0.5);
    expect(gz).toBeCloseTo(-0.25);
  });
});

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

describe('terrace', () => {
  it('stacks enough courses to reach the sink below the lowest ground', () => {
    expect(courseCount(0.25, 0.06)).toBe(3); // 0.31 / 0.15 = 2.07
    expect(courseCount(0.24, 0.06)).toBe(2); // exactly 0.30
    expect(courseCount(2.9, 0.06)).toBe(20);
    // Course k's bottom is (k + 1) courses below the floor: the last one is at or under the sink.
    const n = courseCount(0.7, 0.06);
    expect(n * COURSE_HEIGHT).toBeGreaterThanOrEqual(0.76 - 1e-9);
    expect((n - 1) * COURSE_HEIGHT).toBeLessThan(0.76);
  });

  it('widens each lower course by the batter, up to the most it may spread', () => {
    expect(courseScale(0)).toBe(1);
    expect(courseScale(1)).toBeCloseTo(1 + BATTER);
    expect(courseScale(3)).toBeCloseTo(1 + 3 * BATTER);
    for (let k = 1; k < 30; k++) expect(courseScale(k)).toBeGreaterThanOrEqual(courseScale(k - 1));
    expect(courseScale(40)).toBeCloseTo(1 + MAX_BATTER);
  });

  it('steps down from a door facing downhill until the ground is reached', () => {
    // Floor at 0.6; the ground falls 0.5 per unit to +z (the front).
    const ground = (_: number, z: number) => 0.6 - Math.max(0, z + 0.8) * 0.5;
    const blocks = terraceSteps(ground, 0, 0, 0, 0.3, 0.8, 0.6, 0.06);
    const steps = [...new Set(blocks.map((b) => b.step))];
    expect(steps.length).toBeGreaterThan(1);
    for (const k of steps) {
      const column = blocks.filter((b) => b.step === k);
      // One tread further out per step, at the door's x.
      expect(column[0]!.lz).toBeCloseTo(0.8 * (1 + BATTER) + k * TREAD);
      expect(column.every((b) => b.lx === 0.3)).toBe(true);
      // Its top is one course lower per step, and the column reaches into the ground.
      const top = Math.max(...column.map((b) => b.y)) + COURSE_HEIGHT;
      expect(top).toBeCloseTo(0.6 - (k + 1) * COURSE_HEIGHT);
      const bottom = Math.min(...column.map((b) => b.y));
      expect(bottom).toBeLessThanOrEqual(ground(0, column[0]!.lz + TREAD / 2) + 1e-9);
    }
  });

  it('turns the stair with the building, and gives a door facing uphill none', () => {
    // Falls to the world's +x; a building turned a quarter has its front (+z) there.
    const ground = (x: number) => 0.6 - Math.max(0, x) * 0.6;
    const turned = terraceSteps(ground, 0, 0, Math.PI / 2, 0, 0.6, 0.6, 0.06);
    expect(turned.length).toBeGreaterThan(0);
    expect(terraceSteps(ground, 0, 0, -Math.PI / 2, 0, 0.6, 0.6, 0.06)).toEqual([]);
  });
});
