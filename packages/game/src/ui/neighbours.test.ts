import type { DemandSnapshot, RivalsSnapshot } from '@game/rivals';
import { describe, expect, it } from 'vitest';
import { armyAlerts, demandAlerts, demandText, neighbourNewsText } from './neighbours';

const words = {
  goodName: (g: string) => g[0]!.toUpperCase() + g.slice(1),
  buildingName: (b: string) => b[0]!.toUpperCase() + b.slice(1),
};
const cloth: DemandSnapshot = {
  kind: 'goods',
  good: 'cloth',
  amount: 12,
  buildings: [],
  daysLeft: 8,
  have: 12,
};
const stop: DemandSnapshot = { ...cloth, kind: 'stop', good: 'stone', amount: 0, buildings: ['quarry'] };

function alert(demand: DemandSnapshot | undefined) {
  const sent: string[] = [];
  const rivals = { news: [], town: { demand } } as unknown as RivalsSnapshot;
  const [a] = demandAlerts(
    rivals,
    words,
    (line) => sent.push(line),
    () => {},
  );
  return { a, sent };
}

describe('demands in words', () => {
  it('say what they ask for and until when, and take the answer', () => {
    const { a, sent } = alert(cloth);
    expect(a).toMatchObject({
      text: 'A messenger from the neighbours',
      detail: 'They ask for 12 Cloth. 8 days left.',
    });
    for (const b of a!.buttons!) b.act();
    expect(sent).toEqual(['answer-neighbours pay', 'answer-neighbours refuse']);
    expect(alert(undefined).a).toBeUndefined();
  });

  it('can not be paid with less than the whole', () => {
    expect(alert({ ...cloth, have: 11 }).a!.buttons!.map((b) => !!b.off)).toEqual([true, false]);
  });

  it('name the workplaces that should stop, which can only be refused outright', () => {
    expect(demandText(stop, words)).toBe('They ask that no quarry of yours works their land.');
    expect(alert(stop).a!.buttons!.map((b) => b.label)).toEqual(['Refuse']);
  });

  it('tell what came of it', () => {
    const asked = { kind: 'goods' as const, good: 'cloth', amount: 12 };
    const say = (kind: 'met' | 'refused' | 'trading') =>
      neighbourNewsText({ seq: 1, day: 1, col: 0, row: 0, kind, asked } as never, words);
    expect(say('met')).toMatchObject({ text: 'You paid the neighbours', detail: '12 Cloth.' });
    expect(say('refused')).toMatchObject({
      text: 'The neighbours no longer trade with you',
      detail: 'You did not give them 12 Cloth.',
    });
    expect(say('trading').text).toBe('The neighbours trade with you again');
  });
});

describe('war in words', () => {
  const army = { id: 1, col: 5, row: 6, hits: [0, 1], fighting: false, inSight: true, home: false };
  const alerts = (town: object) =>
    armyAlerts({ news: [], town: { buildings: [], ...town } } as never, words, () => {}).map((a) => a.text);

  it('their soldiers are told of once somebody sees them, without how many or why', () => {
    expect(alerts({})).toEqual([]);
    expect(alerts({ armies: [{ ...army, inSight: false }] })).toEqual([]);
    expect(alerts({ armies: [{ ...army, home: true }] })).toEqual([]);
    expect(alerts({ armies: [army] })).toEqual(['Soldiers of the neighbours are in sight']);
    expect(alerts({ armies: [army, { ...army, at: { col: 5, row: 5, place: 'watchtower' } }] })).toEqual([
      'The neighbours’ soldiers are at your watchtower',
    ]);
  });

  it('a fight comes first, at a tower of theirs too', () => {
    const fight = ['Your soldiers fight the neighbours’ soldiers'];
    expect(alerts({ armies: [army, { ...army, fighting: true }] })).toEqual(fight);
    expect(alerts({ buildings: [{ col: 1, row: 1, fighting: { col: 1, row: 2 } }] })).toEqual(fight);
  });

  it('afterwards say what was lost or held, and who fell', () => {
    const say = (kind: string, war: object) =>
      neighbourNewsText({ seq: 1, day: 1, col: 0, row: 0, kind, war } as never, words);
    expect(say('lost', { place: 'watchtower', dead: 2, killed: 1 })).toMatchObject({
      text: 'The neighbours have taken your watchtower',
      detail: '2 of their soldiers and 1 of yours fell.',
      tone: 'danger',
    });
    const goods = [{ good: 'iron', amount: 9 }];
    expect(say('robbed', { place: 'depot', dead: 0, killed: 0, goods }).detail).toBe(
      'Nobody fell. They took 9 Iron.',
    );
    expect(say('held', { place: 'watchtower', dead: 3, killed: 0 }).tone).toBe('good');
    expect(say('won', { place: 'guard-tower', dead: 1, killed: 2 }).text).toBe(
      'Your soldiers have taken a tower of the neighbours',
    );
  });

  it('their home is told of as such, with what the soldiers carry off and not where its people went', () => {
    const say = (kind: string, war: object) =>
      neighbourNewsText({ seq: 1, day: 1, col: 0, row: 0, kind, war } as never, words);
    const goods = [{ good: 'iron', amount: 9 }];
    expect(say('won', { place: 'hq', dead: 7, killed: 2, goods })).toEqual({
      text: 'Your soldiers have taken the neighbours’ home',
      detail: '7 of theirs and 2 of yours fell. Your soldiers have 9 Iron.',
      tone: 'good',
    });
    expect(say('stood', { place: 'hq', dead: 1, killed: 4 }).text).toBe(
      'The neighbours still hold their home',
    );
    const at = { type: 'hq', col: 1, row: 1, fighting: { col: 1, row: 2 } };
    expect(alerts({ buildings: [at] })).toEqual(['Your soldiers fight at the neighbours’ home']);
  });
});
