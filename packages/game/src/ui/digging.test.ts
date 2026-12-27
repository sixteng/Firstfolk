import { describe, expect, it } from 'vitest';
import { digDaysLeft, diggingAlerts, digText, type Digger } from './digging';

const quarry = (over: Partial<Digger> = {}): Digger => ({
  id: 1,
  name: 'Quarry',
  col: 10,
  row: 10,
  resource: 'stone-deposit',
  reach: 4,
  digsLeft: 60,
  workersWanted: 2,
  workTicks: 400,
  ...over,
});
const DAY = 600;

describe('digging left', () => {
  it('counts days at full pace: two workers dig 3 a day', () => {
    expect(digDaysLeft(quarry(), [quarry()], DAY)).toBe(20);
    expect(digDaysLeft(quarry({ workersWanted: 1 }), [], DAY)).toBe(40);
    expect(digDaysLeft(quarry({ workersWanted: 0 }), [], DAY)).toBeNull();
  });

  it('is shared by buildings on the same deposit only', () => {
    const near = quarry({ id: 2, col: 13 });
    const far = quarry({ id: 3, col: 30 });
    const clay = quarry({ id: 4, col: 11, resource: 'clay-deposit' });
    expect(digDaysLeft(quarry(), [quarry(), near, far, clay], DAY)).toBe(10);
  });

  it('reads as words', () => {
    expect(digText(0)).toBe('Used up');
    expect(digText(5)).toBe('5 left');
  });

  it('warns once a season or less is left, not of paused or used-up buildings', () => {
    const shown: number[] = [];
    const all = [
      quarry({ id: 1, col: 0, digsLeft: 25 }),
      quarry({ id: 2, col: 20, digsLeft: 24 }),
      quarry({ id: 3, col: 40, digsLeft: 3 }),
      quarry({ id: 4, col: 60, digsLeft: 3, workersWanted: 0 }),
      quarry({ id: 5, col: 80, digsLeft: 0 }),
    ];
    const alerts = diggingAlerts(all, DAY, 8, (id) => shown.push(id));
    expect(alerts.map((a) => a.id)).toEqual(['digging:3', 'digging:2']);
    expect(alerts[0]).toMatchObject({ text: 'Quarry nearly dug out' });
    expect(alerts[0]).not.toHaveProperty('detail');
    alerts[0]!.action!();
    expect(shown).toEqual([3]);
  });
});
