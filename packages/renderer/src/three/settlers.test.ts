import { describe, expect, it } from 'vitest';
import { drawnLoop, walkPhase, workDress } from './settlers';

const FS = 'node:fs';
const { readFileSync } = (await import(/* @vite-ignore */ FS)) as {
  readFileSync(path: URL, enc: 'utf8'): string;
};
const mod = new URL('../../../../mods/base/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('assets.json', mod), 'utf8')) as {
  jobs: Record<string, { hat?: string; tool?: string; work?: string; carry?: string }>;
  goods: Record<string, unknown>;
};
const vat = JSON.parse(readFileSync(new URL('art/models/settler/vat.json', mod), 'utf8')) as {
  clips: { name: string }[];
};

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

describe('workDress', () => {
  it("plays the job's work clip with its hat, tool and carried good", () => {
    expect(workDress({ hat: 'hat-baker', work: 'work-carry-sack', carry: 'flour' })).toEqual({
      clip: 'work-carry-sack',
      hat: 'hat-baker',
      good: 'flour',
    });
    expect(workDress({ tool: 'tool-axe' })).toEqual({ clip: 'work', tool: 'tool-axe' });
  });

  it('only names clips the settler bake has and goods the game draws', () => {
    const clips = new Set(vat.clips.map((c) => c.name));
    for (const [job, spec] of Object.entries(manifest.jobs)) {
      const { clip, good } = workDress(spec);
      expect(clips.has(clip), `${job}: ${clip}`).toBe(true);
      if (good !== undefined) expect(manifest.goods[good], `${job}: ${good}`).toBeDefined();
    }
  });
});
