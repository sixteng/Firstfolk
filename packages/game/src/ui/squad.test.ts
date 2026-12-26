import type { MilitarySnapshot, SoldierSnapshot } from '@game/military';
import type { RaidersSnapshot } from '@game/raiders';
import { describe, expect, it } from 'vitest';
import { insideOrder, orderLine, soldiersAt, squadLines, targetAt, targetText } from './squad';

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

  it('show the odds first: better on own land, worse when hungry', () => {
    const chance = (men: SoldierSnapshot[], claims: { col: number; row: number; radius: number }[] = []) => {
      const text = targetText({ kind: 'raiders' }, men, army(...men), raiders, claims, 600);
      expect(text).toContain('food for 4 days');
      return Number(/(\d+)% to win/.exec(text)![1]);
    };
    const two = [man({}), man({ id: 2 })];
    const away = chance(two);
    const home = chance(two, [{ col: 30, row: 30, radius: 5 }]);
    const hungry = chance(two.map((x) => ({ ...x, strength: 50 })));
    // The design's numbers: 79% at home, 40% hungry.
    expect(home).toBeGreaterThan(72);
    expect(home).toBeLessThan(86);
    expect(away).toBeLessThan(home);
    expect(hungry).toBeLessThan(away);
    const camp = targetText({ kind: 'camp', col: 60, row: 60 }, two, army(...two), raiders, [], 600);
    expect(camp).toContain('Nobody defends it now');
  });

  it('say who is hurt, hungry or loaded', () => {
    const men = [man({ hits: 2 }), man({ id: 2, strength: 50, fighting: true, haul: 6 })];
    const lines = squadLines(men, army(...men), 600).map((l) => l.text);
    expect(lines[0]).toBe('1 standing guard, 1 fighting');
    expect(lines[1]).toContain('1 of them one blow from death');
    expect(lines[2]).toContain('1 soldier hungry');
    expect(lines[3]).toContain('6 goods');
  });
});

describe('the order to go inside', () => {
  it('is offered to soldiers already in only when it keeps them there', () => {
    const inside = man({ duty: undefined, there: undefined });
    expect(insideOrder([man({})], false)!.label).toBe('Back to their building');
    expect(insideOrder([inside], false)).toBeNull();
    expect(insideOrder([inside], true)!.label).toBe('Keep them inside');
    expect(insideOrder([{ ...inside, hits: 1 }], false)!.label).toBe('Keep them inside');
    expect(insideOrder([{ ...inside, hits: 1, resting: true }], true)).toBeNull();
  });
});
