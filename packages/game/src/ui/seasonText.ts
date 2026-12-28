import type { BadSeason } from '@game/seasons';

/** What a bad season is, in the message as it starts and in the date's tooltip while it lasts. */
export const BAD_SEASON_TEXT: Readonly<Record<BadSeason, string>> = {
  'dry-summer': 'A dry summer: the fields bear little.',
  'hard-winter': 'A hard winter: homes burn far more fuel.',
};

/** What to say when the bad season went from `before` to `now`: only as one starts, once. */
export const badSeasonNews = (before: BadSeason | null, now: BadSeason | null): string | null =>
  now !== null && now !== before ? BAD_SEASON_TEXT[now] : null;
