import type { OutcomeSnapshot } from '@game/outcome';
import { describe, expect, it } from 'vitest';
import {
  defeatReasonText,
  leftText,
  outcomeAlerts,
  ranOutLines,
  supplyAlertText,
  supplyChip,
} from './outcomeText';

const supply = (id: string, name: string, daysLeft: number | null, alert = true) => ({
  id,
  name,
  stock: 10,
  daysLeft,
  alert,
  ranOutDay: null,
});

const base: OutcomeSnapshot = {
  defeatEnabled: true,
  population: 20,
  minPopulation: 5,
  hqEmptyDays: 0,
  hqEmptyLimit: 8,
  supplies: [],
  left: { total: 0, cold: 0, hungry: 0 },
  defeat: null,
};

describe('outcome texts', () => {
  it('words supply warnings', () => {
    expect(supplyAlertText(supply('food', 'Food', 3))).toBe('Food: 3 days left');
    expect(supplyAlertText(supply('tools', 'Tools', 1))).toBe('Tools: 1 day left');
    expect(supplyAlertText(supply('firewood', 'Firewood', 2))).toBe('Firewood: 2 winter days');
    expect(supplyAlertText(supply('food', 'Food', 0))).toBe('Food: none left');
  });

  it('words the top bar supply chips', () => {
    expect(supplyChip(supply('food', 'Food', 7, false))).toMatchObject({
      text: 'Food 10 · 7 days',
      severity: 'ok',
    });
    expect(supplyChip(supply('food', 'Food', 5))).toMatchObject({ severity: 'warn' });
    expect(supplyChip(supply('food', 'Food', 2))).toMatchObject({ severity: 'danger' });
    expect(supplyChip(supply('firewood', 'Fuel', 1, false)).text).toBe('Fuel 10 · 1 day');
    expect(supplyChip(supply('food', 'Food', null, false)).text).toBe('Food 10');
    const tools = supplyChip(supply('tools', 'Tools', null, false), 5);
    expect(tools).toMatchObject({ text: 'Tools 10 · 5 stopped', severity: 'danger' });
    expect(tools.title).toContain('5 buildings stopped for want of tools.');
  });

  it('lists alerts most urgent first, and an empty HQ', () => {
    const alerts = outcomeAlerts({
      ...base,
      hqEmptyDays: 2,
      supplies: [
        supply('food', 'Food', 5),
        supply('tools', 'Tools', 2),
        supply('firewood', 'Firewood', 9, false),
      ],
    });
    expect(alerts.map((a) => a.text)).toEqual(['Tools: 2 days left', 'Food: 5 days left', 'HQ empty 2 days']);
    expect(alerts[2]!.title).toContain('6 more days');
    expect(alerts.map((a) => a.severity)).toEqual(['danger', 'warn', 'danger']);
    expect(alerts.map((a) => a.id)).toEqual(['supply:tools', 'supply:food', 'hq-empty']);
  });

  it('words leaving and defeat', () => {
    expect(leftText(3, 3, 0)).toBe('3 settlers left the settlement: cold homes');
    expect(leftText(1, 0, 1)).toBe('1 settler left the settlement: no food at work');
    expect(defeatReasonText('population')).toContain('Too few settlers');
    const o = {
      ...base,
      defeat: { day: 40, reason: 'population' as const, ranOut: [{ id: 'food', name: 'Food', day: 30 }] },
    };
    expect(ranOutLines(o, (d) => `day ${d}`)).toEqual(['Food ran out on day 30']);
  });
});
