import { defineModule, Simulation } from '@game/sim';
import { describe, expect, it } from 'vitest';
import { dateAt, timeModule } from './time';

const config = { ticksPerDay: 10, daysPerSeason: 2, seasons: ['warm', 'cold'] };

describe('dateAt', () => {
  it('rolls days into seasons and years', () => {
    expect(dateAt(0, config)).toMatchObject({ year: 0, season: 0, day: 0, tickOfDay: 0 });
    expect(dateAt(25, config)).toMatchObject({
      year: 0,
      season: 1,
      seasonName: 'cold',
      day: 0,
      tickOfDay: 5,
    });
    expect(dateAt(40, config)).toMatchObject({ year: 1, season: 0, day: 0 });
  });
});

describe('timeModule', () => {
  it('delivers wake-ups at their tick in booking order, and day events', () => {
    const log: string[] = [];
    const listener = defineModule({
      id: 'listener',
      needs: ['time'],
      defaults: {},
      init: () => ({}),
      tick(_state, ctx) {
        if (ctx.tick === 1) {
          const time = ctx.service('time');
          time.wakeAt(7, 'b', 2);
          time.wakeAt(5, 'a', 1);
          time.wakeAt(7, 'c', 3);
        }
      },
      on: {
        'time/wake': (_s, e, ctx) => log.push(`${ctx.tick}:${e.topic}${e.data}`),
        'time/dayStarted': (_s, e) => log.push(`day${e.day}`),
      },
      hash: () => {},
    });

    const sim = new Simulation({ seed: 1, modules: [timeModule, listener], config: [{ time: config }] });
    for (let i = 0; i < 21; i++) sim.step();
    expect(log).toEqual(['5:a1', '7:b2', '7:c3', 'day1', 'day2']);
  });
});
