import { describe, expect, it, vi } from 'vitest';
import { cutOffAlerts, cutOffTiles, detourText, isDetour, unmannedAlerts, unmannedText } from './wayText';

const nameAt = (col: number) => (col === 0 ? 'Headquarters' : `Depot ${col}`);

describe('closed ways in words', () => {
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

describe('a depot without porters', () => {
  const l = {
    depots: [
      { id: 0, hq: true },
      { id: 14, hq: false },
    ],
    unmanned: [{ depot: 14, sites: [5, 6, 7, 8] }],
  };
  it('is told of by name, on the buildings there too', () => {
    const shown: number[] = [];
    const [alert] = unmannedAlerts(l, (id) => shown.push(id));
    expect(alert).toMatchObject({ text: 'Depot 14 has no porters', severity: 'warn' });
    alert!.action!();
    expect(shown).toEqual([14]);
    expect(unmannedText(l, { col: 7, row: 8 })).toBe('Depot 14 has no porters');
    expect(unmannedText(l, { col: 6, row: 7 })).toBeNull();
    expect(unmannedAlerts(undefined, () => {})).toEqual([]);
  });

  it('is told of once when First left it empty', () => {
    const first = { max: 3, sites: [], lent: [], left: [14] };
    expect(unmannedAlerts({ ...l, first }, () => {})).toEqual([]);
  });
});
