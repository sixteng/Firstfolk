import type { OutcomeSnapshot } from '@game/outcome';
import { describe, expect, it } from 'vitest';
import {
  defeatReasonText,
  foodAlerts,
  growthLines,
  leftText,
  outcomeAlerts,
  ranOutLines,
  reputationChip,
  supplyChip,
} from './outcomeText';

const supply = (id: string, name: string, stock: number, alert = true) => ({
  id,
  name,
  stock,
  daysLeft: 2,
  alert,
  ranOutDay: null,
});

const base: OutcomeSnapshot = {
  defeatEnabled: true,
  population: 20,
  minPopulation: 5,
  hqEmptyDays: 0,
  hqEmptyLimit: 8,
  stalledDays: 0,
  stalledLimit: 8,
  supplies: [],
  left: { total: 0, cold: 0, hungry: 0 },
  defeat: null,
};

describe('outcome texts', () => {
  it('shows the stock of a supply, red only at none', () => {
    expect(supplyChip(supply('food', 'Food', 7))).toEqual({
      text: 'Food 7',
      title: '7 in stock, all networks.',
      severity: 'ok',
    });
    expect(supplyChip(supply('food', 'Food', 1)).severity).toBe('ok');
    expect(supplyChip(supply('firewood', 'Fuel', 0, false))).toMatchObject({
      text: 'Fuel 0',
      severity: 'danger',
    });
  });

  it('warns of a supply only once it has run out, and of an empty HQ', () => {
    const alerts = outcomeAlerts({
      ...base,
      hqEmptyDays: 2,
      supplies: [
        supply('food', 'Food', 5),
        supply('tools', 'Tools', 0),
        // Not in autumn or winter.
        supply('firewood', 'Fuel', 0, false),
      ],
    });
    expect(alerts.map((a) => a.text)).toEqual(['No tools left', 'HQ empty 2 days']);
    expect(alerts[1]!.title).toContain('6 more days');
    expect(alerts.map((a) => a.severity)).toEqual(['danger', 'danger']);
    expect(alerts.map((a) => a.id)).toEqual(['supply:tools', 'hq-empty']);
  });

  it('words leaving and defeat', () => {
    expect(leftText(3, 3, 0)).toBe('3 settlers left the settlement: cold homes');
    expect(leftText(1, 0, 1)).toBe('1 settler left the settlement: no food');
    expect(defeatReasonText('population')).toContain('Too few settlers');
    const o = {
      ...base,
      defeat: { day: 40, reason: 'population' as const, ranOut: [{ id: 'food', name: 'Food', day: 30 }] },
    };
    expect(ranOutLines(o, (d) => `day ${d}`)).toEqual(['Food ran out on day 30']);
  });

  it('says who is hungry and that nobody comes', () => {
    const info = {
      stock: 10,
      eaters: 20,
      perTenDays: 25,
      days: 4,
      reserveDays: 5,
      hungryWorkers: 2,
      unfed: 4,
      longHungryWorkers: 2,
      longUnfed: 4,
    };
    const growth = {
      settlers: 20,
      hungry: 6,
      fedPercent: 70,
      weightPercent: 40,
      perDayPermille: 0,
      lowReserve: true as const,
    };
    const alerts = foodAlerts(info, growth);
    expect(alerts.map((a) => a.text)).toEqual(['6 settlers hungry', 'No newcomers: food']);
    expect(alerts[0]).toMatchObject({
      title: 'A day or more without food: 2 at work, and 4 who eat from the depots.',
      severity: 'danger',
    });
    // Hungry for less than a day, as at a workplace that has just opened: no warning yet.
    expect(foodAlerts({ ...info, longHungryWorkers: 0, longUnfed: 0 }, undefined)).toEqual([]);
    expect(growthLines(growth, { percent: 60, cold: 0, hungry: 3, healsInDays: 9 })).toEqual([
      '',
      'No newcomers: food',
      '6 settlers hungry',
      'Reputation: fair',
    ]);
  });

  it('says whether the reputation is good, fair or poor, without numbers', () => {
    const chip = (percent: number) => reputationChip({ percent, cold: 1, hungry: 3, healsInDays: 20 });
    expect(chip(100)).toEqual({ text: 'Reputation: good', title: '', severity: 'ok' });
    expect(chip(60)).toMatchObject({ text: 'Reputation: fair', severity: 'warn' });
    expect(chip(40)).toMatchObject({ text: 'Reputation: poor', severity: 'danger' });
  });

  it('warns while the town is hungry with nobody at work', () => {
    const [alert] = outcomeAlerts({ ...base, stalledDays: 3 });
    expect(alert).toMatchObject({ id: 'stalled', severity: 'danger' });
    expect(alert!.title).toContain('5 more days');
    expect(defeatReasonText('stalled')).toContain('nobody was left at work');
  });
});
