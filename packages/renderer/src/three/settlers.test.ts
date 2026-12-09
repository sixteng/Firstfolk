import { describe, expect, it } from 'vitest';
import { drawnLoop, walkPhase } from './settlers';

describe('drawnLoop', () => {
  it('grows the stride with the scale settlers are drawn at', () => {
    // The walk's designed stride is 0.26 per loop; drawn 1.4 times larger it covers 0.364.
    expect(drawnLoop(null, 'walk', 1.4).units).toBeCloseTo(0.364);
    expect(drawnLoop({ seconds: 1, units: 0.3 }, 'walk', 2).units).toBeCloseTo(0.6);
  });

  it('falls back on the default stride when the bake gives none', () => {
    // A bake without unitsPerLoop: VatSettler.loop reports 0.
    const loop = drawnLoop({ seconds: 1, units: 0 }, 'walk-carry', 1.4);
    expect(loop.units).toBeCloseTo(0.22 * 1.4);
    expect(loop.seconds).toBe(1);
  });

  it('keeps clips that stand still on a clock', () => {
    expect(drawnLoop({ seconds: 1.5, units: 0 }, 'work', 1.4)).toEqual({ seconds: 1.5, units: 0 });
    expect(drawnLoop(null, 'unknown', 1.4).units).toBe(0);
  });
});

describe('walkPhase', () => {
  it('advances one loop per stride walked, whatever the speed', () => {
    const { units } = drawnLoop(null, 'walk', 1.4);
    expect(walkPhase(units, units)).toBeCloseTo(1);
    expect(walkPhase(units * 2.5, units)).toBeCloseTo(2.5);
    // A settler twice as fast covers the same ground in half the time, at the same phase.
    const slow = walkPhase(0.5 * 4, units);
    const fast = walkPhase(1 * 2, units);
    expect(fast).toBeCloseTo(slow);
  });
});
