/**
 * What each kind of weather looks like, the plain-data half of
 * weatherEffects.ts: how much rain and snow falls, how wet the ground is, how
 * thick the fog, how dark the sky. Looks only: the game knows nothing of it.
 * No three.js here, so it can be tested on its own.
 */
export interface WeatherLook {
  /** 0..1: how much rain falls. */
  rain: number;
  /** 0..1: how much snow falls. */
  snowfall: number;
  /** 0..1: snow lying on the ground from this weather, on top of the season's. */
  freshSnow: number;
  /** 0..1: how wet the ground is: darker earth, puddles on paths. */
  wet: number;
  /** 0..1: fog lying in low ground. */
  fog: number;
  /** 0..1: how strong the shadows of single clouds are. */
  clouds: number;
  /** 0..1: how grey the whole sky is: less sun, no golden light. */
  overcast: number;
  /** 0..1: how hard the wind blows (1 = storm). */
  wind: number;
  /** 0..1: how often lightning lights up the land. */
  lightning: number;
}

export const CLEAR: WeatherLook = {
  rain: 0,
  snowfall: 0,
  freshSnow: 0,
  wet: 0,
  fog: 0,
  clouds: 0.35,
  overcast: 0,
  wind: 0.3,
  lightning: 0,
};

/** Every kind of weather by name. */
export const WEATHERS: Readonly<Record<string, WeatherLook>> = {
  clear: CLEAR,
  cloudy: { ...CLEAR, clouds: 1, overcast: 0.15, wind: 0.45 },
  rain: { ...CLEAR, rain: 0.6, wet: 1, clouds: 0.3, overcast: 0.65, wind: 0.5 },
  storm: { ...CLEAR, rain: 1, wet: 1, clouds: 0.2, overcast: 0.9, wind: 1, lightning: 1 },
  snow: { ...CLEAR, snowfall: 1, freshSnow: 1, clouds: 0, overcast: 0.3, wind: 0.25 },
  fog: { ...CLEAR, fog: 1, clouds: 0, overcast: 0.35, wind: 0.1 },
};

/** Seconds for weather to come in, and for wet ground to dry and fresh snow to melt. */
const CHANGE_SECONDS = 4;
const DRY_SECONDS = 20;
const SLOW_TO_GO: ReadonlySet<keyof WeatherLook> = new Set(['wet', 'freshSnow']);

/** Move `now` towards `goal` over `seconds` of animation time. Changes `now`. */
export function easeWeather(now: WeatherLook, goal: WeatherLook, seconds: number): void {
  for (const key of Object.keys(now) as (keyof WeatherLook)[]) {
    const slow = SLOW_TO_GO.has(key) && goal[key] < now[key];
    const step = seconds / (slow ? DRY_SECONDS : CHANGE_SECONDS);
    const d = goal[key] - now[key];
    now[key] = Math.abs(d) <= step ? goal[key] : now[key] + Math.sign(d) * step;
  }
}

/** Seconds between chances of lightning, and how long one lights up the land. */
const STRIKE_EVERY = 6;
const STRIKE_SECONDS = 0.7;

const hash = (n: number) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};

/** A flash of lightning, as it looks at one moment. */
export interface Strike {
  /** Which one it is: the same number for as long as it lasts, a higher one for the next. */
  id: number;
  /** How far away, 0 (right here) to 1 (far off). */
  distance: number;
  /** How bright it is now, 0..1. */
  light: number;
}

/**
 * The lightning at a moment, if any. One strike at most every STRIKE_EVERY
 * seconds: it comes up softly and fades once, never a strobe, so it is safe
 * for people who are sensitive to flashing light.
 */
export function lightningAt(seconds: number, amount: number): Strike | null {
  if (amount <= 0) return null;
  const n = Math.floor(seconds / STRIKE_EVERY);
  if (hash(n) > 0.75 * amount) return null;
  // Not in the first second of its turn, so two can't follow on each other's heels.
  const since = seconds - n * STRIKE_EVERY - 1 - hash(n + 0.5) * (STRIKE_EVERY - 1 - STRIKE_SECONDS);
  if (since < 0 || since > STRIKE_SECONDS) return null;
  const distance = hash(n + 0.25);
  const rise = Math.min(1, since / 0.08);
  const fall = 1 - since / STRIKE_SECONDS;
  return { id: n, distance, light: rise * fall * fall * amount * (1 - 0.6 * distance) };
}
