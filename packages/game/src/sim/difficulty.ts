import type { ConfigLayer } from '@game/sim';
import { NORMAL_RULES, type GameRules } from './mapSettings';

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
  /** Rules a new game starts with where they aren't the normal ones. The player may still change them. */
  rules?: Partial<GameRules>;
}

export const DIFFICULTIES: readonly DifficultyOption[] = [
  {
    id: 'easy',
    label: 'Easy',
    help: 'Plenty of food to start with. Settlers put up with shortages for 5 days, then 2% of the hungry and 6% of the cold leave each day. People forget it within half a year. Deposits hold half as much again.',
    layer: {
      population: { leaveGraceDays: 5, leavePercent: 2, coldLeavePercent: 6, reputation: { healDays: 16 } },
      logistics: {
        startFood: [
          { good: 'bread', amount: 100 },
          { good: 'fish', amount: 30 },
        ],
      },
      world: { generation: { depositPercent: 30 } },
    },
  },
  {
    id: 'normal',
    label: 'Normal',
    help: 'Food for the first three weeks. Settlers put up with shortages for 3 days, then 5% of the hungry and 15% of the cold leave each day. For a year, fewer newcomers come.',
    layer: {},
  },
  {
    id: 'hard',
    label: 'Hard',
    help: 'Little food to start with. Settlers put up with shortages for 2 days, then 10% of the hungry and 25% of the cold leave each day. For a year and a half, fewer newcomers come. Deposits hold a quarter less.',
    layer: {
      population: { leaveGraceDays: 2, leavePercent: 10, coldLeavePercent: 25, reputation: { healDays: 48 } },
      logistics: {
        startFood: [
          { good: 'bread', amount: 50 },
          { good: 'fish', amount: 15 },
        ],
      },
      world: { generation: { depositPercent: 15 } },
    },
  },
  {
    id: 'sandbox',
    label: 'Sandbox',
    help: 'Normal rules, but the settlement never falls: no defeat. The headquarters may go anywhere on the map. Bad years are off unless you switch them on.',
    layer: { outcome: { defeat: false }, world: { build: { startZoneRadius: 0 } } },
    rules: { badYears: false },
  },
];

export const isDifficulty = (v: unknown): v is Difficulty => DIFFICULTIES.some((d) => d.id === v);

/** The rules a new game of this difficulty starts with, unless the player picks others. */
export const startRules = (difficulty: Difficulty | undefined): GameRules => ({
  ...NORMAL_RULES,
  ...DIFFICULTIES.find((d) => d.id === (difficulty ?? 'normal'))!.rules,
});

/** The config layer for a difficulty; Normal when none is given (saves from before difficulty). */
export function difficultyConfig(difficulty: Difficulty | undefined): ConfigLayer {
  return DIFFICULTIES.find((d) => d.id === (difficulty ?? 'normal'))!.layer;
}
