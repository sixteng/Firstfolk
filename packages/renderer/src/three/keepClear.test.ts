import { describe, expect, it } from 'vitest';
import { keepClear, type Passer } from './keepClear';

const passer = (id: number, raider: boolean, x: number, z: number, yaw = 0): Passer => ({
  id,
  raider,
  x,
  z,
  yaw,
  side: 0,
});

describe('keepClear', () => {
  it('sets the two sides apart across the road, though they share a tile', () => {
    for (const yaw of [0, 1, -2.5]) {
      const out = keepClear([passer(1, false, 3, 4, yaw), passer(2, true, 3, 4, yaw)]);
      const [s, r] = [out.get(1)!, out.get(2)!];
      const [dx, dz] = [s.x - r.x, s.z - r.z];
      expect(Math.hypot(dx, dz)).toBeCloseTo(1.2);
      // Straight across: nothing along the way they walk.
      expect(dx * Math.sin(yaw) + dz * Math.cos(yaw)).toBeCloseTo(0);
    }
  });

  it('keeps soldiers on the same side when they walk the other way', () => {
    const along = keepClear([passer(1, false, 0, 0, 0), passer(2, true, 0, 0, 0)]).get(1)!;
    const against = keepClear([passer(1, false, 0, 0, Math.PI), passer(2, true, 0, 0, 0)]).get(1)!;
    expect(against).toEqual(along);
  });

  it('keeps soldiers on the side they are on, and doesn’t swap sides for a small bend', () => {
    // Facing +z, left is +x.
    const [soldier, raider] = [passer(1, false, -1.7, 0), passer(2, true, 0, 0)];
    const out = keepClear([soldier, raider]);
    expect(out.get(1)).toMatchObject({ side: -1, x: -0.8 });
    expect(out.get(2)!.x).toBeCloseTo(0.4);
    expect(keepClear([{ ...soldier, x: 0.3, side: -1 }, raider]).get(1)!.side).toBe(-1);
    expect(keepClear([{ ...soldier, x: 1, side: -1 }, raider]).get(1)!.side).toBe(1);
  });

  it('fades with distance and leaves the rest alone', () => {
    const near = keepClear([passer(1, false, 0, 0), passer(2, true, 0, 1)]).get(1)!;
    const far = keepClear([passer(1, false, 0, 0), passer(2, true, 0, 4)]).get(1)!;
    expect(far.close).toBeGreaterThan(0);
    expect(far.close).toBeLessThan(near.close);
    expect(keepClear([passer(1, false, 0, 0), passer(2, true, 0, 6)]).size).toBe(0);
    expect(keepClear([passer(1, false, 0, 0), passer(3, false, 0, 0)]).size).toBe(0);
  });
});
