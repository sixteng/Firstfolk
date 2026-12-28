import type { MilitarySnapshot, PostSnapshot } from '@game/military';
import type { ConfigLayer } from '@game/sim';
import type { TerritorySnapshot } from '@game/territory';
import { describe, expect, it } from 'vitest';
import { SimConsole } from '../console/simConsole';
import { createGameSim, FOUND_AT_START } from './createGameSim';
import { NORMAL_MAP } from './mapSettings';
import { restoreGame, saveGame, startGame } from './saveGame';

const DAY = 600;
type Tile = { col: number; row: number };

const flat = {
  id: 'small-flat',
  version: '0.0.0',
  title: 'Small flat test map',
  dependencies: ['base'],
  config: {
    world: { widthChunks: 3, heightChunks: 3, generator: 'flat' },
    population: { constructHouses: false },
    logistics: { constructDepots: false, connectDepots: false },
    production: { construction: false },
    territory: { construct: false, hqRadius: 8 },
    military: { construct: false },
  },
};

const ask = (c: SimConsole, line: string) => c.exec(line).value;
const army = (c: SimConsole) => c.sim.snapshot().modules['military'] as MilitarySnapshot;
const post = (c: SimConsole, id: number): PostSnapshot => army(c).posts.find((p) => p.id === id)!;
const claims = (c: SimConsole) => (c.sim.snapshot().modules['territory'] as TerritorySnapshot).claims.length;
const settlers = (c: SimConsole) => (ask(c, 'outcome') as { population: number }).population;
const stock = (c: SimConsole, good: string) =>
  (ask(c, 'stock 0') as { good: string; stock: number }[]).find((r) => r.good === good)?.stock ?? 0;
/** Units of armour asked for and not on the way yet. */
const waiting = (c: SimConsole) => {
  const s = c.sim.stateOf<{ goods: string[]; rGood: number[]; rOpen: number[] }>('logistics');
  return s.rOpen.reduce((n, open, i) => n + (s.goods[s.rGood[i]!] === 'armour' ? open : 0), 0);
};
const spot = (c: SimConsole, kind: string, near: Tile, radius = 5) =>
  ask(c, `build-spot ${kind} ${near.col} ${near.row} ${radius}`) as Tile;

/** An HQ with food, weapons and the military open. `weapons` 0: none in stock. */
function start(weapons = 6, settings: ConfigLayer = {}) {
  const { sim } = createGameSim(5, [flat], [FOUND_AT_START, settings]);
  const c = new SimConsole(sim, { seed: 5 });
  c.exec('step 10; milestone military; step 11');
  const [hq] = ask(c, 'depots') as Tile[];
  c.exec('add-stock bread 100 0');
  if (weapons > 0) c.exec(`add-stock weapons ${weapons} 0`);
  return { c, hq: hq! };
}

function put(c: SimConsole, type: 'barracks' | 'watchtower', near: Tile): Tile {
  const at = spot(c, `building:${type}`, near);
  c.exec(`${type} ${at.col} ${at.row}; step 1`);
  return at;
}

/** A barracks (post 0) and a watchtower (post 1) with its two soldiers. */
function garrison(weapons = 6, settings: ConfigLayer = {}) {
  const { c, hq } = start(weapons, settings);
  put(c, 'barracks', hq);
  const tower = put(c, 'watchtower', { col: hq.col + 5, row: hq.row });
  c.exec(`step ${10 * DAY}`);
  expect(post(c, 1)).toMatchObject({ soldiers: 2, coming: 0, holding: true });
  return { c, hq, tower };
}

/** Nothing to eat anywhere, and nobody leaves over it but soldiers. */
const NO_FOOD: ConfigLayer = { population: { leaving: false, reputation: { lossPoints: 250 } } };
function starve(c: SimConsole): void {
  c.exec(`add-stock bread ${-stock(c, 'bread')} 0; add-stock fish ${-stock(c, 'fish')} 0`);
}

