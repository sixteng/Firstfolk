import { describe, expect, it, vi } from 'vitest';
import { closesText, closesWayQuery, cutOffAlerts, cutOffTiles } from './wayText';

describe('closed ways in words', () => {
  it('asks about the building as it would stand, with a depot’s area', () => {
    expect(closesWayQuery(5, 6, 2, null)).toBe('closes-way 5 6 2');
    expect(closesWayQuery(5, 6, 2, 8)).toBe('closes-way 5 6 2 8');
  });

  it('says what a building would close, and nothing when it closes nothing', () => {
    expect(closesText(undefined)).toBeNull();
    expect(closesText({ closes: [], self: false })).toBeNull();
    expect(closesText({ closes: [[1, 2]], self: false })).toBe('Closes the way to 1 building');
    const two: [number, number][] = [
      [1, 2],
      [3, 4],
    ];
    expect(closesText({ closes: two, self: true })).toBe('Closes the way to 2 buildings, and to itself');
    expect(closesText({ closes: [], self: true })).toBe('Porters can’t walk to it here');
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
