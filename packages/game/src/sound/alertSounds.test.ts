import { describe, expect, it } from 'vitest';
import { createAlertSounds } from './alertSounds';

const RULES = {
  good: 'good',
  warn: 'warn',
  danger: 'danger',
  byId: { raid: 'horn' },
  quietSeconds: 30,
};
const warn = (id: string) => ({ id, severity: 'warn' as const });
const danger = (id: string) => ({ id, severity: 'danger' as const });

function setup() {
  const played: string[] = [];
  let time = 0;
  let queue: (() => void)[] = [];
  const sounds = createAlertSounds(
    RULES,
    (s) => played.push(s),
    () => time,
    (run) => queue.push(run),
  );
  return {
    sounds,
    played,
    /** The end of a snapshot, then some seconds. */
    pass(seconds: number) {
      for (const run of queue) run();
      queue = [];
      time += seconds * 1000;
    },
  };
}

describe('alert sounds', () => {
  it('sound once for a new alert, not for those a loaded game starts with', () => {
    const t = setup();
    t.sounds.alerts([danger('old')]);
    t.pass(10);
    for (let i = 0; i < 5; i++) {
      t.sounds.alerts([danger('old'), warn('new')]);
      t.pass(10);
    }
    expect(t.played).toEqual(['warn']);
  });

  it('play only the most serious of what comes up at once', () => {
    const t = setup();
    t.sounds.alerts([]);
    t.sounds.news('good');
    t.sounds.alerts([warn('a'), { id: 'raid', severity: 'danger' }, danger('b')]);
    t.pass(5);
    expect(t.played).toEqual(['horn']);
  });

  it('sound again when an alert gets more serious, but not when it eases', () => {
    const t = setup();
    t.sounds.alerts([]);
    for (const a of [warn('food'), danger('food'), warn('food')]) {
      t.sounds.alerts([a]);
      t.pass(5);
    }
    expect(t.played).toEqual(['warn', 'danger']);
  });

  it('stay silent for an alert that comes and goes, and sound when it was gone for long', () => {
    const t = setup();
    t.sounds.alerts([]);
    t.sounds.alerts([warn('cold')]);
    t.pass(10);
    t.sounds.alerts([]);
    t.pass(10);
    t.sounds.alerts([warn('cold')]);
    t.pass(10);
    expect(t.played).toEqual(['warn']);
    t.sounds.alerts([]);
    t.pass(40);
    t.sounds.alerts([warn('cold')]);
    t.pass(0);
    expect(t.played).toEqual(['warn', 'warn']);
  });

  it('leave room after a sound, unless something worse happens', () => {
    const t = setup();
    t.sounds.alerts([]);
    t.sounds.alerts([warn('a')]);
    t.pass(1);
    t.sounds.alerts([warn('a'), warn('b')]);
    t.pass(1);
    t.sounds.alerts([warn('a'), warn('b'), danger('c')]);
    t.pass(1);
    expect(t.played).toEqual(['warn', 'danger']);
  });
});
