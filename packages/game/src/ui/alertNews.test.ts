import { describe, expect, it } from 'vitest';
import type { AlertItem } from './alertList';
import { AlertNews, QUIET_DAYS } from './alertNews';

const DAY = 600;
const alert = (id: string, severity: AlertItem['severity'] = 'warn', keys?: string[]): AlertItem => ({
  id,
  text: id,
  severity,
  ...(keys ? { keys } : {}),
});

describe('alert news', () => {
  const setup = () => {
    const news = new AlertNews();
    return (tick: number, items: AlertItem[], unsettled: string[] = []) =>
      news.update(items, unsettled, tick, DAY).map((a) => a.id);
  };

  it('tells an alert when it starts, and again only after it has stayed away', () => {
    const at = setup();
    expect(at(0, [alert('a')])).toEqual(['a']);
    expect(at(10, [alert('a')])).toEqual([]);
    expect(at(20, [])).toEqual([]);
    expect(at(10 + QUIET_DAYS * DAY - 1, [alert('a')])).toEqual([]);
    expect(at(9 + 2 * QUIET_DAYS * DAY, [alert('a')])).toEqual(['a']);
  });

  it('holds an alert open while it is not clearly over', () => {
    const at = setup();
    at(0, [alert('low:planks')]);
    for (let d = 1; d < 40; d++) expect(at(d * DAY, [], ['low:planks'])).toEqual([]);
    expect(at(40 * DAY, [alert('low:planks')])).toEqual([]);
    // What was never told stays untold.
    at(41 * DAY, [], ['low:stone']);
    expect(at(41 * DAY + 1, [alert('low:stone')])).toEqual(['low:stone']);
  });

  it('tells once more when a heads-up turns into danger, not when it eases', () => {
    const at = setup();
    at(0, [alert('food')]);
    expect(at(10, [alert('food', 'danger')])).toEqual(['food']);
    expect(at(20, [alert('food')])).toEqual([]);
    expect(at(30, [alert('food', 'danger')])).toEqual([]);
    for (let d = 1; d <= QUIET_DAYS; d++) at(30 + d * DAY, [alert('food')]);
    expect(at(40 + QUIET_DAYS * DAY, [alert('food', 'danger')])).toEqual(['food']);
  });

  it('hears of each thing behind one line', () => {
    const at = setup();
    expect(at(0, [alert('full', 'warn', ['full:1'])])).toEqual(['full']);
    expect(at(1, [alert('full', 'warn', ['full:1', 'full:2'])])).toEqual(['full']);
    expect(at(2, [alert('full', 'warn', ['full:2'])])).toEqual([]);
  });
});
