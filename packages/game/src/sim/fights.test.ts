import { blows } from '@game/combat';
import type { MilitarySnapshot } from '@game/military';
import type { RaidersSnapshot } from '@game/raiders';
import type { ConfigLayer } from '@game/sim';
import { hexDistance, offsetToAxial } from '@game/world';
import { describe, expect, it } from 'vitest';
import { SimConsole } from '../console/simConsole';
import { orderLine, targetAt } from '../ui/squad';
import { createGameSim, FOUND_AT_START } from './createGameSim';
import { SNAPSHOT_CLASSES } from './saveGame';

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
    raiders: {
      startYear: 1,
      intervalDays: 14,
      gatherDays: 1,
      campMin: 20,
      campMax: 40,
      boldAfter: '',
      wealthOfGoods: [],
    },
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
const steps = (a: Tile, b: Tile) => hexDistance(offsetToAxial(a.col, a.row), offsetToAxial(b.col, b.row));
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

  it('sent onto a building stand on the open tile nearest to it, by console and by right-click', () => {
    const { c, hq } = start(2, { raiders: { startYear: 90 } });
    // A tile inside the headquarters' walls, one row up from its door.
    const inside = { col: hq.col, row: hq.row - 1 };
    ask(c, orderLine(targetAt(inside, undefined, undefined), ids(c)));
    until(c, () => army(c).men.every((x) => x.there), DAY);
    const [a, b] = army(c).men;
    expect(steps(a!, inside)).toBeGreaterThan(0);
    expect(steps(a!, inside)).toBeLessThanOrEqual(4);
    expect(steps(a!, b!)).toBe(0);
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

  it('take a wound more in armour, and the raiders take that too', () => {
    const { c } = start(1, { raiders: { firstBand: 1, maxBand: 1, strength: 10_000 } });
    ask(c, `add-stock armour 1 0`);
    until(c, () => army(c).men[0]!.armoured === true, 3 * DAY);
    bandOut(c);
    let most = 0;
    until(
      c,
      () => {
        most = Math.max(most, ...army(c).men.map((x) => x.hits));
        return ids(c).length === 0;
      },
      6 * DAY,
    );
    expect(most).toBe(3);
    until(c, () => kinds(c).includes('won'), DAY);
    const worn = [{ good: 'armour', amount: 1 }];
    expect(raiders(c).news.find((n) => n.kind === 'won')).toMatchObject({ soldiers: 1, worn });
    until(c, () => raiders(c).band === undefined, 8 * DAY);
    expect(raiders(c).camp!.goods).toEqual(expect.arrayContaining([{ good: 'weapons', amount: 1 }, ...worn]));
  });

  it('win back the armour of their fallen', () => {
    const { c } = start(4, { raiders: { firstBand: 4 } });
    ask(c, `add-stock armour 4 0`);
    until(c, () => army(c).men.every((x) => x.armoured), 3 * DAY);
    bandOut(c);
    // One of them is as good as dead.
    c.sim.stateOf<{ soldiers: { hits: number }[] }>('military').soldiers[0]!.hits = 3;
    until(c, () => kinds(c).includes('beaten'), 6 * DAY);
    const news = raiders(c).news.find((n) => n.kind === 'beaten')!;
    const fell = 4 - ids(c).length;
    expect(news.soldiers).toBe(fell);
    expect(fell).toBeGreaterThan(0);
    expect(news.goods).toEqual(
      expect.arrayContaining([
        { good: 'weapons', amount: fell },
        { good: 'armour', amount: fell },
      ]),
    );
  });

  it('lose armour in store to thieves', () => {
    const { c } = start(0);
    ask(c, 'add-stock armour 3 0');
    until(c, () => kinds(c).includes('robbed'), 30 * DAY);
    const store = (ask(c, 'depots') as { stock: Record<string, number> }[])[0]!.stock;
    const robbed = raiders(c).news.find((n) => n.kind === 'robbed')!;
    const took = robbed.goods!.find((g) => g.good === 'armour')?.amount ?? 0;
    expect((store['armour'] ?? 0) + took).toBe(3);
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

  it.each(['all', 'healthy', 'none'])(
    'make raiders look for a store with fewer of them near, set to go out: %s',
    (stance) => {
      const { c, hq } = start(4, { military: { sight: 5 }, raiders: { intervalDays: 24 } });
      ask(c, `stance 0 ${stance}`);
      // A second depot far enough off, with as much to take as a band can carry.
      ask(c, `depot ${hq.col} ${hq.row + 7}; step 1`);
      const depots = ask(c, 'depots') as (Tile & { id: number })[];
      expect(depots).toHaveLength(2);
      // The HQ fills up first.
      ask(c, `add-stock bread 1000 0; add-stock bread 100 1; step 1`);
      until(c, () => raiders(c).band !== undefined, 20 * DAY);
      expect(raiders(c).band).toMatchObject({ col: depots[1]!.col, row: depots[1]!.row });
    },
  );

  /** Two soldiers standing guard `off` tiles beside the way of the band that gathers. */
  function besideTheRoad(off: number, seed: number) {
    const { c, hq } = start(2, { raiders: { firstBand: 8, gatherDays: 5 } }, seed);
    until(c, () => raiders(c).band !== undefined, 20 * DAY);
    const { camp, band } = raiders(c);
    const { tiles } = ask(c, `route ${camp!.col} ${camp!.row} ${band!.col} ${band!.row}`) as {
      tiles: [number, number][];
    };
    const way = tiles.map(([col, row]) => ({ col, row }));
    const mid = way[Math.floor(way.length / 2)]!;
    const spots: Tile[] = [];
    for (let row = mid.row - off; row <= mid.row + off; row++)
      for (let col = mid.col - off; col <= mid.col + off; col++) spots.push({ col, row });
    const spot = spots.find((t) => Math.min(...way.map((w) => steps(w, t))) === off)!;
    ask(c, `move-soldiers ${spot.col} ${spot.row} ${ids(c).join(' ')}`);
    until(c, () => army(c).men.every((x) => x.there), 5 * DAY);
    bandOut(c);
    return { c, hq, spot };
  }

  it('head off raiders who would walk past them', () => {
    for (const seed of [1, 2, 3])
      for (const off of [3, 6]) {
        const { c } = besideTheRoad(off, seed);
        until(c, () => raiders(c).band!.fighting || raiders(c).band!.state !== 'marching', 5 * DAY);
        expect(raiders(c).band).toMatchObject({ state: 'marching', fighting: true });
      }
  });

  it('stay inside when sent there wounded, until they are whole', () => {
    const { c } = start(4, { raiders: { firstBand: 8 }, military: { wounds: 6 } });
    bandOut(c);
    until(c, () => army(c).men.some((x) => x.hits > 1), 4 * DAY);
    ask(c, `enter-post -1 ${ids(c).join(' ')}`);
    until(c, () => army(c).men.every((x) => x.duty === undefined), DAY);
    const men = ids(c);
    expect(army(c).posts[0]!.keptIn.all).toBe(4);
    // The band robs the HQ next door, and nobody runs out.
    until(
      c,
      () => {
        expect(army(c).men.every((x) => x.duty === undefined && x.resting)).toBe(true);
        return raiders(c).band === undefined;
      },
      5 * DAY,
    );
    expect(kinds(c)).toContain('robbed');
    until(c, () => army(c).men.every((x) => x.hits === 0 && !x.resting), 12 * DAY);
    expect(ids(c)).toEqual(men);
    // Whole again, they defend as before.
    until(c, () => army(c).men.some((x) => x.duty === 'defending'), 20 * DAY);
  });

  it('kept inside while raiders are out, come out when sent', () => {
    const { c, hq } = start(2, { raiders: { firstBand: 8 } });
    bandOut(c);
    ask(c, `move-soldiers ${hq.col} ${hq.row + 6} ${ids(c).join(' ')}`);
    ask(c, `step 5; enter-post -1 ${ids(c).join(' ')}; step 60`);
    expect(army(c).men.every((x) => x.duty === undefined && x.resting)).toBe(true);
    ask(c, `move-soldiers ${hq.col} ${hq.row + 6} ${ids(c).join(' ')}; step 5`);
    expect(army(c).men.some((x) => x.resting)).toBe(false);
  });

  it('go out or stay in as their building is set', () => {
    const { c } = start(2, { raiders: { firstBand: 8 } });
    ask(c, 'stance 0 none; step 5');
    expect(army(c).posts[0]!.keptIn.none).toBe(2);
    until(c, () => kinds(c).includes('robbed'), 20 * DAY);
    expect(army(c).men.every((x) => x.duty === undefined)).toBe(true);
    // Set back while the band is still in town: out they go.
    ask(c, 'stance 0 all; step 25');
    expect(army(c).men.every((x) => x.duty === 'defending')).toBe(true);
  });

  it('let the wounded rest without an order where the building is set to it', () => {
    const { c } = start(4, { military: { wounds: 9, healTicks: 60000 }, raiders: { firstBand: 4 } });
    ask(c, 'stance 0 healthy');
    until(c, () => kinds(c).includes('beaten'), 20 * DAY);
    until(c, () => army(c).men.every((x) => x.duty === undefined), 3 * DAY);
    const hurt = army(c).men.filter((x) => x.hits > 0);
    expect(hurt.length).toBeGreaterThan(0);
    expect(army(c).posts[0]).toMatchObject({
      stance: 'healthy',
      wounded: hurt.length,
      keptIn: { all: 0, healthy: hurt.length },
    });
    ask(c, 'stance 0 all; step 1');
    expect(army(c).posts[0]!.keptIn.all).toBe(0);
  });

  it('keep their tower’s land while they are after raiders, and turn back when hungry', () => {
    const { c } = start(2, {
      territory: { hqRadius: 19 },
      raiders: { firstBand: 8, blowTicks: 100000 },
      military: { mealTicks: 1200 },
    });
    const { col, row } = army(c).posts[0]!;
    const at = ask(c, `build-spot building:watchtower ${col + 6} ${row} 6`) as Tile;
    ask(c, `soldiers 0 0; watchtower ${at.col} ${at.row}; step 1`);
    until(c, () => army(c).posts[1]!.holding, 3 * DAY);
    bandOut(c);
    until(
      c,
      () => {
        expect(army(c).posts[1]!.holding).toBe(true);
        return raiders(c).band!.fighting;
      },
      5 * DAY,
    );
    expect(army(c).men.map((x) => x.duty)).toContain('defending');
    // Nobody lands a blow in this fight: it ends when they are hungry and go in.
    until(c, () => army(c).men.some((x) => x.duty === 'posting' && x.strength === 50), 8 * DAY);
  });
});

describe('raiders who were killed', () => {
  type Camp = { camp: { short?: { people: number; joins: number } } | null; day: number };
  const camp = (c: SimConsole) => c.sim.stateOf<Camp>('raiders').camp!;
  const eight = { firstBand: 8, growth: 0, yearlyGrowth: 0, strength: 65, fleePercent: 100 };
  /** Four soldiers lose to a band of eight that never runs, and the band is home again. Returns how many raiders fell. */
  function lostFight(over: object = {}) {
    const { c } = start(4, { raiders: { ...eight, ...over } });
    expect(raiders(c).camp!.raiders).toBe(8);
    expect(camp(c).short).toBeUndefined();
    if (!raiders(c).band) ask(c, 'raid');
    bandOut(c);
    until(c, () => ids(c).length === 0, 6 * DAY);
    const dead = 8 - raiders(c).band!.raiders;
    expect(dead).toBeGreaterThanOrEqual(2);
    until(c, () => raiders(c).band === undefined, 6 * DAY);
    return { c, dead };
  }

  it('are missing from the next band, though the raiders won', () => {
    const { c, dead } = lostFight({ recruitDays: 90 });
    // Eight and the two guards lived there.
    expect(camp(c).short!.people).toBe(10 - dead);
    expect(raiders(c).camp!.raiders).toBe(8 - dead);
    until(c, () => raiders(c).band !== undefined, 20 * DAY);
    expect(raiders(c).band!.raiders).toBe(8 - dead);
  });

  it('are replaced one by one, until the camp is full and no further', () => {
    const { c } = lostFight({ recruitDays: 2, intervalDays: 60 });
    const seen: number[] = [];
    while (camp(c).short && seen.length < 40) {
      seen.push(camp(c).short!.people);
      ask(c, `step ${DAY}`);
    }
    for (let k = 2; k < seen.length; k++) expect(seen[k]! - seen[k - 2]!).toBe(1);
    expect(seen.at(-1)).toBe(9);
    expect(raiders(c).camp!.raiders).toBe(8);
    ask(c, `step ${6 * DAY}`);
    expect(raiders(c).camp!.raiders).toBe(8);
  });

  it('never leave fewer than two to come', () => {
    const { c } = start(4, { raiders: { firstBand: 3, growth: 0, yearlyGrowth: 0, recruitDays: 900 } });
    for (let k = 0; k < 3; k++) {
      until(c, () => raiders(c).band !== undefined, 30 * DAY);
      expect(raiders(c).band!.raiders).toBe(k === 0 ? 3 : 2);
      until(c, () => raiders(c).band === undefined, 6 * DAY);
    }
    expect(camp(c).short!.people).toBeGreaterThanOrEqual(0);
  });

  it('are missed the same in a game that was saved and loaded', () => {
    const { c } = lostFight();
    const { sim } = createGameSim(5, [flat], [FOUND_AT_START, { raiders: eight }]);
    sim.loadState(JSON.parse(JSON.stringify(c.sim.saveState(SNAPSHOT_CLASSES))) as never, SNAPSHOT_CLASSES);
    expect(sim.stateOf<Camp>('raiders').camp!.short).toEqual(camp(c).short);
    expect(sim.hash()).toBe(c.sim.hash());
  });
});

describe('what beaten raiders drop', () => {
  type Pile = Tile & { good: string; units: number; depot: number };
  const lying = (c: SimConsole, at: Tile) =>
    (ask(c, 'piles') as Pile[]).filter((p) => p.col === at.col && p.row === at.row);
  const lie = (c: SimConsole, at: Tile) => lying(c, at).reduce((n, p) => n + p.units, 0);

  const NONE = ['bread', 'fish', 'meat', 'preserved-food', 'tools', 'wooden-tools', 'weapons']
    .map((g) => `add-stock ${g} -1000 0`)
    .join('; ');

  /** Eight slow raiders rob the HQ of 64 goods, and one soldier who can't lose stays in meanwhile. */
  function robbed(
    stock = 'add-stock bread 40 0; add-stock wooden-tools 5 0; add-stock tools 2 0',
    hqRadius = 8,
  ) {
    const { c, hq } = start(1, {
      territory: { hqRadius },
      raiders: { firstBand: 8, strength: 1, speed: 6 },
      military: { wounds: 1000 },
    });
    ask(c, 'stance 0 none');
    until(c, () => raiders(c).band?.state === 'robbing', 25 * DAY);
    ask(c, `${NONE}; ${stock}`);
    until(c, () => raiders(c).band!.state === 'returning', DAY);
    expect(units(raiders(c).band!.loot)).toBe(64);
    return { c, hq };
  }
  const beaten = (c: SimConsole) => {
    until(c, () => kinds(c).includes('beaten'), 6 * DAY);
    return raiders(c).news.find((n) => n.kind === 'beaten')!;
  };
  /** The soldier waits for them on the way to their camp, beyond every depot's area. */
  function beatenFarOff(c: SimConsole, percent = 70) {
    const { camp, band } = raiders(c);
    const { tiles } = ask(c, `route ${band!.atCol} ${band!.atRow} ${camp!.col} ${camp!.row}`) as {
      tiles: [number, number][];
    };
    const [col, row] = tiles[Math.floor((tiles.length * percent) / 100)]!;
    ask(c, `move-soldiers ${col} ${row} ${ids(c).join(' ')}`);
    return beaten(c);
  }

  it('is all of it: tools go into the soldier’s hands first, porters fetch the rest inside a depot’s area', () => {
    const { c } = robbed();
    ask(c, 'stance 0 all');
    const news = beaten(c);
    expect(news.goods).toEqual([
      { good: 'tools', amount: 2 },
      { good: 'wooden-tools', amount: 5 },
      { good: 'bread', amount: 1 },
    ]);
    expect(news.dropped!.reached).toBe(true);
    expect(units(news.dropped!.goods)).toBe(56);
    expect(lie(c, news)).toBe(56);
    const spot = () => (ask(c, `can-build house ${news.col} ${news.row}`) as { reason: string }).reason;
    expect(spot()).toBe('occupied');
    until(c, () => lie(c, news) === 0, 8 * DAY);
    // The ground is free again.
    expect(spot()).not.toBe('occupied');
  });

  it('lies out of reach outside every area, and is gone after eight days', () => {
    // Nothing that goes bad by itself.
    const { c } = robbed('add-stock tools 70 0');
    const news = beatenFarOff(c);
    expect(news.dropped).toEqual({ goods: [{ good: 'tools', amount: 56 }], reached: false, days: 8 });
    ask(c, `step ${7 * DAY}`);
    expect(lie(c, news)).toBe(56);
    ask(c, `step ${DAY}`);
    expect(lie(c, news)).toBe(0);
  });

  it('waits for porters after all once a depot’s area reaches it', () => {
    // Land enough to build out there.
    const { c } = robbed('add-stock tools 70 0', 30);
    const news = beatenFarOff(c, 40);
    expect(news.dropped!.reached).toBe(false);
    ask(c, `step ${2 * DAY}; depot ${news.col + 2} ${news.row}; step 1`);
    expect(lying(c, news)[0]!.depot).toBeGreaterThanOrEqual(0);
    // Nobody lives there yet, so nobody fetches it, but it doesn't go to waste either.
    ask(c, `step ${9 * DAY}`);
    expect(lie(c, news)).toBeGreaterThan(0);
  });

  it('goes bad where it lies, if it is food', () => {
    const { c } = robbed('add-stock fish 70 0');
    const news = beatenFarOff(c);
    expect(lie(c, news)).toBe(56);
    const { keeps } = c.sim.snapshot().modules['logistics'] as { keeps: Record<string, number> };
    // It came into the store before the raiders took it, so it is gone before the eight days are over.
    ask(c, `step ${(keeps['fish']! - 1) * DAY}`);
    expect(lie(c, news)).toBe(0);
  });

  it('is fetched by what goes bad first', () => {
    const { c } = robbed('add-stock bread 30 0; add-stock fish 34 0');
    ask(c, 'stance 0 all');
    const news = beaten(c);
    const left = (good: string) => lying(c, news).find((p) => p.good === good)?.units ?? 0;
    const bread = left('bread');
    expect(bread).toBeGreaterThan(0);
    until(c, () => left('fish') === 0, 6 * DAY);
    expect(left('bread')).toBe(bread);
  });

  it('is told apart when the camp burns: what comes home and what burned', () => {
    const { c } = robbed();
    until(c, () => raiders(c).band === undefined, 8 * DAY);
    const { camp } = raiders(c);
    ask(c, `move-soldiers ${camp!.col} ${camp!.row} ${ids(c).join(' ')}`);
    until(c, () => raiders(c).camp === undefined, 6 * DAY);
    const news = raiders(c).news.find((n) => n.kind === 'burned')!;
    expect(news.goods).toEqual([
      { good: 'tools', amount: 2 },
      { good: 'wooden-tools', amount: 5 },
      { good: 'bread', amount: 1 },
    ]);
    expect(units(news.lost)).toBe(56);
    expect(lie(c, camp!)).toBe(0);
  });
});
