import type { DemandSnapshot, RivalsSnapshot } from '@game/rivals';
import { describe, expect, it } from 'vitest';
import { demandAlerts, demandText, neighbourNewsText } from './neighbours';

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
