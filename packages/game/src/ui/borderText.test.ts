import type { TerritorySnapshot, GuardTowerSnapshot } from '@game/territory';
import { describe, expect, it } from 'vitest';
import { borderAlerts } from './borderText';

const tower = (over: Partial<GuardTowerSnapshot>): GuardTowerSnapshot => ({
  id: 0,
  site: 9,
  col: 5,
  row: 6,
  built: true,
  guards: 1,
  wanted: 1,
  holding: true,
  network: 0,
  ...over,
});
const land = (over: Partial<TerritorySnapshot>): TerritorySnapshot => ({
  enabled: true,
  claims: [],
  borders: [],
  towers: [],
  lost: [],
  hqRadius: 30,
  outpostRadius: 9,
  towerRadius: 9,
  towerMaxGuards: 2,
  ...over,
});

describe('border warnings', () => {
  it('says nothing while all is well, or without borders', () => {
    expect(borderAlerts(undefined, () => undefined)).toEqual([]);
    const quiet = land({ towers: [tower({}), tower({ id: 1, built: false, holding: false, guards: 0 })] });
    expect(borderAlerts(quiet, () => undefined)).toEqual([]);
  });

  it('warns of buildings on lost land and goes to the one with the least time', () => {
    const seen: number[] = [];
    const lost = [
      { col: 1, row: 1, daysLeft: 3 },
      { col: 2, row: 2, daysLeft: 1 },
    ];
    const [alert] = borderAlerts(land({ lost }), (at) => seen.push(at.col));
    expect(alert).toMatchObject({
      id: 'lost-land',
      text: '2 buildings outside your borders: falling to ruin',
      severity: 'danger',
    });
    expect(alert).not.toHaveProperty('detail');
    alert!.action!();
    expect(seen).toEqual([2]);
  });

  it('warns of a tower that waits for a guard, not of one told to have none', () => {
    const waiting = tower({ guards: 0, holding: false });
    expect(borderAlerts(land({ towers: [waiting] }), () => undefined).map((a) => a.id)).toEqual([
      'tower-unguarded',
    ]);
    expect(borderAlerts(land({ towers: [{ ...waiting, wanted: 0 }] }), () => undefined)).toEqual([]);
  });
});
