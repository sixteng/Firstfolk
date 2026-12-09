import type { ConfigLayer } from '@game/sim';

/**
 * Difficulty presets: config layers put over the mods, like the map settings.
 * Normal is the base game's numbers. Every number a preset sets is an
 * ordinary setting, so a later Advanced screen can change each one by hand.
 */
export type Difficulty = 'easy' | 'normal' | 'hard' | 'sandbox';

export interface DifficultyOption {
  id: Difficulty;
  label: string;
  help: string;
  layer: ConfigLayer;
}

export const DIFFICULTIES: readonly DifficultyOption[] = [
  {
    id: 'easy',
    label: 'Easy',
    help: 'Settlers put up with shortages for 5 days, then 2% of those affected leave each day.',
    layer: { population: { leaveGraceDays: 5, leavePercent: 2 } },
  },
  {
    id: 'normal',
    label: 'Normal',
    help: 'Settlers put up with shortages for 3 days, then 5% of those affected leave each day.',
    layer: {},
  },
  {
    id: 'hard',
    label: 'Hard',
    help: 'Settlers put up with shortages for 2 days, then 10% of those affected leave each day.',
    layer: { population: { leaveGraceDays: 2, leavePercent: 10 } },
  },
  {
    id: 'sandbox',
    label: 'Sandbox',
    help: 'Normal rules, but the settlement never falls: no defeat. The headquarters may go anywhere on the map.',
    layer: { outcome: { defeat: false }, world: { build: { startZoneRadius: 0 } } },
  },
];

export const isDifficulty = (v: unknown): v is Difficulty => DIFFICULTIES.some((d) => d.id === v);

/** The config layer for a difficulty; Normal when none is given (saves from before difficulty). */
export function difficultyConfig(difficulty: Difficulty | undefined): ConfigLayer {
  return DIFFICULTIES.find((d) => d.id === (difficulty ?? 'normal'))!.layer;
}
