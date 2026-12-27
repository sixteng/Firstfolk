import type { NetworkService } from '@game/production';
import { defineModule, Simulation, type DeepPartial } from '@game/sim';
import { timeModule } from '@game/time';
import { describe, expect, it } from 'vitest';
import { outcomeModule, type OutcomeConfig, type OutcomeSnapshot, type PeopleService } from './outcome';

interface Fake {
  people: number;
  hq: number;
  stock: Record<string, number>;
  burn: number;
  food: { stock: number; days: number; hungry: number } | null;
  working: number;
}

/** Stands in for logistics and population: stock and settlers the test sets by hand. */
const fake = defineModule<Fake, object>({
  id: 'fake',
  provides: ['network', 'people'],
  defaults: {},
  init: () => ({ people: 20, hq: 20, stock: {}, burn: 0, food: null, working: 10 }),
  provide: (s) => ({
    network: { stock: (_n: number, good: string) => s.stock[good] ?? 0 } as unknown as NetworkService,
    people: {
      total: () => s.people,
      networks: () => [0],
      hqPeople: () => s.hq,
      firewoodPerWinterDay: () => s.burn,
      heatingFuel: () => s.stock['firewood'] ?? 0,
      food: () => s.food,
      working: () => s.working,
    } satisfies PeopleService,
  }),
  hash: () => {},
});

const DAY = 10;

function makeSim(outcome: DeepPartial<OutcomeConfig> = {}) {
  const sim = new Simulation({
    seed: 1,
    modules: [timeModule, fake, outcomeModule],
    config: [
      {
        time: { ticksPerDay: DAY, daysPerSeason: 4, seasons: ['spring', 'summer', 'autumn', 'winter'] },
        outcome,
      },
    ],
  });
  const f = sim.stateOf<Fake>('fake');
  // Days start at tick 0 and are handled during the step after: line days up with whole steps.
  sim.step();
  const days = (n: number) => {
    for (let i = 0; i < n * DAY; i++) sim.step();
  };
  const report = () => sim.query('outcome', []) as OutcomeSnapshot;
  const supply = (id: string) => report().supplies.find((x) => x.id === id)!;
  return { sim, f, days, report, supply };
}

describe('outcome warnings', () => {
  it('days left follow the stock trend and warn below the line', () => {
    const t = makeSim({ warnDays: 8, trendDays: 4, settleDays: 0 });
    t.f.stock = { tools: 40 };
    t.days(1);
    expect(t.supply('tools').daysLeft).toBeNull();
    for (let d = 0; d < 4; d++) {
      t.f.stock = { tools: t.f.stock['tools']! - 2 };
      t.days(1);
    }
    // 32 left, 8 used over 4 days: 16 days.
    expect(t.supply('tools').daysLeft).toBe(16);
    expect(t.supply('tools').alert).toBe(false);
    for (let d = 0; d < 6; d++) {
      t.f.stock = { tools: t.f.stock['tools']! - 4 };
      t.days(1);
    }
    expect(t.supply('tools').daysLeft).toBe(2);
    expect(t.supply('tools').alert).toBe(true);
  });

  it('gives no days from the trend while the first workplaces take their tools, but says when none are left', () => {
    const t = makeSim({ warnDays: 8, trendDays: 4, settleDays: 8 });
    t.f.stock = { tools: 15 };
    t.days(1);
    t.f.stock = { tools: 8 };
    t.days(1);
    expect(t.supply('tools')).toMatchObject({ stock: 8, daysLeft: null, alert: false });
    t.f.stock = { tools: 0 };
    t.days(1);
    expect(t.supply('tools')).toMatchObject({ stock: 0, daysLeft: 0, alert: true });
    t.f.stock = { tools: 8 };
    t.days(5);
    t.f.stock = { tools: 4 };
    t.days(1);
    expect(t.supply('tools').daysLeft).toBe(4);
  });

  it('shows the stock of this moment, from the first moment on, and warns only from a dawn', () => {
    const t = makeSim({ warnDays: 8 });
    t.f.stock = { tools: 15 };
    expect(t.supply('tools')).toMatchObject({ stock: 15, alert: false });
    t.days(9);
    t.f.burn = 1;
    t.f.stock = { firewood: 10 };
    t.days(1);
    t.f.stock = { firewood: 6 };
    expect(t.supply('firewood')).toMatchObject({ stock: 6, daysLeft: 6, alert: false });
    t.days(1);
    expect(t.supply('firewood').alert).toBe(true);
    t.f.stock = { firewood: 20 };
    expect(t.supply('firewood').alert).toBe(false);
  });

  it('firewood counts winter days at today’s burn, and warns only in autumn and winter', () => {
    const t = makeSim({ warnDays: 8 });
    t.f.burn = 3;
    t.f.stock = { firewood: 12 };
    t.days(1);
    expect(t.supply('firewood').daysLeft).toBe(4);
    expect(t.supply('firewood').alert).toBe(false);
    t.days(8);
    expect(t.supply('firewood').alert).toBe(true);
  });

  it('food counts the days it feeds everyone, with a warning line of its own', () => {
    const supplies = [{ id: 'food', name: 'Food', goods: ['bread'], forecast: 'food' as const, warnDays: 3 }];
    const t = makeSim({ warnDays: 8, supplies });
    t.f.food = { stock: 30, days: 5, hungry: 0 };
    t.days(1);
    expect(t.supply('food')).toMatchObject({ stock: 30, daysLeft: 5, alert: false, feedsEveryone: true });
    t.f.food = { stock: 12, days: 2, hungry: 0 };
    t.days(1);
    expect(t.supply('food').alert).toBe(true);
    // Games where people don't eat from the depots: the stock's trend, as before.
    t.f.food = null;
    t.f.stock = { bread: 7 };
    t.days(1);
    expect(t.supply('food').stock).toBe(7);
    expect(t.supply('food').feedsEveryone).toBeUndefined();
  });

  it('remembers what ran out first', () => {
    const t = makeSim();
    t.f.stock = { bread: 5, tools: 5 };
    t.days(2);
    t.f.stock = { tools: 5 };
    t.days(2);
    t.f.stock = {};
    t.days(1);
    expect(t.supply('food').ranOutDay).toBe(3);
    expect(t.supply('tools').ranOutDay).toBe(5);
  });
});

