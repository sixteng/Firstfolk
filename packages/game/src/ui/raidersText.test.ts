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
  hits: [],
  fighting: false,
  site: 1,
  col: 10,
  row: 11,
  atCol: 50,
  atRow: 51,
  ticksLeft: 2100,
  loot: [],
};
const camp = { col: 50, row: 51, goods: [], raiders: 2, hits: [], fighting: false };
const snap = (over: Partial<RaidersSnapshot>): RaidersSnapshot => ({
  startYear: 4,
  warned: true,
  news: [],
  strength: 80,
  wounds: 3,
  fleePercent: 50,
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
    expect(
      raidNewsText(
        { ...news, kind: 'beaten', raiders: 2, soldiers: 1, goods: [{ good: 'weapons', amount: 1 }] },
        host,
      ),
    ).toMatchObject({
      text: 'Your soldiers beat the raiders',
      detail: '2 raiders and 1 of your soldiers fell. Your soldiers carry home 1 weapons.',
    });
    const won = { ...news, kind: 'beaten' as const, goods: [{ good: 'tools', amount: 8 }] };
    const dropped = { goods: [{ good: 'bread', amount: 56 }], days: 8 };
    expect(raidNewsText({ ...won, dropped: { ...dropped, reached: true } }, host)!.detail).toBe(
      'Nobody fell. Your soldiers carry home 8 tools. On the ground for your porters: 56 bread.',
    );
    expect(raidNewsText({ ...won, dropped: { ...dropped, reached: false } }, host)!.detail).toContain(
      'Out of reach of your depots, gone in 8 days: 56 bread.',
    );
    expect(raidNewsText({ ...news, kind: 'burned', lost: dropped.goods }, host)!.detail).toBe(
      'No raiders for a year. Burned with the camp: 56 bread.',
    );
    expect(raidNewsText({ ...news, kind: 'won', raiders: 0, soldiers: 2 }, host)!.tone).toBe('danger');
    expect(campText({ ...camp, goods: [{ good: 'bread', amount: 8 }] })).toContain('8 stolen goods');
  });
});
