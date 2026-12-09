import { describe, expect, it } from 'vitest';
import {
  carriesLantern,
  freeHand,
  LANTERN,
  lanternHand,
  lanternLod,
  nearestWithin,
  settlerToWorld,
  underLoad,
} from './lanterns';
import { nearestFirst } from './life';

describe('lanterns', () => {
  it('are out by day and at the logistics map, full at night close in', () => {
    expect(lanternLod(2, 0)).toEqual({ mesh: 0, pools: 0 });
    expect(lanternLod(0.4, 1)).toEqual({ mesh: 0, pools: 0 });
    expect(lanternLod(2, 1)).toEqual({ mesh: 1, pools: 1 });
    // Pools still show a little further out than the lanterns themselves.
    const mid = lanternLod(0.7, 1);
    expect(mid.pools).toBeGreaterThan(mid.mesh);
    expect(mid.mesh).toBeGreaterThan(0);
  });

  it('fade in through dusk without a jump', () => {
    let last = 0;
    for (let n = 0; n <= 1.0001; n += 0.02) {
      const { mesh } = lanternLod(2, n);
      expect(mesh).toBeGreaterThanOrEqual(last);
      expect(mesh - last).toBeLessThan(0.15);
      last = mesh;
    }
    expect(lanternLod(2, LANTERN.night).mesh).toBe(0);
    expect(lanternLod(2, LANTERN.nightFull).mesh).toBe(1);
  });

  it('go with porters and anyone walking, not with settlers at work', () => {
    expect(carriesLantern('porter', 'idle')).toBe(true);
    expect(carriesLantern('porter', 'walk-carry')).toBe(true);
    expect(carriesLantern('worker', 'walk')).toBe(true);
    expect(carriesLantern('worker', 'work-hammer')).toBe(false);
    expect(carriesLantern('worker', 'idle')).toBe(false);
  });

  it('hang from the right hand, the left under a load, the left when a tool is in the right', () => {
    expect(lanternHand('walk', false, false)).toBe('tool');
    expect(lanternHand('idle', true, false)).toBe('tool');
    expect(lanternHand('walk-carry', true, false)).toBe('carry');
    expect(lanternHand('walk-carry', true, true)).toBe('carry');
    expect(lanternHand('walk', false, true)).toBe('left');
  });

  it('hang under the load half the art kit offset in world units', () => {
    const [x, y, z] = underLoad(1.4);
    // Drawn 1.4 times larger: (0.15, -0.05, -0.02) kit metres is half that in world units.
    expect(x * 1.4).toBeCloseTo(0.075);
    expect(y * 1.4).toBeCloseTo(-0.025);
    expect(z * 1.4).toBeCloseTo(-0.01);
  });

  it('hang from the left hand, the baked right hand mirrored', () => {
    expect(freeHand(-0.096, 0.17, 0.02)).toEqual([0.096, 0.17, 0.02]);
  });

  it('turn and grow with the settler', () => {
    const out = { x: 0, y: 0, z: 0 };
    settlerToWorld(0.1, 0.2, 0, 5, 1, 7, 0, 2, out);
    expect(out).toEqual({ x: 5.2, y: 1.4, z: 7 });
    // Facing +x (yaw a quarter turn), its left (+x) points to -z.
    settlerToWorld(0.1, 0, 0, 0, 0, 0, Math.PI / 2, 1, out);
    expect(out.x).toBeCloseTo(0);
    expect(out.z).toBeCloseTo(-0.1);
  });

  describe('nearestWithin', () => {
    const run = (xs: number[], zs: number[], cap: number) => {
      const out = new Int32Array(xs.length);
      const n = nearestWithin(xs.length, cap, xs, zs, 0, 0, out, new Float32Array(xs.length));
      return [...out.subarray(0, n)];
    };

    it('takes everything when it fits', () => {
      expect(run([5, 1, 3], [0, 0, 0], 3)).toEqual([0, 1, 2]);
    });

    it('takes the nearest when it does not, in index order', () => {
      expect(run([5, 1, 3, -2, 9], [0, 0, 0, 0, 0], 2)).toEqual([1, 3]);
    });

    it('agrees with the sorting version on a scatter', () => {
      let s = 12345;
      const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648) * 200 - 100;
      const xs = Array.from({ length: 5000 }, rnd);
      const zs = Array.from({ length: 5000 }, rnd);
      for (const cap of [1, 100, 1500, 4999])
        expect(run(xs, zs, cap)).toEqual(nearestFirst(5000, cap, xs, zs, 0, 0));
    });

    it('copes with everything at one spot', () => {
      expect(run([1, 1, 1, 1], [1, 1, 1, 1], 2)).toEqual([0, 1]);
    });
  });
});