describe('defeat', () => {
  it('comes when too few settlers are left, and names what ran out', () => {
    const t = makeSim({ minPopulation: 5 });
    t.f.stock = { bread: 5 };
    t.days(2);
    t.f.stock = {};
    t.f.people = 4;
    t.days(1);
    const defeat = t.report().defeat!;
    expect(defeat.reason).toBe('population');
    expect(defeat.ranOut.map((r) => r.id)).toEqual(['food']);
  });

  it('comes when the HQ stands empty a full season', () => {
    const t = makeSim({ hqEmptyDays: 4 });
    t.days(1);
    t.f.hq = 0;
    t.days(3);
    expect(t.report().defeat).toBeNull();
    expect(t.report().hqEmptyDays).toBe(3);
    t.days(1);
    expect(t.report().defeat?.reason).toBe('hq-empty');
  });

  it('comes when people have gone hungry with nobody at work for days on end', () => {
    const t = makeSim({ stalledDays: 3 });
    t.days(1);
    t.f.working = 0;
    // Nobody at work, but fed: a town that is only starting.
    t.f.food = { stock: 50, days: 9, hungry: 0 };
    t.days(5);
    expect(t.report()).toMatchObject({ stalledDays: 0, defeat: null });
    t.f.food = { stock: 0, days: 0, hungry: 12 };
    t.days(2);
    expect(t.report()).toMatchObject({ stalledDays: 2, stalledLimit: 3, defeat: null });
    // One pair of hands at work is hope.
    t.f.working = 1;
    t.days(1);
    expect(t.report().stalledDays).toBe(0);
    t.f.working = 0;
    t.days(3);
    expect(t.report().defeat?.reason).toBe('stalled');
  });

  it('never comes before the HQ is placed, nor in a sandbox game', () => {
    const t = makeSim();
    t.f.hq = -1;
    t.f.people = 0;
    t.days(3);
    expect(t.report().defeat).toBeNull();

    const sandbox = makeSim({ defeat: false });
    sandbox.days(1);
    sandbox.f.people = 0;
    sandbox.days(3);
    expect(sandbox.report().defeat).toBeNull();
    expect(sandbox.report().defeatEnabled).toBe(false);
  });

  it('the console can bring it on, once', () => {
    const t = makeSim();
    t.days(1);
    t.sim.enqueue({ tick: t.sim.tick, player: 0, type: 'outcome/defeat', data: {} });
    t.days(1);
    expect(t.report().defeat?.reason).toBe('console');
  });
});
