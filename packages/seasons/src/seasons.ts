import { defineModule, maxArgs, Rng, type ModuleContext } from '@game/sim';
import type {} from '@game/time';

/** What a bad year brings. */
export type BadSeason = 'dry-summer' | 'hard-winter';

export interface SeasonsConfig {
  /** The first year (1 = the game's first) that may be bad, and always is. 0 = never a bad year. */
  firstYear: number;
  /** `chance`s are weights against each other. The first bad year leaves `usualChance` out. */
  drySummer: { season: string; chance: number; harvestPercent: number };
  hardWinter: { season: string; chance: number; fuelPercent: number };
  /** The weight of a year without either. */
  usualChance: number;
}

/**
 * What kind of season it is. Tells only of seasons that have begun: nobody can
 * learn from it, or from what is built on it, what is to come.
 */
export interface SeasonsService {
  /** What the fields bear, in percent of the usual, in the latest season of this name (the one now, or the last one). */
  harvestPercent(season: string): number;
  /** The fuel homes burn now, in percent of the usual. */
  fuelPercent(): number;
}

declare module '@game/sim' {
  interface Services {
    seasons: SeasonsService;
  }
}

export interface SeasonsSnapshot {
  /** The bad season the game is in now; null in a usual one. */
  now: BadSeason | null;
}

export interface SeasonsState {
  /** Decides all the years, drawn from the map's seed. 0 in a game without bad years. */
  salt: number;
}

type Ctx = ModuleContext<SeasonsConfig>;

/** What a year (1 = the first) brings. Never both, and always one of them in the first bad year. */
export function badSeasonOf(salt: number, year: number, config: SeasonsConfig): BadSeason | null {
  const { firstYear, drySummer, hardWinter, usualChance } = config;
  if (salt === 0 || firstYear === 0 || year < firstYear) return null;
  const bad = drySummer.chance + hardWinter.chance;
  const total = year === firstYear ? bad : bad + usualChance;
  if (total === 0) return null;
  // A generator of its own for each year, so asking in any order gives the same answer.
  const roll = new Rng((salt + Math.imul(year, 0x9e3779b1)) | 0).nextInt(total);
  if (roll < drySummer.chance) return 'dry-summer';
  return roll < bad ? 'hard-winter' : null;
}

function now(s: SeasonsState, ctx: Ctx): BadSeason | null {
  const { year, seasonName } = ctx.service('time').date();
  const bad = badSeasonOf(s.salt, year + 1, ctx.config);
  if (bad === null) return null;
  const { season } = bad === 'dry-summer' ? ctx.config.drySummer : ctx.config.hardWinter;
  return season === seasonName ? bad : null;
}

export const seasonsModule = defineModule<SeasonsState, SeasonsConfig>({
  id: 'seasons',
  needs: ['time'],
  provides: ['seasons'],
  defaults: {
    firstYear: 0,
    drySummer: { season: 'summer', chance: 1, harvestPercent: 25 },
    hardWinter: { season: 'winter', chance: 1, fuelPercent: 400 },
    usualChance: 1,
  },

  init(ctx) {
    const { firstYear, drySummer, hardWinter, usualChance } = ctx.config;
    for (const [key, v] of Object.entries({
      firstYear,
      'drySummer.chance': drySummer.chance,
      'drySummer.harvestPercent': drySummer.harvestPercent,
      'hardWinter.chance': hardWinter.chance,
      'hardWinter.fuelPercent': hardWinter.fuelPercent,
      usualChance,
    }))
      if (!Number.isInteger(v) || v < 0)
        throw new Error(`seasons.${key} must be a whole number of at least 0`);
    return { salt: firstYear > 0 ? ctx.rng.nextU32() || 1 : 0 };
  },

  provide: (s, ctx) => ({
    seasons: {
      harvestPercent(season) {
        const { drySummer } = ctx.config;
        if (season !== drySummer.season || s.salt === 0) return 100;
        const time = ctx.service('time');
        const date = time.date();
        // Work begun in the season may end after it, even in the next year.
        const begun = time.seasonIndex(season) <= date.season;
        const year = begun ? date.year + 1 : date.year;
        return badSeasonOf(s.salt, year, ctx.config) === 'dry-summer' ? drySummer.harvestPercent : 100;
      },
      fuelPercent: () => (now(s, ctx) === 'hard-winter' ? ctx.config.hardWinter.fuelPercent : 100),
    },
  }),

  // A game without bad years hashes as one from before there were any.
  untouched: (s) => s.salt === 0,

  hash(s, h) {
    h.u32(s.salt);
  },

  queries: {
    season: {
      help: 'The bad season the game is in now, if any (dry-summer or hard-winter)',
      stat: true,
      run: (s, args, ctx): SeasonsSnapshot => (maxArgs(args, 0), { now: now(s, ctx) }),
    },
  },

  snapshot: (s, ctx): SeasonsSnapshot => ({ now: now(s, ctx) }),
});
