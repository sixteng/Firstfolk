import { defineModule } from '@game/sim';

export interface TimeConfig {
  /** Ticks in one in-game day. 600 ticks = 1 minute at 10 ticks/s. */
  ticksPerDay: number;
  daysPerSeason: number;
  seasons: string[];
}

export interface GameDate {
  year: number;
  /** Index into config.seasons. */
  season: number;
  seasonName: string;
  /** Day within the season, from 0. */
  day: number;
  /** Ticks since the day started, 0..ticksPerDay-1. */
  tickOfDay: number;
}

export interface TimeService {
  /** The tick being simulated. */
  now(): number;
  date(): GameDate;
  /** Where a season comes in the year, from 0; -1 if there is none of that name. */
  seasonIndex(name: string): number;
  /** Ticks in one day. */
  readonly ticksPerDay: number;
  readonly daysPerYear: number;
  readonly daysPerSeason: number;
  /**
   * Book a wake-up: at `tick`, a 'time/wake' event carries `topic` and `data`.
   * Lets sleeping things (a growing tree, a wild chunk) avoid ticking every tick.
   */
  wakeAt(tick: number, topic: string, data: number): void;
}

declare module '@game/sim' {
  interface Services {
    time: TimeService;
  }
  interface SimEvents {
    'time/dayStarted': { day: number };
    'time/wake': { topic: string; data: number };
  }
}

export interface TimeSnapshot {
  tick: number;
  date: GameDate;
  /** Calendar lengths, so the renderer can place the sun and the season. */
  ticksPerDay: number;
  daysPerSeason: number;
  /** Season names in order (a year is daysPerSeason times as many days). */
  seasons: string[];
}

/** Wake-ups as parallel arrays, kept sorted by (tick, seq). */
export interface TimeState {
  tick: number;
  nextSeq: number;
  wakeTick: number[];
  wakeSeq: number[];
  wakeTopic: string[];
  wakeData: number[];
}

export function dateAt(tick: number, config: TimeConfig): GameDate {
  const dayIndex = Math.floor(tick / config.ticksPerDay);
  const daysPerYear = config.daysPerSeason * config.seasons.length;
  const dayOfYear = dayIndex % daysPerYear;
  const season = Math.floor(dayOfYear / config.daysPerSeason);
  return {
    year: Math.floor(dayIndex / daysPerYear),
    season,
    seasonName: config.seasons[season]!,
    day: dayOfYear % config.daysPerSeason,
    tickOfDay: tick % config.ticksPerDay,
  };
}

function insertWake(state: TimeState, tick: number, topic: string, data: number): void {
  const seq = state.nextSeq++;
  // Sorted by tick, then booking order: find the first entry with a later tick.
  let i = state.wakeTick.length;
  while (i > 0 && state.wakeTick[i - 1]! > tick) i--;
  state.wakeTick.splice(i, 0, tick);
  state.wakeSeq.splice(i, 0, seq);
  state.wakeTopic.splice(i, 0, topic);
  state.wakeData.splice(i, 0, data);
}

export const timeModule = defineModule<TimeState, TimeConfig>({
  id: 'time',
  provides: ['time'],
  defaults: {
    ticksPerDay: 600,
    daysPerSeason: 8,
    seasons: ['spring', 'summer', 'autumn', 'winter'],
  },

  init(ctx) {
    const { ticksPerDay, daysPerSeason, seasons } = ctx.config;
    if (!Number.isInteger(ticksPerDay) || ticksPerDay < 1)
      throw new Error('ticksPerDay must be a positive integer');
    if (!Number.isInteger(daysPerSeason) || daysPerSeason < 1)
      throw new Error('daysPerSeason must be a positive integer');
    if (seasons.length === 0) throw new Error('At least one season is needed');
    return { tick: 0, nextSeq: 0, wakeTick: [], wakeSeq: [], wakeTopic: [], wakeData: [] };
  },

  provide: (state, ctx) => ({
    time: {
      now: () => state.tick,
      date: () => dateAt(state.tick, ctx.config),
      seasonIndex: (name) => ctx.config.seasons.indexOf(name),
      ticksPerDay: ctx.config.ticksPerDay,
      daysPerYear: ctx.config.daysPerSeason * ctx.config.seasons.length,
      daysPerSeason: ctx.config.daysPerSeason,
      wakeAt(tick, topic, data) {
        if (!Number.isInteger(tick) || tick <= state.tick) {
          throw new Error(`wakeAt(${tick}) must be a later tick than ${state.tick}`);
        }
        insertWake(state, tick, topic, data);
      },
    },
  }),

  tick(state, ctx) {
    state.tick = ctx.tick;
    if (ctx.tick > 0 && ctx.tick % ctx.config.ticksPerDay === 0) {
      ctx.emit('time/dayStarted', { day: ctx.tick / ctx.config.ticksPerDay });
    }
    let due = 0;
    while (due < state.wakeTick.length && state.wakeTick[due]! <= ctx.tick) {
      ctx.emit('time/wake', { topic: state.wakeTopic[due]!, data: state.wakeData[due]! });
      due++;
    }
    if (due > 0) {
      state.wakeTick.splice(0, due);
      state.wakeSeq.splice(0, due);
      state.wakeTopic.splice(0, due);
      state.wakeData.splice(0, due);
    }
  },

  hash(state, h) {
    h.u32(state.tick).u32(state.nextSeq).u32(state.wakeTick.length);
    for (let i = 0; i < state.wakeTick.length; i++) {
      h.u32(state.wakeTick[i]!).u32(state.wakeSeq[i]!).string(state.wakeTopic[i]!).f64(state.wakeData[i]!);
    }
  },

  queries: {
    date: {
      help: 'Current tick and game date',
      stat: true,
      run: (state, _args, ctx) => ({ tick: state.tick, ...dateAt(state.tick, ctx.config) }),
    },
  },

  snapshot: (state, ctx): TimeSnapshot => ({
    tick: state.tick,
    date: dateAt(state.tick, ctx.config),
    ticksPerDay: ctx.config.ticksPerDay,
    daysPerSeason: ctx.config.daysPerSeason,
    seasons: [...ctx.config.seasons],
  }),
});
