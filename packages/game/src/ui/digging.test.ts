import { describe, expect, it } from 'vitest';
import { diggingAlerts, digText, type Digger } from './digging';

const quarry = (over: Partial<Digger>): Digger => ({
  id: 1,
  name: 'Quarry',
  digsLeft: 60,
  workersWanted: 2,
  ...over,
});

describe('digging left', () => {
  it('reads as words', () => {
    expect(digText(0)).toBe('Used up');
    expect(digText(5)).toBe('5 left');
  });

  it('warns when a building is dug out, not before, and not of closed ones', () => {
    const shown: number[] = [];
    const all = [
      quarry({ id: 1, digsLeft: 1 }),
      quarry({ id: 2, digsLeft: 0 }),
      quarry({ id: 3, digsLeft: 0, workersWanted: 0 }),
    ];
    const alerts = diggingAlerts(all, (id) => shown.push(id));
    expect(alerts).toMatchObject([{ id: 'digging:2', text: 'Quarry dug out' }]);
    expect(alerts[0]).not.toHaveProperty('detail');
    alerts[0]!.action!();
    expect(shown).toEqual([2]);
  });
});
