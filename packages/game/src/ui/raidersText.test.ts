import type { RaidersSnapshot } from '@game/raiders';
import { describe, expect, it } from 'vitest';
import { bandSeen, raidersAlerts, raidNewsText, type RaidersTextHost } from './raidersText';

const shown: { col: number; row: number }[] = [];
const host: RaidersTextHost = {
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

  it('say what the band does, not how many they are, where they head or when', () => {
    const say = (over: Partial<typeof band>) => {
      const { text, detail } = raidersAlerts(snap({ camp, band: { ...band, ...over } }), host)[0] ?? {};
      return [text, detail];
    };
    // Nobody in the town sees them gather.
    expect(raidersAlerts(snap({ camp, band }), host)).toEqual([]);
    expect(say({ state: 'marching' })).toEqual(['Raiders have left their camp', undefined]);
    expect(say({ state: 'robbing' })).toEqual(['Raiders are robbing Depot 3', undefined]);
    expect(say({ state: 'marching', fighting: true })).toEqual(['Your soldiers are fighting', undefined]);
    raidersAlerts(snap({ camp, band: { ...band, state: 'robbing' } }), host)[0]!.action!();
    expect(shown.at(-1)).toMatchObject({ col: 50, row: 51 });
  });

  it('do not give away where the band is until it robs or fights', () => {
    const [left] = raidersAlerts(snap({ camp, band: { ...band, state: 'marching' } }), host);
    expect(left).not.toHaveProperty('action');
    expect(left).not.toHaveProperty('actionLabel');
    expect(bandSeen(band)).toBe(false);
    expect(bandSeen({ ...band, state: 'marching' })).toBe(false);
    expect(bandSeen({ ...band, state: 'marching', fighting: true })).toBe(true);
    for (const state of ['robbing', 'returning', 'fleeing'] as const)
      expect(bandSeen({ ...band, state })).toBe(true);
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
      'Out of reach of your depots: 56 bread.',
    );
    expect(raidNewsText({ ...news, kind: 'burned', lost: dropped.goods }, host)!.detail).toBe(
      'Burned with the camp: 56 bread.',
    );
    expect(raidNewsText({ ...news, kind: 'burned' }, host)).not.toHaveProperty('detail');
    const lost = { ...news, kind: 'won' as const, raiders: 0, soldiers: 2 };
    expect(raidNewsText(lost, host)).toMatchObject({
      tone: 'danger',
      detail: '2 of your soldiers fell. The raiders took their weapons.',
    });
    expect(raidNewsText({ ...lost, worn: [{ good: 'armour', amount: 1 }] }, host)!.detail).toContain(
      'The raiders took their weapons and armour.',
    );
  });
});
