/**
 * How light the day is at an hour, the plain-data half of lighting.ts: the
 * sun's height, how much of the day's light is left, the golden hour before
 * sunset (and after sunrise), the blue hour after it (and before), and how far
 * the sun's light has handed over to the moon's. No three.js here, so it can
 * be tested on its own.
 *
 * Every value eases over a wide window around sunrise (06:00) and sunset
 * (18:00): the light starts to fall about 16:30, the golden hour peaks at
 * sunset, the blue hour about 18:30, and night is full a little after 19:30.
 * The sun rises at 6 and sets at 18 in every season.
 */
export interface Daylight {
  /** Sun height, -1..1: sin of its angle over the horizon. */
  elevation: number;
  /** 1 full day .. 0 full night. */
  day: number;
  /** 0 full day .. 1 full night (1 - day). */
  night: number;
  /** 0..1: the warm low sun near the horizon, strongest at sunset and sunrise. */
  gold: number;
  /** 0..1: the deep blue just after sunset and before sunrise. */
  blue: number;
  /** 0..1: how much the key light is the sun's (1) rather than the moon's (0), its direction and colour. */
  sun: number;
  /** 0..1: the night factor windows, fires, light pools and lanterns follow. */
  glow: number;
}

/** Elevations where the day's light starts to fall and where night is full. */
export const DAY_FULL = 0.35;
export const NIGHT_FULL = -0.45;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function daylight(hour: number): Daylight {
  const angle = ((hour - 6) / 12) * Math.PI;
  const elevation = Math.sin(angle);
  const day = smooth(NIGHT_FULL, DAY_FULL, elevation);
  const night = 1 - day;
  // Golden around sunset, gone by the time the sun is well up or well down.
  const gold = (1 - smooth(0.05, 0.45, elevation)) * smooth(-0.32, -0.02, elevation);
  // Blue hour: after the gold, before full night.
  const blue = (1 - smooth(-0.25, 0.05, elevation)) * smooth(-0.5, -0.12, elevation);
  return {
    elevation,
    day,
    night,
    gold,
    blue,
    sun: smooth(-0.3, 0.2, elevation),
    glow: smooth(0.15, 0.9, night),
  };
}