describe('soldiers', () => {
  it('wait for the Hamlet era', () => {
    const { sim } = createGameSim(5, [flat], [FOUND_AT_START]);
    const c = new SimConsole(sim, { seed: 5 });
    c.exec('step 10');
    const [hq] = ask(c, 'depots') as Tile[];
    const locked = () =>
      (ask(c, 'unlocks') as { locked: { building: string }[] }).locked.map((l) => l.building);
    expect(locked()).toEqual(expect.arrayContaining(['barracks', 'watchtower', 'weaponsmith']));
    c.exec(`barracks ${hq!.col + 3} ${hq!.row}; step 1`);
    expect(army(c).posts).toHaveLength(0);
    c.exec('milestone rank-hamlet; step 60');
    for (const b of ['barracks', 'watchtower', 'weaponsmith']) expect(locked()).not.toContain(b);
  });

  it('are trained only for a reason, from a settler and a weapon each', () => {
    const { c, hq } = start();
    const people = settlers(c);
    put(c, 'barracks', hq);
    c.exec(`step ${5 * DAY}`);
    expect(army(c).soldiers).toBe(0);
    expect(stock(c, 'weapons')).toBe(6);
    c.exec(`soldiers 0 1; step ${6 * DAY}`);
    expect(post(c, 0)).toMatchObject({ soldiers: 1, wanted: 1, weapons: 0 });
    expect(post(c, 0).recruit).toBeUndefined();
    expect(stock(c, 'weapons')).toBe(5);
    // Still one of the town's settlers, but in none of its networks.
    const inTown = (ask(c, 'population') as { pop: number }[]).reduce((n, p) => n + p.pop, 0);
    expect(settlers(c)).toBe(inTown + 1);
    expect(settlers(c)).toBeGreaterThanOrEqual(people);
  });

  it('need a weapon: without one nobody is taken from work', () => {
    const { c, hq } = start(0);
    put(c, 'barracks', hq);
    c.exec(`soldiers 0 2; step ${5 * DAY}`);
    expect(post(c, 0)).toMatchObject({ soldiers: 0, recruit: { state: 'weapon' } });
    // Changed our mind: the order goes back.
    c.exec('soldiers 0 0; step 21');
    expect(post(c, 0).recruit).toBeUndefined();
  });

  it('man a watchtower, which claims its land with two of them and not with one', () => {
    const { c, hq } = start(1);
    put(c, 'barracks', hq);
    const before = claims(c);
    put(c, 'watchtower', { col: hq.col + 5, row: hq.row });
    c.exec(`step ${8 * DAY}`);
    expect(post(c, 1)).toMatchObject({ soldiers: 1, holding: false });
    expect(claims(c)).toBe(before);
    c.exec(`add-stock weapons 1 0; step ${8 * DAY}`);
    expect(post(c, 1)).toMatchObject({ soldiers: 2, holding: true });
    expect(claims(c)).toBe(before + 1);
  });

  it('eat at their post, one unit in 8 days each, out of a larder', () => {
    const { c } = garrison();
    c.exec(`step ${4 * DAY}`);
    const food = post(c, 1).food!;
    expect(food.units).toBeGreaterThanOrEqual(2);
    // At most: four units and the two begun, for two.
    expect(food.ticks).toBeLessThanOrEqual((6 * 4800) / 2);
    expect(post(c, 1).desertsIn).toBeUndefined();
  });

  it('find food waiting in a new watchtower, which orders none once it wants nobody', () => {
    const { c, hq } = start(0);
    put(c, 'watchtower', hq);
    c.exec(`step ${3 * DAY}`);
    expect(post(c, 0)).toMatchObject({ soldiers: 0, food: { units: 4 } });
    put(c, 'watchtower', { col: hq.col + 5, row: hq.row });
    c.exec(`soldiers 1 0; step ${3 * DAY}`);
    expect(post(c, 1).food).toBeUndefined();
  });

  it('desert when hungry, with their weapon, and the land goes with the first', () => {
    const { c } = garrison(2, NO_FOOD);
    const held = claims(c);
    starve(c);
    let days = 0;
    while (post(c, 1).desertsIn === undefined && days++ < 30) {
      c.exec(`step ${DAY}`);
      starve(c);
    }
    // The warning comes first, while the land is still theirs.
    expect(post(c, 1)).toMatchObject({ soldiers: 2, holding: true });
    expect(post(c, 1)).not.toHaveProperty('deserted');
    const people = settlers(c);
    const left = post(c, 1).desertsIn!;
    expect(left).toBeGreaterThanOrEqual(2);
    for (let d = 0; d < left; d++) {
      c.exec(`step ${DAY}`);
      starve(c);
    }
    expect(post(c, 1)).toMatchObject({ soldiers: 1, holding: false, deserted: 1 });
    expect(claims(c)).toBe(held - 1);
    expect(settlers(c)).toBe(people - 1);
    expect(stock(c, 'weapons')).toBe(0);
    // The other ate later, so they last a little longer.
    for (let d = 0; d < 8 && army(c).soldiers > 0; d++) {
      c.exec(`step ${DAY}`);
      starve(c);
    }
    expect(army(c).soldiers).toBe(0);
  });

  it('go back to a barracks when the tower wants fewer, and can be dismissed there', () => {
    const { c } = garrison();
    const people = settlers(c);
    c.exec(`soldiers 1 0; step ${3 * DAY}`);
    expect(post(c, 1)).toMatchObject({ soldiers: 0, holding: false });
    expect(post(c, 0)).toMatchObject({ soldiers: 2 });
    c.exec('dismiss-soldier 0; step 1');
    expect(post(c, 0)).toMatchObject({ soldiers: 1, weapons: 1 });
    expect(settlers(c)).toBeGreaterThanOrEqual(people);
  });

  it('move on when their tower is torn down; with nowhere to go they are settlers again', () => {
    const { c } = garrison();
    c.exec(`remove-post 1; step ${2 * DAY}`);
    expect(army(c).posts).toHaveLength(1);
    expect(post(c, 0).soldiers).toBe(2);
    const people = settlers(c);
    c.exec('remove-post 0; step 2');
    expect(army(c)).toMatchObject({ posts: [], soldiers: 0 });
    expect(settlers(c)).toBe(people);
    c.exec(`step ${3 * DAY}`);
    expect(stock(c, 'weapons')).toBe(6);
  });

  it('put on armour when some comes, and train and serve without it until then', () => {
    const { c } = garrison(3);
    c.exec(`soldiers 0 1; step ${6 * DAY}`);
    expect(army(c).men.map((x) => x.armoured)).toEqual([undefined, undefined, undefined]);
    // Nothing is asked for that nobody has.
    expect(waiting(c)).toBe(0);
    c.exec(`add-stock armour 2 0; step ${3 * DAY}`);
    expect(army(c).men.filter((x) => x.armoured)).toHaveLength(2);
    expect(stock(c, 'armour')).toBe(0);
    expect(waiting(c)).toBe(0);
    c.exec(`add-stock armour 4 0; step ${3 * DAY}`);
    // One each, and the rest stays in store.
    expect(army(c).men.every((x) => x.armoured)).toBe(true);
    expect(post(c, 1)).toMatchObject({ soldiers: 2, armoured: 2 });
    expect(stock(c, 'armour')).toBe(3);
  });

  it('take their armour along to another post, and give it back when dismissed', () => {
    const { c } = garrison(2);
    c.exec(`add-stock armour 2 0; step ${3 * DAY}`);
    expect(post(c, 1)).toMatchObject({ armoured: 2 });
    c.exec(`soldiers 1 0; step ${3 * DAY}`);
    expect(post(c, 0)).toMatchObject({ soldiers: 2, armoured: 2 });
    c.exec(`dismiss-soldier 0; step ${3 * DAY}`);
    expect(post(c, 0)).toMatchObject({ soldiers: 1, armoured: 1 });
    expect(stock(c, 'armour')).toBe(1);
    // Torn down with nowhere to go: a settler again, weapon and armour on the pile.
    c.exec(`remove-post 1; step; remove-post 0; step ${3 * DAY}`);
    expect(army(c)).toMatchObject({ posts: [], soldiers: 0 });
    expect(stock(c, 'armour')).toBe(2);
    expect(stock(c, 'weapons')).toBe(2);
  });

  it('take armour along when they desert', () => {
    const { c } = garrison(2, NO_FOOD);
    c.exec(`add-stock armour 2 0; step ${3 * DAY}`);
    expect(post(c, 1)).toMatchObject({ armoured: 2 });
    for (let d = 0; d < 40 && army(c).soldiers > 0; d++) {
      starve(c);
      c.exec(`step ${DAY}`);
    }
    expect(army(c).soldiers).toBe(0);
    c.exec(`step ${2 * DAY}`);
    expect(stock(c, 'armour')).toBe(0);
  });

  it('never ask for armour in a game that has none', () => {
    const { c } = garrison(2, { military: { armour: '' } });
    c.exec(`add-stock armour 2 0; step ${3 * DAY}`);
    expect(army(c)).toMatchObject({ armourWounds: 0 });
    expect(army(c).men.some((x) => x.armoured)).toBe(false);
    expect(stock(c, 'armour')).toBe(2);
  });

  it('save and load with armour on, and on its way', () => {
    const setup = { seed: 5, map: { ...NORMAL_MAP } };
    const { game, console: c } = startGame(setup);
    const at = (ask(c, 'map') as { starts: Tile[] }).starts[0]!;
    c.exec(`found ${at.col} ${at.row}; step 5`);
    c.exec(
      'milestone military; step 11; add-stock weapons 3 0; add-stock planks 40 0; add-stock stone 40 0; add-stock bricks 4 0',
    );
    const [hq] = ask(c, 'depots') as Tile[];
    put(c, 'barracks', hq!);
    c.exec('soldiers 0 3');
    while (army(c).soldiers < 3 && c.sim.tick < 40 * DAY) c.exec('step 25');
    c.exec('add-stock armour 3 0');
    for (let k = 0; k < 400 && !army(c).men.some((x) => x.armoured); k++) c.exec('step 2');
    expect(army(c).men.filter((x) => x.armoured).length).toBeLessThan(3);
    const copy = JSON.parse(JSON.stringify(saveGame(setup, game, c)));
    const back = restoreGame(copy);
    expect(back).toMatchObject({ mode: 'state', warnings: [], hash: copy.hash });
    c.exec(`step ${2 * DAY}`);
    back.console.exec(`step ${2 * DAY}`);
    expect(back.game.sim.hash()).toBe(game.sim.hash());
    expect(army(back.console).men.every((x) => x.armoured)).toBe(true);
  });

  it('are not in games without borders', () => {
    const { c, hq } = start(6, { territory: { enabled: false } });
    expect(ask(c, `can-build building:barracks ${hq.col + 3} ${hq.row}`)).toMatchObject({
      reason: 'no-borders',
    });
  });

  it('save and load, on the road and in training', () => {
    const setup = { seed: 5, map: { ...NORMAL_MAP } };
    const { game, console: c } = startGame(setup);
    const at = (ask(c, 'map') as { starts: Tile[] }).starts[0]!;
    c.exec(`found ${at.col} ${at.row}; step 5`);
    c.exec(
      'milestone military; step 11; add-stock weapons 6 0; add-stock planks 40 0; add-stock stone 40 0; add-stock bricks 4 0',
    );
    const [hq] = ask(c, 'depots') as Tile[];
    put(c, 'barracks', hq!);
    put(c, 'watchtower', hq!);
    while (army(c).walking.length === 0 && c.sim.tick < 40 * DAY) c.exec('step 25');
    expect(army(c).walking.length).toBe(3);
    const copy = JSON.parse(JSON.stringify(saveGame(setup, game, c)));
    const back = restoreGame(copy);
    expect(back).toMatchObject({ mode: 'state', warnings: [], hash: copy.hash });
    c.exec(`step ${4 * DAY}`);
    back.console.exec(`step ${4 * DAY}`);
    expect(back.game.sim.hash()).toBe(game.sim.hash());
  });
});
