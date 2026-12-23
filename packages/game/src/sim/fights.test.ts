import type { MilitarySnapshot } from '@game/military';
import { blows, type RaidersSnapshot } from '@game/raiders';
import type { ConfigLayer } from '@game/sim';
import { describe, expect, it } from 'vitest';
import { SimConsole } from '../console/simConsole';
import { createGameSim, FOUND_AT_START } from './createGameSim';

const DAY = 600;
type Tile = { col: number; row: number };

const flat = {
  id: 'flat-with-raiders',
  version: '0.0.0',
  title: 'Flat test map',
  dependencies: ['base'],
  config: {
    world: { widthChunks: 3, heightChunks: 3, generator: 'flat' },
    population: { constructHouses: false },
    logistics: { constructDepots: false, connectDepots: false },
    production: { construction: false },
    territory: { construct: false, hqRadius: 8 },
    military: { construct: false },
    // The first band gathers on day 14, when the soldiers are trained.
    raiders: { startYear: 1, intervalDays: 14, gatherDays: 1, campMin: 20, campMax: 40, boldAfter: '' },
  },
};

const ask = (c: SimConsole, line: string) => {
  const r = c.exec(line);
  if (!r.ok) throw new Error(`${line}: ${r.text}`);
  return r.value;
};
const army = (c: SimConsole) => c.sim.snapshot().modules['military'] as MilitarySnapshot;
const raiders = (c: SimConsole) => c.sim.snapshot().modules['raiders'] as RaidersSnapshot;
const kinds = (c: SimConsole) => raiders(c).news.map((n) => n.kind);
const ids = (c: SimConsole) => army(c).men.map((x) => x.id);
const units = (goods: readonly { amount: number }[] = []) => goods.reduce((n, g) => n + g.amount, 0);
const settlers = (c: SimConsole) => (ask(c, 'outcome') as { population: number }).population;
const apart = (a: Tile, b: Tile) => Math.max(Math.abs(a.col - b.col), Math.abs(a.row - b.row));
function until(c: SimConsole, done: () => boolean, ticks: number): void {
  for (let t = 0; t < ticks && !done(); t += 5) ask(c, 'step 5');
  expect(done()).toBe(true);
}

/** An HQ with a barracks beside it that holds `count` soldiers. */
function start(count: number, settings: ConfigLayer = {}, seed = 5) {
  const { sim } = createGameSim(seed, [flat], [FOUND_AT_START, settings]);
  const c = new SimConsole(sim, { seed });
  ask(c, 'step 10; milestone military; step 11; add-stock bread 150 0; add-stock weapons 6 0');
  const hq = (ask(c, 'depots') as Tile[])[0]!;
  const at = ask(c, `build-spot building:barracks ${hq.col + 3} ${hq.row} 5`) as Tile;
  ask(c, `barracks ${at.col} ${at.row}; step 1; soldiers 0 ${count}`);
  if (count > 0) until(c, () => army(c).posts[0]!.soldiers === count, 13 * DAY);
  return { c, hq, barracks: at };
}
const bandOut = (c: SimConsole) => until(c, () => raiders(c).band?.state === 'marching', 20 * DAY);

describe('a round of blows', () => {
  // The numbers the design was approved with: 20,000 simulated fights a row.
  const wins = (n: number, m: number, strength: number) => {
    let x = 7;
    const roll = (k: number) => ((x = (Math.imul(x, 1103515245) + 12345) >>> 0) % 65536) % k;
    let won = 0;
    for (let i = 0; i < 4000; i++) {
      let s = new Array<number>(n).fill(0);
      let r = new Array<number>(m).fill(0);
      while (s.length > 0 && r.length > m / 2) {
        const b = blows(
          s.map(() => strength),
          r.length,
          80,
          roll,
        );
        s = s.map((h, k) => h + b.soldiers[k]!).filter((h) => h < 3);
        r = r.map((h, k) => h + b.raiders[k]!).filter((h) => h < 3);
      }
      if (s.length > 0) won++;
    }
    return won / 4000;
  };
  it('gives the odds of the design', () => {
    expect(wins(2, 2, 100)).toBeCloseTo(0.79, 1);
    expect(wins(4, 4, 100)).toBeCloseTo(0.86, 1);
    expect(wins(4, 4, 50)).toBeCloseTo(0.34, 1);
  });
});

