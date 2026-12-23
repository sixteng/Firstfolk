import type { FirstSnapshot } from '@game/logistics';
import { describe, expect, it } from 'vitest';
import { firstAlerts, firstNote, isFirst, lentNotes, onlyLent } from './firstText';

const depot = (id: number, granted: number, wanted: number, more: object = {}) => ({
  id,
  granted,
  wanted,
  hq: false,
  ...more,
});
const depots = [
  depot(0, 8, 8, { hq: true }),
  depot(1, 1, 2),
  depot(2, 0, 2),
  depot(3, 1, 2, { type: 'porter-lodge', parent: 2 }),
  depot(4, 0, 0),
];
const first = (more: Partial<FirstSnapshot> = {}): FirstSnapshot => ({
  max: 3,
  sites: [{ col: 5, row: 6, depot: 2 }],
  lent: [{ to: 3, from: 1 }],
  left: [],
  ...more,
});
const at = { col: 5, row: 6 };
const name = () => 'Watchtower';

describe('the First switch in words', () => {
  it('knows what is marked', () => {
    expect(isFirst(first(), at)).toBe(true);
    expect(isFirst(first(), { col: 6, row: 6 })).toBe(false);
    expect(isFirst(undefined, at)).toBe(false);
  });

  it('says where the porter comes from, or why nobody brings the goods', () => {
    expect(firstNote(first(), at, depots)).toEqual({ text: 'Depot 1 lends Porter lodge 3 a porter for it' });
    expect(firstNote(first({ lent: [] }), at, depots)).toBeNull();
    expect(firstNote(first({ lent: [{ to: 2, from: -1 }] }), at, depots)?.text).toBe(
      'Depot 2 has no porters, and no other depot has two to lend it one',
    );
    expect(firstNote(first({ sites: [{ ...at, depot: 4 }] }), at, depots)?.text).toBe(
      'Depot 4 is set to 0 porters, so nobody brings its goods',
    );
    expect(firstNote(first({ sites: [{ ...at, depot: -1 }] }), at, depots)?.warn).toBe(true);
  });

  it('tells both depots about a lent porter', () => {
    expect(lentNotes(first(), depots[1]!, depots, name)).toEqual([
      { text: 'Porters 1 of 2: one sent to Porter lodge 3 for Watchtower, marked First' },
    ]);
    expect(lentNotes(first(), depots[3]!, depots, name)).toEqual([
      { text: 'Its porter is lent by Depot 1 for Watchtower, marked First' },
    ]);
    expect(lentNotes(first(), depots[0]!, depots, name)).toEqual([]);
    expect(onlyLent(first(), depots[1]!)).toBe(true);
    expect(onlyLent(first(), depots[2]!)).toBe(false);
  });

  it('warns about a depot First left empty', () => {
    const shown: number[] = [];
    const [alert] = firstAlerts(first({ left: [2] }), depots, (id) => shown.push(id));
    expect(alert!.text).toBe('Depot 2 has no porters');
    alert!.action!();
    expect(shown).toEqual([2]);
  });
});
