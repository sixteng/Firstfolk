import type { WayCheck } from '@game/logistics';
import { describe, expect, it, vi } from 'vitest';
import {
  clearlyLonger,
  closesText,
  closesWayQuery,
  cutOffAlerts,
  cutOffTiles,
  detourText,
  isDetour,
  longerText,
  ownWayText,
} from './wayText';

const check = (part: Partial<WayCheck>): WayCheck => ({
  closes: [],
  self: false,
  way: null,
  longer: [],
  ...part,
});
const nameAt = (col: number) => (col === 0 ? 'Headquarters' : `Depot ${col}`);

describe('closed ways in words', () => {
  it('asks about the building as it would stand, with a depot’s area', () => {
    expect(closesWayQuery(5, 6, 2, null)).toBe('closes-way 5 6 2');
    expect(closesWayQuery(5, 6, 2, 8)).toBe('closes-way 5 6 2 8');
  });

  it('says what a building would close, and nothing when it closes nothing', () => {
    expect(closesText(undefined)).toBeNull();
    expect(closesText(check({}))).toBeNull();
    expect(closesText(check({ closes: [[1, 2]] }))).toBe('Closes the way to 1 building');
    const two: [number, number][] = [
      [1, 2],
      [3, 4],
    ];
    expect(closesText(check({ closes: two, self: true }))).toBe(
      'Closes the way to 2 buildings, and to itself',
    );
    expect(closesText(check({ self: true }))).toBe('Porters can’t walk to it here');
  });

  it('alerts while buildings are cut off, and shows them', () => {
    expect(cutOffAlerts(cutOffTiles(), () => {})).toEqual([]);
    const show = vi.fn();
    const [alert] = cutOffAlerts(cutOffTiles([1, 2, 3, 4]), show);
    expect(alert).toMatchObject({ id: 'cut-off', text: 'No way to 2 buildings', severity: 'danger' });
    // Each building is news of its own.
    expect(alert!.keys).toEqual(['cut-off:1,2', 'cut-off:3,4']);
    alert!.action!();
    expect(show).toHaveBeenCalledOnce();
  });
});

describe('long ways in words', () => {
  const from: [number, number] = [0, 0];

  it('says how far porters walk to the building about to be placed', () => {
    expect(ownWayText(undefined, nameAt)).toBeNull();
    expect(ownWayText(check({}), nameAt)).toBeNull();
    expect(ownWayText(check({ way: { from, steps: 9, straight: 5 } }), nameAt)).toBe(
      'Porters walk 9 steps from Headquarters, 5 straight',
    );
  });

  it('names the way it makes longest, and not the ordinary bends', () => {
    const longer = [
      { col: 1, row: 0, from, before: 17, after: 46 },
      { col: 2, row: 0, from, before: 10, after: 20 },
      { col: 3, row: 0, from, before: 10, after: 19 },
    ];
    expect(clearlyLonger(check({ longer }))).toHaveLength(2);
    expect(longerText(check({ longer }), nameAt)).toBe(
      'Way from Headquarters to Depot 1: 17 to 46 steps, and 1 more way',
    );
    expect(longerText(check({ longer: longer.slice(0, 1) }), nameAt)).toBe(
      'Way from Headquarters to Depot 1: 17 to 46 steps',
    );
    expect(longerText(check({ longer: longer.slice(2) }), nameAt)).toBeNull();
  });

  it('calls only a long detour one: many steps more, and twice as many', () => {
    expect(isDetour({ steps: 46, straight: 13 })).toBe(true);
    expect(isDetour({ steps: 18, straight: 2 })).toBe(true);
    expect(isDetour({ steps: 17, straight: 3 })).toBe(false);
    expect(isDetour({ steps: 45, straight: 25 })).toBe(false);
    expect(detourText({ from, steps: 46, straight: 13 }, nameAt)).toBe(
      'Long way from Headquarters: 46 steps, 13 straight',
    );
    expect(detourText({ from, steps: 9, straight: 5 }, nameAt)).toBeNull();
    expect(detourText(null, nameAt)).toBeNull();
  });
});
