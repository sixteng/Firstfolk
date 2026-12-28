/**
 * Which weather it is when: worked out from the map's seed and the date alone,
 * so the same map has the same weather on the same day for everyone, after
 * loading a save too. Looks only: the game knows nothing of it.
 */

/** A kind of weather that may come over the land: how likely per day, by season, and when it comes. */
interface Spell {
  weather: string;
  /** Chance per day in percent, by season (dry-summer and hard-winter are seasons too). Seasons left out never have it. */
  percent: Readonly<Record<string, number>>;
  /** The hours of the day it may start, and how many hours it lasts (at least, at most). */
  starts: readonly [number, number];
  hours: readonly [number, number];
  /** Clouds gather for a while before it and clear after it. */
  clouds?: boolean;
}

/**
 * The rest of the days, up to 100 percent, start none. A day goes by in a
 * minute at normal speed, so rain and snow last for a day or more: shorter
 * would flicker by.
 */
const SPELLS: readonly Spell[] = [
  {
    weather: 'rain',
    percent: { spring: 17, summer: 6, autumn: 17 },
    starts: [2, 22],
    hours: [16, 40],
    clouds: true,
  },
  // The heat of the day brings them, and it rains before and after the thunder (see weatherOf).
  {
    weather: 'storm',
    percent: { spring: 3, summer: 9, autumn: 5 },
    starts: [10, 16],
    hours: [18, 32],
    clouds: true,
  },
  {
    weather: 'snow',
    percent: { winter: 25, 'hard-winter': 55 },
    starts: [2, 22],
    hours: [18, 44],
    clouds: true,
  },
  // Lies in the valleys from before dawn until the sun has burnt it off.
  {
    weather: 'fog',
    percent: { spring: 12, summer: 3, autumn: 22, winter: 8, 'hard-winter': 6 },
    starts: [2, 4],
    hours: [6, 8],
  },
  {
    weather: 'cloudy',
    percent: { spring: 14, summer: 12, 'dry-summer': 5, autumn: 14, winter: 14, 'hard-winter': 14 },
    starts: [5, 14],
    hours: [12, 30],
  },
];

/** The longest spell, with its clouds, is over within this many days after the one it starts on. */
const DAYS_BACK = 2;
const CLOUD_HOURS = 3.5;
/** The share of a storm that thunders, in its middle. Before and after it only rains. */
const THUNDER = [0.15, 0.7] as const;

/** 0..1 from three whole numbers, the same on every computer. */
function roll(seed: number, day: number, what: number): number {
  let h = Math.imul(seed ^ Math.imul(day + 1, 0x9e3779b1), 0x85ebca6b) ^ Math.imul(what + 1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 2 ** 32;
}

/** The one spell that starts on a day, or null on a clear one. Hours count from that day's midnight. */
function spellOf(
  seed: number,
  day: number,
  season: string,
): { spell: Spell; from: number; to: number } | null {
  // A new game starts under a clear sky.
  if (day <= 0) return null;
  let left = roll(seed, day, 0) * 100;
  for (const spell of SPELLS) {
    left -= spell.percent[season] ?? 0;
    if (left >= 0) continue;
    const from = spell.starts[0] + (spell.starts[1] - spell.starts[0]) * roll(seed, day, 1);
    return {
      spell,
      from,
      to: from + spell.hours[0] + (spell.hours[1] - spell.hours[0]) * roll(seed, day, 2),
    };
  }
  return null;
}

/**
 * The weather (a name in WEATHERS) at an hour, 0..24, of a day counted from the
 * game's first. `seasonOf` gives a day's season name; a dry summer or hard
 * winter only once it is there.
 */
export function weatherOf(
  seed: number,
  day: number,
  hour: number,
  seasonOf: (day: number) => string,
): string {
  // Rain from the last day of spring doesn't reach into a dry summer.
  const dry = seasonOf(day) === 'dry-summer';
  let around = 'clear';
  // The latest to start wins; tomorrow's may already send its clouds.
  for (let d = day + 1; d >= day - DAYS_BACK; d--) {
    const s = spellOf(seed, d, seasonOf(d));
    if (!s || (dry && (s.spell.weather === 'rain' || s.spell.weather === 'storm'))) continue;
    const at = hour + (day - d) * 24;
    if (at >= s.from && at < s.to) {
      if (s.spell.weather !== 'storm') return s.spell.weather;
      const through = (at - s.from) / (s.to - s.from);
      return through >= THUNDER[0] && through < THUNDER[1] ? 'storm' : 'rain';
    }
    if (s.spell.clouds && at >= s.from - CLOUD_HOURS && at < s.to + CLOUD_HOURS) around = 'cloudy';
  }
  return around;
}