describe('soldiers against raiders', () => {
  it('go for a band near their post by themselves, beat it, and are back inside', () => {
    const { c } = start(4);
    const stock = () => (ask(c, 'depots') as { stock: Record<string, number> }[])[0]!.stock;
    bandOut(c);
    until(c, () => raiders(c).band?.fighting === true, 4 * DAY);
    expect(army(c).men.filter((x) => x.duty === 'defending').length).toBeGreaterThan(0);
    until(c, () => raiders(c).news.at(-1)!.kind === 'beaten', DAY);
    expect(kinds(c)).not.toContain('robbed');
    expect(raiders(c).news.at(-1)!.raiders).toBeGreaterThanOrEqual(1);
    until(c, () => raiders(c).band === undefined, 3 * DAY);
    expect(raiders(c).camp!.goods).toEqual([]);
    // Eight days later than usual, and as few as ever.
    expect(raiders(c).nextIn).toBeGreaterThan(14);
    expect(raiders(c).camp!.raiders).toBe(2);
    until(c, () => army(c).men.every((x) => x.duty === undefined), DAY);
    expect(stock()['bread']).toBeGreaterThan(0);
  });

  it('die in a fight they lose, and the raiders take their weapons and rob all the same', () => {
    const { c } = start(1, { raiders: { firstBand: 8 } });
    bandOut(c);
    until(c, () => raiders(c).band!.fighting, 5 * DAY);
    const people = settlers(c);
    until(c, () => ids(c).length === 0, DAY);
    expect(settlers(c)).toBe(people - 1);
    until(c, () => kinds(c).includes('robbed'), 5 * DAY);
    expect(raiders(c).news.find((n) => n.kind === 'won')).toMatchObject({ soldiers: 1 });
    until(c, () => raiders(c).band === undefined, 4 * DAY);
    expect(raiders(c).camp!.goods).toContainEqual({ good: 'weapons', amount: 1 });
  });

  it('come out of a fight on orders, wounded, and heal at their post', () => {
    const { c, hq, barracks } = start(4, { raiders: { firstBand: 8 }, military: { wounds: 6 } });
    bandOut(c);
    until(c, () => army(c).men.some((x) => x.hits > 0), 4 * DAY);
    const men = ids(c);
    ask(c, `move-soldiers ${hq.col} ${hq.row + 20} ${men.join(' ')}; step 40`);
    expect(raiders(c).band!.fighting).toBe(false);
    expect(ids(c)).toEqual(men);
    until(c, () => army(c).men.every((x) => x.there), 2 * DAY);
    until(c, () => raiders(c).band === undefined, 4 * DAY);
    ask(c, `enter-post -1 ${men.join(' ')}`);
    until(c, () => army(c).men.every((x) => x.duty === undefined), 3 * DAY);
    expect(apart(army(c).men[0]!, barracks)).toBe(0);
    until(c, () => army(c).men.every((x) => x.hits === 0), 8 * DAY);
  });

  it('take one last blow from raiders beside them as they walk away, and only one', () => {
    let hits = 0;
    const count = 4;
    for (const seed of [5, 6, 7]) {
      const { c, hq } = start(count, { raiders: { firstBand: 8, blowTicks: 1000 } }, seed);
      bandOut(c);
      until(c, () => army(c).men.every((x) => x.fighting), 5 * DAY);
      const wounds = () => army(c).men.reduce((n, x) => n + x.hits, 0);
      expect(wounds()).toBe(0);
      const away = `${hq.col} ${hq.row + 20} ${ids(c).join(' ')}`;
      ask(c, `move-soldiers ${away}; step 2`);
      const after = wounds();
      hits += after;
      expect(after).toBeLessThanOrEqual(count);
      ask(c, `move-soldiers ${away}; step 2; enter-post -1 ${ids(c).join(' ')}; step 2`);
      expect(wounds()).toBe(after);
      expect(raiders(c).band!.hits.every((h) => h === 0)).toBe(true);
    }
    // 12 chances of about one in two.
    expect(hits).toBeGreaterThan(0);
    expect(hits).toBeLessThan(12);
  });

  it('can die of the last blow, and the raiders take the weapon', () => {
    const { c, hq } = start(4, { raiders: { firstBand: 8, blowTicks: 1000 }, military: { wounds: 1 } });
    bandOut(c);
    until(c, () => army(c).men.every((x) => x.fighting), 5 * DAY);
    ask(c, `move-soldiers ${hq.col} ${hq.row + 20} ${ids(c).join(' ')}; step 5`);
    const fell = 4 - ids(c).length;
    expect(fell).toBeGreaterThan(0);
    expect(raiders(c).news.at(-1)).toMatchObject({ kind: 'won', soldiers: fell });
    expect(raiders(c).band!.loot).toContainEqual({ good: 'weapons', amount: fell });
  });

  it('get hungry on the march and turn back by themselves', () => {
    const { c, hq } = start(2);
    const men = ids(c);
    const { fieldTicks } = army(c).men[0]!;
    // At most three units of food, eaten four times as fast as at home.
    expect(fieldTicks).toBeLessThanOrEqual(3 * 1200);
    ask(c, `move-soldiers ${hq.col - 20} ${hq.row} ${men.join(' ')}; step ${2 * DAY}`);
    expect(army(c).men.map((x) => x.there)).toEqual([true, true]);
    // Beyond the border they are weaker, and hungry weaker still.
    expect(army(c).men[0]!.strength).toBe(80);
    until(c, () => army(c).men[0]!.strength === 50, 6 * DAY);
    until(c, () => army(c).men.every((x) => x.duty === undefined), 4 * DAY);
  });

  it('beat those at home, burn the camp and bring back what they can carry', () => {
    const { c } = start(4, { raiders: { intervalDays: 24, quietDays: 6 } });
    const { camp } = raiders(c);
    ask(c, `move-soldiers ${camp!.col} ${camp!.row} ${ids(c).join(' ')}`);
    until(c, () => raiders(c).camp!.fighting, 5 * DAY);
    until(c, () => raiders(c).camp === undefined, 2 * DAY);
    expect(kinds(c).slice(-2)).toEqual(['beaten', 'burned']);
    expect(raiders(c).burnt).toEqual({ col: camp!.col, row: camp!.row });
    ask(c, `step ${4 * DAY}`);
    expect(raiders(c).camp).toBeUndefined();
    until(c, () => raiders(c).camp !== undefined, 6 * DAY);
    expect(raiders(c).camp!.raiders).toBe(2);
    expect(raiders(c).burnt).toBeUndefined();
  });

  it('beat the two guards while the band is out robbing, and take home what was stolen', () => {
    const { c, hq } = start(4, { raiders: { maxBand: 2, growth: 0 }, military: { sight: 1 } });
    const { camp } = raiders(c);
    until(c, () => units(raiders(c).camp!.goods) > 0, 30 * DAY);
    until(c, () => raiders(c).band?.state === 'marching', 20 * DAY);
    ask(c, `move-soldiers ${camp!.col} ${camp!.row} ${ids(c).join(' ')}`);
    expect(raiders(c).camp!.raiders).toBe(2);
    until(c, () => raiders(c).camp === undefined, 4 * DAY);
    expect(
      kinds(c)
        .filter((k) => k !== 'robbed')
        .slice(-2),
    ).toEqual(['beaten', 'burned']);
    const burned = raiders(c).news.find((n) => n.kind === 'burned')!;
    expect(units(burned.goods)).toBeGreaterThan(0);
    expect(army(c).men.reduce((n, x) => n + x.haul, 0)).toBe(units(burned.goods));
    ask(c, `enter-post -1 ${ids(c).join(' ')}`);
    until(c, () => army(c).men.every((x) => x.duty === undefined && x.haul === 0), 5 * DAY);
    until(c, () => raiders(c).band === undefined, 4 * DAY);
    expect(hq).toBeDefined();
  });

  it('make raiders look for a store with fewer of them near', () => {
    const { c, hq } = start(4, { military: { sight: 5 }, raiders: { intervalDays: 24 } });
    // A second depot far enough off, with as much to take as a band can carry.
    ask(c, `depot ${hq.col} ${hq.row + 7}; step 1`);
    const depots = ask(c, 'depots') as (Tile & { id: number })[];
    expect(depots).toHaveLength(2);
    // The HQ fills up first.
    ask(c, `add-stock bread 1000 0; add-stock bread 100 1; step 1`);
    until(c, () => raiders(c).band !== undefined, 20 * DAY);
    expect(raiders(c).band).toMatchObject({ col: depots[1]!.col, row: depots[1]!.row });
  });
});
