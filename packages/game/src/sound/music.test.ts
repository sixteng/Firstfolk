import list from '@game/mod-base/sounds.json';
import { beforeEach, describe, expect, it } from 'vitest';
import { createMusic, type Music, type MusicRules } from './music';

const rules: MusicRules = {
  firstSeconds: 5,
  gapSeconds: [20, 40],
  holdSeconds: 4,
  moods: [
    { tunes: ['raid'], alerts: ['fight'] },
    { tunes: ['night'], hours: [20, 3] },
    { tunes: ['winter'], seasons: ['winter'] },
    { tunes: ['day-0', 'day-1'] },
  ],
};
const day = { hour: 12, season: 'summer' };

describe('music', () => {
  let log: string[];
  let end: () => void;
  let music: Music;
  let now: number;
  /** Let seconds pass, a quarter at a time. */
  const pass = (seconds: number, place = day) => {
    for (const until = now + seconds; now < until; now += 0.25) music.update(place, now);
  };
  beforeEach(() => {
    log = [];
    now = 100;
    music = createMusic(
      rules,
      {
        playMusic: (tune, ended) => {
          log.push(tune);
          end = ended;
        },
        stopMusic: () => log.push('stop'),
      },
      () => 0.5,
    );
  });

  it('starts after a moment, leaves quiet between tunes and does not repeat one', () => {
    pass(4.5);
    expect(log).toEqual([]);
    pass(100);
    expect(log).toHaveLength(1);
    end();
    pass(29);
    expect(log).toHaveLength(1);
    pass(2);
    end();
    pass(31);
    expect(log).toHaveLength(3);
    expect(log[1]).not.toBe(log[0]);
    expect(log[2]).not.toBe(log[1]);
  });

  it('fits the hour and the season, and varies when only one tune fits best', () => {
    const night = { hour: 1, season: 'winter' };
    for (let i = 0; i < 3; i++) {
      pass(31, night);
      end();
    }
    expect(log).toEqual(['night', 'winter', 'night']);
  });

  it('plays a tune to its end when the morning comes', () => {
    pass(6, { hour: 23, season: 'summer' });
    pass(60);
    expect(log).toEqual(['night']);
  });

  it('cuts in when a danger shows, stays while it does and leaves quiet after', () => {
    pass(6);
    music.dangers(['fight']);
    pass(30);
    expect(log.slice(1)).toEqual(['raid']);
    // Gone for a moment, between two alerts about the same raid.
    music.dangers([]);
    pass(3);
    music.dangers(['fight']);
    pass(3);
    expect(log.slice(1)).toEqual(['raid']);
    music.dangers(['hungry']);
    pass(20);
    expect(log.slice(1)).toEqual(['raid', 'stop']);
    pass(20);
    expect(log).toHaveLength(4);
  });

  it('stops when hushed and comes back soon after', () => {
    pass(6);
    music.hush();
    expect(log.slice(1)).toEqual(['stop']);
    pass(6);
    expect(log).toHaveLength(3);
  });

  it('names only tunes of the list; those for dangers go on and on, the others end', () => {
    const sounds: Record<string, { files: string[]; music?: boolean; loop?: object }> = list.sounds;
    const moods: MusicRules['moods'] = list.music.moods;
    for (const m of moods)
      for (const t of m.tunes) {
        expect(sounds[t]!.music).toBe(true);
        expect(!!sounds[t]!.loop).toBe(!!m.alerts);
      }
  });
});
