import type { MilitarySnapshot, SoldierSnapshot } from '@game/military';
import type { RaidersSnapshot } from '@game/raiders';
import { describe, expect, it } from 'vitest';
import { orderLine, soldiersAt, squadLines, targetAt, targetText } from './squad';

const man = (over: Partial<SoldierSnapshot>): SoldierSnapshot => ({
  id: 1,
  post: 0,
  col: 10,
  row: 10,
  duty: 'ordered',
  there: true,
  hits: 0,
  strength: 80,
  fieldTicks: 2400,
  fighting: false,
  haul: 0,
  ...over,
});
const army = (...men: SoldierSnapshot[]): MilitarySnapshot => ({
  enabled: true,
  posts: [],
  soldiers: men.length,
  men,
  wounds: 3,
  armourWounds: 1,
  strengthHome: 100,
  strengthAway: 80,
  strengthHungry: 50,
  sight: 12,
  walking: new Int32Array(),
  towerRadius: 15,
  towerHold: 2,
  towerMax: 4,
  barracksBeds: 6,
});
const raiders: RaidersSnapshot = {
  startYear: 4,
  warned: true,
  news: [],
  strength: 80,
  wounds: 3,
  fleePercent: 50,
  camp: { col: 60, row: 60, goods: [], raiders: 0, hits: [], fighting: false },
  band: {
    state: 'marching',
    raiders: 2,
    hits: [],
    fighting: false,
    site: 1,
    col: 10,
    row: 10,
    atCol: 30,
    atRow: 30,
    ticksLeft: 100,
    loot: [],
  },
};

describe('selected soldiers', () => {
  it('are picked where they stand, or right beside it, but not inside a building', () => {
    const a = army(man({}), man({ id: 2, col: 11 }), man({ id: 3, duty: undefined }));
    expect(soldiersAt(a, { col: 10, row: 10 }).map((x) => x.id)).toEqual([1]);
    expect(soldiersAt(a, { col: 12, row: 10 }).map((x) => x.id)).toEqual([2]);
    expect(soldiersAt(a, { col: 40, row: 10 })).toEqual([]);
  });

  it('get the order that fits what was clicked', () => {
    const line = (at: { col: number; row: number }, post?: { id: number; name: string }) =>
      orderLine(targetAt(at, raiders, post), [1, 4]);
    expect(line({ col: 30, row: 31 })).toBe('attack-raiders 1 4');
    expect(line({ col: 60, row: 60 })).toBe('move-soldiers 60 60 1 4');
    expect(line({ col: 5, row: 5 }, { id: 2, name: 'Watchtower' })).toBe('enter-post 2 1 4');
    expect(line({ col: 5, row: 5 })).toBe('move-soldiers 5 5 1 4');
  });

  it('attack a finished tower of the neighbours, or their home, but only walk to their other buildings', () => {
    const tower = { type: 'guard-tower', col: 5, row: 5, built: 100, working: true };
    const go = (b: object) => {
      const rivals = { news: [], town: { buildings: [{ ...tower, ...b }] } } as never;
      return orderLine(targetAt({ col: 5, row: 5 }, undefined, undefined, rivals), [1, 4]);
    };
    expect(go({})).toBe('attack-neighbours 5 5 1 4');
    expect(go({ built: 60 })).toBe('move-soldiers 5 5 1 4');
    expect(go({ type: 'hq' })).toBe('attack-neighbours 5 5 1 4');
    expect(go({ type: 'farm' })).toBe('move-soldiers 5 5 1 4');
  });

  it('are told what a click does, not how a fight would end', () => {
    const say = (at: { col: number; row: number }) => targetText(targetAt(at, raiders, undefined));
    expect(say({ col: 30, row: 30 })).toBe('Right-click: attack');
    // That nobody is home now is for the player to find out.
    expect(say({ col: 60, row: 60 })).toBe('Right-click: attack the camp and burn it');
    expect(say({ col: 5, row: 5 })).toBe('Right-click: go there and stand guard');
  });

  it('say who is hurt, hungry or loaded', () => {
    const men = [man({ hits: 2 }), man({ id: 2, strength: 50, fighting: true, haul: 6 })];
    const lines = squadLines(men, army(...men)).map((l) => l.text);
    expect(lines[0]).toBe('1 standing guard, 1 fighting');
    expect(lines[1]).toContain('1 of them one blow from death');
    expect(lines[2]).toBe('1 soldier hungry');
    expect(lines[3]).toContain('6 goods');
  });

  it('say who wears armour, and count the blow it takes', () => {
    const men = [man({ hits: 2, armoured: true }), man({ id: 2 })];
    const lines = squadLines(men, army(...men));
    expect(lines.find((l) => l.label === 'Wounds')!.text).toBe('1 soldier hurt');
    expect(lines.find((l) => l.label === 'Armour')!.text).toBe('1 of 2 wear it');
    const last = [man({ hits: 3, armoured: true })];
    expect(squadLines(last, army(...last))[1]!.text).toContain('one blow from death');
  });
});
