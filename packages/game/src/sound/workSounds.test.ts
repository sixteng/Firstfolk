import list from '@game/mod-base/sounds.json';
import assets from '@game/mod-base/assets.json';
import type { SeenWorker } from '@game/renderer';
import { describe, expect, it } from 'vitest';
import { createWorkSounds, struck, type WorkSoundRules } from './workSounds';

const rules: WorkSoundRules = {
  jobs: { woodcutter: 'chop', quarry: 'pick' },
  strikes: { work: [0.5] },
  zoom: { from: 1, full: 4 },
  voices: 2,
};
const cutter = (id: number, phase: number, x = 0, job = 'woodcutter'): SeenWorker => ({
  id,
  job,
  clip: 'work',
  phase,
  x,
  y: 0,
});

function setup() {
  const played: { sound: string; level: number; pan: number }[] = [];
  const frame = createWorkSounds(rules, (sound, how) => played.push({ sound, ...how }));
  return { played, frame };
}

describe('work sounds', () => {
  it('sounds once per round of the animation, as the tool strikes', () => {
    const { played, frame } = setup();
    for (let p = 0; p < 3; p += 0.05) frame([cutter(1, p)], 4);
    expect(played).toEqual(Array(3).fill({ sound: 'chop', level: 1, pan: 0 }));
  });

  it('is silent for a worker who just came into view, and after a gap in the frames', () => {
    const { played, frame } = setup();
    frame([cutter(1, 0.6)], 4);
    frame([], 4);
    frame([cutter(1, 1.6)], 4);
    frame([cutter(1, 9.6)], 4);
    expect(played).toEqual([]);
    expect(struck(1.4, 1.6, 0.5)).toBe(true);
    expect(struck(1.6, 1.4, 0.5)).toBe(false);
  });

  it('fades with the zoom and towards the edge, where it comes from that side', () => {
    const level = (zoom: number, x: number) => {
      const { played, frame } = setup();
      frame([cutter(1, 0.4, x)], zoom);
      frame([cutter(1, 0.6, x)], zoom);
      return played[0];
    };
    expect(level(1, 0)).toBeUndefined();
    expect(level(2, 0)!.level).toBeCloseTo(0.5);
    expect(level(4, -1)).toMatchObject({ pan: -0.7 });
    expect(level(4, -1)!.level).toBeCloseTo(0.3);
  });

  it('hears only the few nearest the middle, and no one whose job is silent', () => {
    const { played, frame } = setup();
    const crowd = (p: number) => [
      cutter(1, p, 0.9),
      cutter(2, p, 0.1),
      cutter(3, p, -0.2, 'quarry'),
      cutter(4, p, 0, 'bakery'),
    ];
    frame(crowd(0.4), 4);
    frame(crowd(0.6), 4);
    expect(played.map((p) => p.sound)).toEqual(['chop', 'pick']);
  });

  it('has a sound and a strike for each job of the base game that is listed', () => {
    const jobs = assets.jobs as Record<string, { work?: string }>;
    for (const [job, sound] of Object.entries(list.work.jobs)) {
      expect(Object.keys(list.sounds)).toContain(sound);
      expect(Object.keys(list.work.strikes)).toContain(jobs[job]!.work ?? 'work');
    }
  });
});
