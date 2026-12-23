import type { RaidersSnapshot } from '@game/raiders';
import { describe, expect, it } from 'vitest';
import { campText, raidersAlerts, raidNewsText, type RaidersTextHost } from './raidersText';

const shown: { col: number; row: number }[] = [];
const host: RaidersTextHost = {
  ticksPerDay: 600,
  depot: () => 'Depot 3',
  goodName: (g) => g,
  buildingName: (b) => b,
  show: (at) => shown.push(at),
};
const band: NonNullable<RaidersSnapshot['band']> = {
  state: 'gathering',
  raiders: 3,
  site: 1,
  col: 10,
  row: 11,
  atCol: 50,
  atRow: 51,
  ticksLeft: 2100,
  loot: [],
};
const camp = { col: 50, row: 51, goods: [] };
const snap = (over: Partial<RaidersSnapshot>): RaidersSnapshot => ({
  startYear: 4,
  warned: true,
  news: [],
  ...over,
});

describe('raider warnings', () => {
  it('say they are coming, until they have made camp', () => {
    expect(raidersAlerts(undefined, host)).toEqual([]);
    expect(raidersAlerts(snap({ warned: false }), host)).toEqual([]);
    expect(raidersAlerts(snap({}), host)).toMatchObject([{ severity: 'warn', text: 'Raiders are coming' }]);
    expect(raidersAlerts(snap({ camp }), host)).toEqual([]);
  });

  it('name the depot a band is after, how many they are and how long it takes', () => {
    const [alert] = raidersAlerts(snap({ camp, band }), host);
    expect(alert).toMatchObject({
      text: '3 raiders gathering',
      detail: 'They are after Depot 3 and can be there in 4 days.',
      severity: 'danger',
    });
    alert!.action!();
    expect(shown.at(-1)).toMatchObject({ col: 10, row: 11 });
    const [out] = raidersAlerts(snap({ camp, band: { ...band, state: 'marching', ticksLeft: 300 } }), host);
    expect(out).toMatchObject({
      text: '3 raiders on the way to Depot 3',
      detail: 'They are there within a day.',
    });
  });

  it('tell what was taken and what was wrecked', () => {
    const news = { seq: 1, day: 100, col: 10, row: 11 };
    expect(
      raidNewsText({ ...news, kind: 'robbed', goods: [{ good: 'bread', amount: 8 }] }, host),
    ).toMatchObject({
      text: 'Raiders robbed Depot 3',
      detail: 'They took 8 bread.',
    });
    expect(raidNewsText({ ...news, kind: 'wrecked', building: 'mill' }, host)!.text).toContain('mill');
    expect(campText({ ...camp, goods: [{ good: 'bread', amount: 8 }] })).toContain('8 stolen goods');
  });
});
