import type { Surroundings } from '@game/renderer';
import { zoomShare, type PlayAt } from './workSounds';

export interface WeatherEffect {
  by: 'rain' | 'snowfall' | 'wind';
  calm: number;
  full: number;
}

/** A clap after each lightning, by how far off it struck. */
export interface ThunderRules {
  /** The sound of a strike nearer than `farFrom` (0..1), and of one farther off. */
  near: string;
  far: string;
  farFrom: number;
  /** The clap of the farthest strike comes this much later, and is this loud. */
  delaySeconds: number;
  farLevel: number;
}

/** One sound of nature. Data: `nature` in mods/base/sounds.json. */
export interface NatureSound {
  sound: string;
  /** Loudness up close and from high above, 0..1. */
  near: number;
  far: number;
  /** Grows with how much of this is in view. Default: heard everywhere. */
  of?: 'water' | 'trees';
  /** Heard between these hours, fading over the hour before and after. May run past midnight. Default: always. */
  hours?: readonly number[];
  /** Loudness by season, for seasons where it isn't 1. */
  seasons?: Readonly<Record<string, number>>;
  /** How the weather changes it: from `calm` times as loud with none of it to `full` times with all of it. */
  weather?: readonly WeatherEffect[];
  /** A call now and then, this many seconds apart (at least, at most), instead of a sound that goes on. */
  everySeconds?: readonly number[];
}

export interface NatureRules {
  /** `near` counts at the zoom `near` or closer, `far` at `far` or further out. */
  zoom: { near: number; far: number };
  /** A view with this share of water or trees sounds as full of it as can be. */
  fullShare: number;
  /** Loudness while the game is paused. */
  paused: number;
  thunder: ThunderRules;
  sounds: readonly NatureSound[];
}

/** 1 between two hours of the day, 0 an hour outside them, in between on the way. */
export function hourShare(hour: number, hours: readonly number[] | undefined): number {
  if (!hours) return 1;
  const [from = 0, to = 24] = hours;
  const length = (to - from + 24) % 24;
  const since = (hour - from + 24) % 24;
  if (since <= length) return 1;
  return Math.max(0, 1 - Math.min(since - length, 24 - since));
}

/** How loud a sound of nature is in this place, at this time and zoom. */
export function natureLevel(s: NatureSound, rules: NatureRules, place: Surroundings, zoom: number): number {
  const close = zoomShare(zoom, rules.zoom.far, rules.zoom.near);
  const share = s.of ? Math.min(1, place[s.of] / rules.fullShare) : 1;
  return (
    (s.far + (s.near - s.far) * close) *
    Math.sqrt(share) *
    hourShare(place.hour, s.hours) *
    (s.seasons?.[place.season] ?? 1) *
    (s.weather ?? []).reduce((all, w) => all * (w.calm + (w.full - w.calm) * place[w.by]), 1)
  );
}

/** Calls quieter than this are not worth playing. */
const FAINT = 0.03;

export interface NatureSounds {
  /** Follow the view. `now` in seconds. Call it a few times a second. */
  update(place: Surroundings, zoom: number, paused: boolean, now: number): void;
  /** Fall silent, until the next update. */
  hush(): void;
}

export function createNatureSounds(
  rules: NatureRules,
  audio: { play: PlayAt; setLoop(sound: string, level: number): void },
  random: () => number = Math.random,
): NatureSounds {
  /** When each call sounds next. */
  const next = new Map<NatureSound, number>();
  /** Lightning seen so far, or null before the first look: what struck before then is not heard. */
  let strikes: number | null = null;
  let claps: { at: number; distance: number }[] = [];

  function thunder({ lightning }: Surroundings, near: number, now: number): void {
    const { count, distance } = lightning;
    if (strikes !== null && count > strikes)
      claps.push({ at: now + distance * rules.thunder.delaySeconds, distance });
    strikes = count;
    const { farFrom, farLevel } = rules.thunder;
    for (const c of claps) {
      const level = near * (1 - (1 - farLevel) * c.distance);
      if (now >= c.at && level > FAINT)
        audio.play(c.distance < farFrom ? rules.thunder.near : rules.thunder.far, {
          level,
          pan: random() - 0.5,
        });
    }
    claps = claps.filter((c) => now < c.at);
  }

  return {
    update(place, zoom, paused, now) {
      // From high above no storm is drawn, so none is heard.
      const close = zoomShare(zoom, rules.zoom.far, rules.zoom.near);
      thunder(place, Math.sqrt(close) * (paused ? rules.paused : 1), now);
      for (const s of rules.sounds) {
        const level = natureLevel(s, rules, place, zoom) * (paused ? rules.paused : 1);
        if (!s.everySeconds) {
          audio.setLoop(s.sound, level);
          continue;
        }
        const [least = 0, most = least] = s.everySeconds;
        const due = next.get(s);
        if (due !== undefined && now < due) continue;
        next.set(s, now + least + (most - least) * random());
        if (due !== undefined && level > FAINT)
          audio.play(s.sound, { level: level * (0.5 + 0.5 * random()), pan: 1.6 * random() - 0.8 });
      }
    },
    hush() {
      strikes = null;
      claps = [];
      for (const s of rules.sounds) if (!s.everySeconds) audio.setLoop(s.sound, 0);
    },
  };
}
