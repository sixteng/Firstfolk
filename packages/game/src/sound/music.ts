import type { Surroundings } from '@game/renderer';
import { hourShare } from './natureSounds';

/** When to play which tunes. A mood without a condition always fits. */
export interface MusicMood {
  tunes: readonly string[];
  /** Fits while one of these alerts is showing as a danger. Cuts off what plays, and lasts as long as they do. */
  alerts?: readonly string[];
  /** Fits when a tune starts between these hours; may run past midnight. */
  hours?: readonly number[];
  seasons?: readonly string[];
}

/** Data: `music` in mods/base/sounds.json. */
export interface MusicRules {
  /** Quiet before the first tune, and between tunes (at least, at most), in seconds. */
  firstSeconds: number;
  gapSeconds: readonly number[];
  /** An alert may be gone this long before its music stops. */
  holdSeconds: number;
  /** The first that fits is played, but not the same tune twice in a row if a later one fits too. */
  moods: readonly MusicMood[];
}

export interface Music {
  /** The ids of the alerts that show as a danger now. */
  dangers(ids: readonly string[]): void;
  /** Follow the view. `now` in seconds. Call it a few times a second. */
  update(place: Pick<Surroundings, 'hour' | 'season'>, now: number): void;
  /** Stop. The next update starts over with the first quiet. */
  hush(): void;
}

/**
 * Chooses the music: a tune now and then with quiet between, by season and
 * hour, and another while a danger is on. It knows of dangers only what the
 * alert list shows. A tune that has started plays to its end, whatever the hour.
 */
export function createMusic(
  rules: MusicRules,
  audio: { playMusic(tune: string, ended: () => void): void; stopMusic(): void },
  random: () => number = Math.random,
): Music {
  let showing: readonly string[] = [];
  /** The mood of a danger that plays now, and when its alert was last seen. */
  let danger: { mood: MusicMood; seenAt: number } | null = null;
  let playing = false;
  let last: string | null = null;
  /** When the next tune starts; null until the first update, or right after a tune ends. */
  let nextAt: number | null = null;
  let fresh = true;

  const isOn = (m: MusicMood) => m.alerts?.some((id) => showing.includes(id)) ?? false;

  function start(tune: string): void {
    playing = true;
    last = tune;
    nextAt = null;
    audio.playMusic(tune, () => {
      playing = false;
    });
  }

  function stop(): void {
    audio.stopMusic();
    playing = false;
    danger = null;
    nextAt = null;
  }

  function choose(place: Pick<Surroundings, 'hour' | 'season'>): string | null {
    const fitting = rules.moods.filter(
      (m) => !m.alerts && hourShare(place.hour, m.hours) === 1 && (m.seasons?.includes(place.season) ?? true),
    );
    for (const m of fitting) {
      const others = m.tunes.filter((t) => t !== last);
      if (others.length > 0) return others[Math.floor(random() * others.length)]!;
    }
    return fitting[0]?.tunes[0] ?? null;
  }

  return {
    dangers(ids) {
      showing = ids;
    },
    update(place, now) {
      const mood = rules.moods.find(isOn);
      if (mood) {
        if (danger?.mood !== mood) {
          danger = { mood, seenAt: now };
          start(mood.tunes[Math.floor(random() * mood.tunes.length)]!);
        }
        danger.seenAt = now;
        return;
      }
      if (danger) {
        if (now - danger.seenAt < rules.holdSeconds) return;
        stop();
      }
      if (playing) return;
      if (nextAt === null) {
        const [least = 0, most = least] = rules.gapSeconds;
        nextAt = now + (fresh ? rules.firstSeconds : least + (most - least) * random());
        fresh = false;
      }
      if (now < nextAt) return;
      const tune = choose(place);
      if (tune !== null) start(tune);
    },
    hush() {
      if (playing) stop();
      fresh = true;
      nextAt = null;
    },
  };
}
