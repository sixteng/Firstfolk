import type { MilitarySnapshot, MilitaryState } from '@game/military';
import type { RivalsSnapshot, RivalsState, Town } from '@game/rivals';
import type { RaidersSnapshot, RaidersState, StoreroomService } from '@game/raiders';
import type { ConfigLayer } from '@game/sim';
import type { LandService, TerritorySnapshot } from '@game/territory';
import type { TradeSnapshot } from '@game/trade';
import type { WorldService } from '@game/world';
import { describe, expect, it } from 'vitest';
import { SimConsole } from '../console/simConsole';
import { createGameSim, FOUND_AT_START } from './createGameSim';
import { mapConfig, NORMAL_MAP, NORMAL_RULES, rulesConfig } from './mapSettings';
import { SNAPSHOT_CLASSES } from './saveGame';

const DAY = 600;
type Tile = { col: number; row: number };

function ask(c: SimConsole, line: string): unknown {
  const r = c.exec(line);
  if (!r.ok) throw new Error(`${line}: ${r.text}`);
  return r.value;
}
const seen = (c: SimConsole) => c.sim.snapshot().modules['rivals'] as RivalsSnapshot;
const town = (c: SimConsole): Town => c.sim.stateOf<RivalsState>('rivals').town!;
const news = (c: SimConsole) => seen(c).news.filter((n) => n.war);
const army = (c: SimConsole) => c.sim.snapshot().modules['military'] as MilitarySnapshot;
const owner = (c: SimConsole, t: Tile) => (ask(c, `tile-owner ${t.col} ${t.row}`) as { owner: number }).owner;
const today = (c: SimConsole) => Math.floor(c.sim.tick / DAY);
const theirs = (c: SimConsole, good: string) =>
  (ask(c, 'neighbours') as { goods: Record<string, number> }).goods[good] ?? 0;
const soldiers = (c: SimConsole) => (ask(c, 'neighbours') as { soldiers: number }).soldiers;
/** Units in all the player's stores. */
const mine = (c: SimConsole, good: string): number =>
  (c.sim as unknown as { services: Map<string, StoreroomService> }).services
    .get('storerooms')!
    .storerooms()
    .reduce((n, x) => n + (x.held.find((h) => h.good === good)?.amount ?? 0), 0);
const closed = (c: SimConsole) => (c.sim.snapshot().modules['trade'] as TradeSnapshot).partners![0]!.closed;
function until(c: SimConsole, done: () => boolean, days: number): void {
  for (let t = 0; t < days * DAY; t += 10) {
    if (done()) return;
    ask(c, 'step 10');
  }
  throw new Error('never happened');
}

/** Neighbours who neither work, eat nor leave, and buildings that stand at once. What happens is up to the soldiers. */
function fresh(settings: ConfigLayer = {}, raiders: 'off' | 'year3' = 'off'): SimConsole {
  const rules = rulesConfig({ ...NORMAL_RULES, neighbour: true, merchant: false, raiders });
  const still: ConfigLayer = {
    population: { food: { depotMeals: false }, clothingGood: 'bricks', constructHouses: false },
    production: { storesSpoil: false, construction: false },
    logistics: { constructDepots: false },
    outcome: { defeat: false },
    trade: { constructHouses: false, founding: { buildTicks: 1 } },
    territory: { hqRadius: 9, construct: false, guardMeals: false },
    military: { construct: false, meals: false },
    rivals: {
      handsPercent: 0,
      mealDays: 100_000,
      heatPerHead: 0,
      clothing: { good: '' },
      goals: [
        { goods: ['cloth'], perTen: 0, least: 200, weight: 100 },
        { goods: ['bread'], perTen: 0, least: 0, weight: 1 },
        { goods: ['weapons'], perTen: 0, least: 0, weight: 1 },
      ],
      wares: [],
      soldiers: { carry: 8 },
      war: { fromYear: 1 },
      demandLeast: 12,
      ...settings,
    },
  };
  const { sim } = createGameSim(5, [], [mapConfig(NORMAL_MAP), rules, FOUND_AT_START, still]);
  return new SimConsole(sim, { seed: 5 });
}

/** They have come. `men`: soldiers of theirs, at home. */
function start(men = 0, settings: ConfigLayer = {}, raiders?: 'year3'): { c: SimConsole; hq: Tile } {
  const c = fresh(settings, raiders);
  ask(c, 'step 10; neighbours-come');
  until(c, () => !!town(c), 4);
  const [hq] = ask(c, 'depots') as Tile[];
  ask(c, `add-stock cloth -${mine(c, 'cloth')}; neighbours-stock bread 100; milestone military; step`);
  if (men > 0) arm(c, men);
  return { c, hq: hq! };
}
const home = (c: SimConsole) => {
  const b = town(c).buildings[0]!;
  return b.row * c.sim.stateOf<RivalsState>('rivals').width + b.col;
};
function arm(c: SimConsole, men: number): void {
  town(c).people = Math.max(town(c).people, men * 5);
  town(c).arms = {
    garrisons: [{ tile: home(c), hits: new Array<number>(men).fill(0) }],
    armies: [],
    sieges: [],
    nextId: 0,
    trained: 0,
  };
}
/** The player refused them a good: they may come for it. */
function refused(c: SimConsole, good = 'cloth'): void {
  const until = today(c) + 32;
  const asked = { kind: 'goods' as const, good, amount: 12, resource: '', until };
  town(c).dealings = { next: until, asked: 1, short: [], refused: asked, closed: until };
}
/** A depot beyond the headquarters' land with a tower of the player's beside it. */
function outpost(c: SimConsole, hq: Tile, type: 'tower' | 'watchtower', men = 0): Tile {
  const spot = (kind: string, near: Tile, far: number) =>
    ask(c, `build-spot ${kind} ${near.col} ${near.row} ${far}`) as Tile;
  const first = spot('building:guard-tower', { col: hq.col + 6, row: hq.row }, 3);
  ask(c, `guard-tower ${first.col} ${first.row}; step 30`);
  const depot = spot('depot', { col: hq.col + 10, row: hq.row }, 4);
  ask(c, `depot ${depot.col} ${depot.row}; step 30`);
  const kind = type === 'tower' ? 'guard-tower' : 'watchtower';
  const at = spot(`building:${kind}`, { col: hq.col + 15, row: hq.row }, 4);
  ask(c, `${kind} ${at.col} ${at.row}; step 30`);
  if (men > 0) station(c, men);
  return at;
}
/** Soldiers in the player's newest barracks or watchtower. */
function station(c: SimConsole, men: number): void {
  const s = c.sim.stateOf<MilitaryState>('military');
  const post = s.posts.length - 1;
  s.posts[post]!.wanted = men;
  for (let k = 0; k < men; k++)
    s.soldiers.push({ id: s.nextId++, post, clothed: 0, fed: 1, hungryDays: 0, hits: 0, heal: 0 });
  ask(c, 'step 30');
}

describe('soldiers of the neighbours', () => {
  it('are people of theirs with a weapon each: few in peace, one in five once they were refused', () => {
    const { c } = start();
    town(c).people = 30;
    ask(c, `neighbours-stock weapons 10; step ${10 * DAY}`);
    // No tower to stand in, no reason to arm.
    expect(soldiers(c)).toBe(0);
    refused(c);
    ask(c, `step ${30 * DAY}`);
    expect(town(c).people).toBe(30);
    expect([soldiers(c), theirs(c, 'weapons')]).toEqual([6, 4]);
    expect(seen(c).town!.buildings[0]!.soldiers).toEqual([0, 0, 0, 0, 0, 0]);
  });
});

describe('a war', () => {
  it('follows a refusal: they rob the store that holds it when no place gives it', () => {
    const { c } = start(5);
    refused(c);
    ask(c, 'add-stock cloth 30');
    until(c, () => news(c).length > 0, 20);
    expect(news(c)[0]).toMatchObject({
      kind: 'robbed',
      war: { place: 'depot', dead: 0, killed: 0, goods: [{ good: 'cloth', amount: 24 }] },
    });
    until(c, () => !seen(c).town!.armies, 5);
    expect([mine(c, 'cloth'), theirs(c, 'cloth')]).toEqual([6, 24]);
    // Two went hungry for nothing: they ate on the way, and brought back the rest.
    expect(theirs(c, 'bread')).toBeLessThan(100);
    expect(theirs(c, 'bread')).toBeGreaterThan(94);
    // It is settled, and quiet for a year. They won, so trade stays closed for a season.
    const trading = () => seen(c).news.filter((n) => n.kind === 'trading');
    const over = news(c)[0]!.day;
    expect(closed(c)).toBe(true);
    until(c, () => !closed(c), 10);
    expect(today(c)).toBe(over + 8);
    expect(trading()).toMatchObject([{ day: over + 8 }]);
    ask(c, `add-stock cloth 30; step ${20 * DAY}`);
    expect(trading()).toHaveLength(1);
    expect(news(c)).toHaveLength(1);
  });

  it('never comes without a cause, before its year, or when the place has as many defenders', () => {
    const { c } = start(5);
    ask(c, `add-stock cloth 11; step ${20 * DAY}`);
    expect(news(c)).toEqual([]);
    const early = start(5, { war: { fromYear: 4 } }).c;
    refused(early);
    ask(early, `add-stock cloth 30; step ${20 * DAY}`);
    expect(town(early).arms!.war).toBeUndefined();
    const { c: held, hq } = start(5);
    refused(held);
    const at = ask(held, `build-spot building:barracks ${hq.col} ${hq.row} 6`) as Tile;
    ask(held, `barracks ${at.col} ${at.row}; step`);
    station(held, 3);
    ask(held, `add-stock cloth 30; step ${20 * DAY}`);
    expect(news(held)).toEqual([]);
  });

  /** A tower of the player's over woods they were asked to leave alone. */
  function overWoods(type: 'tower' | 'watchtower', men: number, held = 0, raiders?: 'year3') {
    const { c, hq } = start(men, {}, raiders);
    const at = outpost(c, hq, type, held);
    refused(c, 'logs');
    Object.assign(town(c).dealings!.refused!, { kind: 'stop', resource: 'forest' });
    return { c, at };
  }

  it('takes a tower for what its land gives: the land is theirs, and what stood on it falls to ruin', () => {
    const { c, at } = overWoods('tower', 5);
    until(c, () => news(c).length > 0, 20);
    expect(news(c)[0]).toMatchObject({ kind: 'lost', war: { place: 'guard-tower', dead: 0, killed: 0 } });
    ask(c, 'step 10');
    expect(owner(c, at)).toBe(2);
    expect(seen(c).town!.buildings.find((b) => b.col === at.col && b.row === at.row)).toMatchObject({
      type: 'guard-tower',
      built: 100,
      soldiers: [0, 0],
    });
    expect((c.sim.snapshot().modules['territory'] as TerritorySnapshot).towers).toHaveLength(1);
    expect(town(c).arms!.war).toBeUndefined();
  });

  it('is fought at a watchtower: whoever defends it stops the clock, and it holds or falls with them', () => {
    const shut: (true | undefined)[] = [];
    const outcomes = [5, 14].map((men) => {
      const { c, at } = overWoods('watchtower', men, 2);
      const people = town(c).people;
      if (men === 5) {
        // More come than defend it when they set out: the rest are there before them.
        until(c, () => !!seen(c).town!.armies, 40);
        station(c, 2);
      }
      until(c, () => news(c).length > 0, 40);
      const [n] = news(c);
      ask(c, 'step 10');
      shut.push(closed(c));
      expect(people - town(c).people).toBe(n!.war!.dead);
      // Nothing from nothing: a fallen soldier of theirs takes their weapon along, one of the player's leaves it.
      until(c, () => !seen(c).town!.armies, 6);
      ask(c, `step ${DAY}`);
      expect(theirs(c, 'weapons') + soldiers(c)).toBe(men - n!.war!.dead + n!.war!.killed);
      expect(army(c).soldiers).toBe((men === 5 ? 4 : 2) - n!.war!.killed);
      expect(owner(c, at)).toBe(n!.kind === 'lost' ? 2 : 1);
      return n!;
    });
    expect(outcomes.map((n) => n.kind)).toEqual(['held', 'lost']);
    // Beaten, they trade again at once. After a place they took, not for a season.
    expect(shut).toEqual([undefined, true]);
    expect(outcomes[1]!.war!.killed).toBeGreaterThan(0);
  });

  it('is no attack on them where their army falls: whoever is left turns to no raiders', () => {
    const { c } = overWoods('watchtower', 5, 2, 'year3');
    until(c, () => town(c).arms!.armies.length > 0, 40);
    // More come than defend it when they set out: the rest are there before them.
    station(c, 2);
    until(c, () => news(c).length > 0, 40);
    expect(news(c)[0]!.war!.dead).toBeGreaterThan(0);
    town(c).people = 5;
    ask(c, `step ${2 * DAY}`);
    expect(seen(c).news.at(-1)!.kind).toBe('left');
    expect(c.sim.stateOf<RaidersState>('raiders').outlaws).toBeUndefined();
  });

  it('takes a trading post with what they can carry; its people lose their homes', () => {
    const { c, hq } = start(5);
    ask(c, 'milestone rank-hamlet; step');
    const house = ask(c, `build-spot building:trade-house ${hq.col + 3} ${hq.row} 6`) as Tile;
    ask(c, `trade-house ${house.col} ${house.row}`);
    for (const g of ['planks 30', 'stone 12', 'bricks 6', 'wooden-tools 6', 'bread 60', 'firewood 20'])
      ask(c, `add-stock ${g}`);
    ask(c, `step ${2 * DAY}`);
    const near = { col: hq.col + 30, row: hq.row };
    const at = ask(c, `build-spot depot:trading-post ${near.col} ${near.row} 12`) as Tile;
    ask(c, `found-post 0 ${at.col} ${at.row}`);
    const depots = () => ask(c, 'depots') as (Tile & { network: number })[];
    until(c, () => depots().length > 1, 12);
    ask(c, `add-stock cloth 40 ${depots()[1]!.network}; step`);
    refused(c);
    until(c, () => news(c).length > 0, 20);
    expect(news(c)[0]).toMatchObject({ kind: 'lost', war: { place: 'trading-post' } });
    // What they came for first, then the rest of what three can carry.
    const goods = news(c)[0]!.war!.goods!;
    expect(goods[0]).toEqual({ good: 'cloth', amount: 12 });
    expect(goods.reduce((n, g) => n + g.amount, 0)).toBe(24);
    ask(c, 'step 10');
    expect(depots()).toHaveLength(1);
    expect((c.sim.snapshot().modules['trade'] as TradeSnapshot).houses).toHaveLength(1);
    expect(owner(c, at)).toBe(2);
    until(c, () => !seen(c).town!.armies, 5);
    expect([mine(c, 'cloth'), theirs(c, 'cloth')]).toEqual([0, 12]);
  }, 30_000);

  it('goes on beside raiders: soldiers fight both, and what follows is the same from a save', () => {
    const { c, at } = overWoods('watchtower', 14, 4, 'year3');
    ask(c, 'raid');
    const band = () => (c.sim.snapshot().modules['raiders'] as RaidersSnapshot).band;
    until(c, () => !!band() || news(c).length > 0, 20);
    until(c, () => !!seen(c).town!.armies || news(c).length > 0, 40);
    const again = fresh({}, 'year3');
    again.sim.loadState(JSON.parse(JSON.stringify(c.sim.saveState(SNAPSHOT_CLASSES))), SNAPSHOT_CLASSES);
    for (const x of [c, again]) ask(x, `step ${4 * DAY}`);
    expect(again.sim.hash()).toBe(c.sim.hash());
    expect(news(c).length).toBeGreaterThan(0);
    expect([1, 2]).toContain(owner(c, at));
  });
});

describe('an attack by the player', () => {
  /** A tower of theirs with `held` soldiers, and `men` soldiers of the player's in a barracks. */
  function ready(men: number, held: number, atHome = 0) {
    const { c, hq } = start(atHome);
    const { services } = c.sim as unknown as { services: Map<string, LandService> };
    const at = ask(c, `build-spot building:barracks ${hq.col} ${hq.row} 6`) as Tile;
    ask(c, `barracks ${at.col} ${at.row}; step`);
    station(c, men);
    const world = services.get('world') as unknown as WorldService;
    const base = town(c).buildings[0]!;
    // On the edge of their land that faces the player.
    const dx = Math.sign(hq.col - base.col);
    let spot: Tile | null = null;
    for (let k = 10; k > 4 && !spot; k--)
      for (let dy = -6; dy <= 6 && !spot; dy++) {
        const t = { col: base.col + dx * k, row: base.row + dy };
        if (world.othersCanBuild(t.col, t.row, 'building', 'guard-tower') === null) spot = t;
      }
    world.occupy(spot!.col, spot!.row);
    const { width } = c.sim.stateOf<RivalsState>('rivals');
    town(c).buildings.push({
      type: 'guard-tower',
      ...spot!,
      toBuild: 0,
      staff: 0,
      work: 0,
      part: 0,
      idle: 0,
    });
    services.get('land')!.stake(2, spot!.col, spot!.row, 9);
    const tile = spot!.row * width + spot!.col;
    if (held > 0) {
      if (atHome === 0) arm(c, 0);
      town(c).arms!.garrisons.push({ tile, hits: new Array<number>(held).fill(0) });
    }
    const ids = army(c).men.map((x) => x.id);
    return { c, hq, tower: spot!, ids, go: `attack-neighbours ${spot!.col} ${spot!.row} ${ids.join(' ')}` };
  }

  it('ends trade at once, and wins a watchtower with those who took it', () => {
    const { c, tower, go, ids } = ready(4, 0);
    ask(c, `${go}; step`);
    expect(closed(c)).toBe(true);
    until(c, () => news(c).length > 0, 12);
    expect(news(c)[0]).toMatchObject({ kind: 'won', war: { dead: 0, killed: 0 } });
    ask(c, 'step 30');
    expect(owner(c, tower)).toBe(1);
    const post = army(c).posts.find((p) => p.type === 'watchtower')!;
    expect(post).toMatchObject({ ...tower, built: true, soldiers: 4, holding: true });
    expect(army(c).men.map((x) => x.id)).toEqual(ids);
    expect(town(c).buildings.some((b) => b.col === tower.col && b.row === tower.row)).toBe(false);
    // A year without a fight, and it is over.
    ask(c, `step ${31 * DAY}`);
    expect(closed(c)).toBe(true);
    ask(c, `step ${2 * DAY}`);
    expect(closed(c)).toBeUndefined();
  });

  it('is fought off by enough of them, with help from their home; passing by is no attack', () => {
    const { c, tower, go, ids } = ready(2, 1, 8);
    const people = town(c).people;
    ask(c, `move-soldiers ${tower.col} ${tower.row} ${ids.join(' ')}; step ${3 * DAY}`);
    expect(town(c).arms!.war).toBeUndefined();
    expect(army(c).soldiers).toBe(2);
    ask(c, go);
    until(c, () => news(c).length > 0, 12);
    expect(news(c)[0]).toMatchObject({ kind: 'stood', war: { killed: 2 } });
    expect(army(c).soldiers).toBe(0);
    expect(people - town(c).people).toBe(news(c)[0]!.war!.dead);
    // They have the weapons of the fallen.
    ask(c, 'step 20');
    expect(theirs(c, 'weapons')).toBe(2);
    // And come for something of the player's, with no quiet year in between.
    expect(town(c).arms!.quiet).toBeUndefined();
  });

  it('is answered: they take their tower back', () => {
    const { c, tower, go } = ready(3, 0, 7);
    // Everyone at home stays there: nobody comes to help this time.
    town(c).arms!.garrisons[0]!.hits = [0, 0];
    ask(c, go);
    until(c, () => news(c).length > 0, 12);
    town(c).arms!.garrisons.find((g) => g.tile === home(c))!.hits = new Array<number>(14).fill(0);
    until(c, () => news(c).length > 1, 20);
    expect(news(c)[1]).toMatchObject({ kind: 'lost', war: { place: 'watchtower', killed: 3 } });
    ask(c, 'step 10');
    expect(owner(c, tower)).toBe(2);
    expect(town(c).arms!.war).toBeUndefined();
    // They won, so trade opens a season later.
    expect(closed(c)).toBe(true);
    until(c, () => !closed(c), 10);
  });

  it('goes on the same from a save on the march and in the fight, and ends when they leave', () => {
    const { c, go } = ready(4, 2, 6);
    const copy = () => {
      const again = fresh();
      again.sim.loadState(JSON.parse(JSON.stringify(c.sim.saveState(SNAPSHOT_CLASSES))), SNAPSHOT_CLASSES);
      expect(again.sim.hash()).toBe(c.sim.hash());
      return again;
    };
    ask(c, `${go}; step 200`);
    const march = copy();
    until(c, () => seen(c).town!.buildings.some((b) => b.fighting), 12);
    ask(c, 'step 7');
    const fight = copy();
    const end = c.sim.tick + 3 * DAY;
    for (const x of [c, march, fight]) ask(x, `step ${end - x.sim.tick}`);
    expect([march.sim.hash(), fight.sim.hash()]).toEqual([c.sim.hash(), c.sim.hash()]);
    // Everyone gone in the middle of it.
    town(march).people = 1;
    ask(march, `step ${2 * DAY}`);
    expect(seen(march).town).toBeUndefined();
    expect(army(march).men.every((x) => !x.fighting)).toBe(true);
  });
});

describe('an attack on their home', () => {
  /** `men` soldiers of the player's right by it, `atHome` of theirs in it, in a town of 20 unless told otherwise. */
  function ready(men: number, atHome: number, settings: ConfigLayer = {}, raiders?: 'year3') {
    const { c, hq } = start(atHome, settings, raiders);
    const at = ask(c, `build-spot building:barracks ${hq.col} ${hq.row} 6`) as Tile;
    ask(c, `barracks ${at.col} ${at.row}; step`);
    station(c, men);
    const base = town(c).buildings[0]!;
    const ids = army(c).men.map((x) => x.id);
    return {
      c,
      base: { col: base.col, row: base.row },
      go: `attack-neighbours ${base.col} ${base.row} ${ids.join(' ')}`,
    };
  }
  const raidersOf = (c: SimConsole) => c.sim.stateOf<RaidersState>('raiders');

  it('meets the people of the town: two soldiers fail, and the town goes on', () => {
    const { c, go } = ready(2, 0);
    ask(c, `${go}; step`);
    expect(closed(c)).toBe(true);
    until(c, () => news(c).length > 0, 12);
    const [n] = news(c);
    expect(n).toMatchObject({ kind: 'stood', war: { place: 'hq', killed: 2 } });
    expect(town(c).people).toBe(20 - n!.war!.dead);
    // The weapons of the fallen are theirs now. The people have none and are no soldiers.
    ask(c, 'step 20');
    expect(theirs(c, 'weapons') + soldiers(c)).toBe(2);
    expect(town(c).arms!.sieges).toEqual([]);
  });

  it('ends the town once it is held for a day: the player has the place and what they can carry', () => {
    const cloth = { good: 'cloth', value: 3, sells: false, buys: true, extra: 0 };
    const { c, base, go } = ready(8, 0, { wares: [cloth] });
    ask(c, 'neighbours-stock cloth 5');
    ask(c, `${go}; step`);
    until(c, () => town(c).arms!.sieges[0]!.held > 0, 14);
    ask(c, 'step 500');
    expect(town(c)).not.toBeNull();
    until(c, () => news(c).length > 0, 1);
    const [n] = news(c);
    expect(n).toMatchObject({ kind: 'won', ...base, war: { place: 'hq' } });
    // The best first, as much as they have hands for.
    expect(n!.war!.goods![0]).toEqual({ good: 'cloth', amount: 5 });
    const { soldiers: left, posts } = army(c);
    expect(left).toBe(8 - n!.war!.killed);
    expect(n!.war!.goods!.reduce((k, g) => k + g.amount, 0)).toBeLessThanOrEqual(left * 8);
    expect(seen(c).town).toBeUndefined();
    expect(posts.find((p) => p.type === 'watchtower')).toMatchObject({ ...base, built: true, holding: true });
    expect(owner(c, base)).toBe(1);
    ask(c, `step ${3 * DAY}`);
    expect(army(c).men.every((x) => !x.fighting)).toBe(true);
    // Without raiders in the game nobody turns to it, and the land lies empty for two years at least.
    expect(raidersOf(c).camp).toBeNull();
    const { day } = c.sim.stateOf<RivalsState>('rivals');
    expect(day).toBeGreaterThanOrEqual(n!.day + 64);
    expect(day).toBeLessThan(n!.day + 96);
  });

  it('is fought by their soldiers to the last, with those from their towers, before the people', () => {
    const { c, go } = ready(22, 4);
    const { width } = c.sim.stateOf<RivalsState>('rivals');
    const base = town(c).buildings[0]!;
    const spot = ask(c, `build-spot building:guard-tower ${base.col} ${base.row} 14`) as Tile | null;
    const tower = spot ?? { col: base.col + 6, row: base.row };
    town(c).buildings.push({
      type: 'guard-tower',
      ...tower,
      toBuild: 0,
      staff: 0,
      work: 0,
      part: 0,
      idle: 0,
    });
    town(c).arms!.garrisons.push({ tile: tower.row * width + tower.col, hits: [0, 0] });
    const people = town(c).people;
    ask(c, `${go}; step`);
    until(c, () => !!town(c).arms!.sieges[0]?.folk, 14);
    // Whoever stands in the tower is on the way: one, as every dawn.
    expect(town(c).arms!.armies.map((x) => [x.state, x.hits.length])).toEqual([[4, 1]]);
    expect(seen(c).town!.buildings[0]!.fighting).toBeDefined();
    until(c, () => news(c).length > 0, 6);
    const [n] = news(c);
    expect(n!.kind).toBe('won');
    // All six soldiers, and more than half of those who stood up for it.
    expect(n!.war!.dead).toBeGreaterThanOrEqual(6 + Math.ceil(Math.floor((people - 6) / 4) / 2));
  });

  it('drives the rest to the raiders, whatever the year, and bands are bigger until those fell', () => {
    const { c, go } = ready(8, 0, {}, 'year3');
    raidersOf(c).next = 1000;
    ask(c, `${go}; step`);
    until(c, () => news(c).length > 0, 14);
    ask(c, 'step');
    const s = raidersOf(c);
    const joined = s.outlaws!.people;
    expect(joined).toBe(3);
    until(c, () => !!raidersOf(c).camp, 10);
    // A camp from when they had one already is joined all the same.
    const size = (raiders: SimConsole) =>
      (raiders.sim.snapshot().modules['raiders'] as RaidersSnapshot).camp!.raiders;
    const before = size(c);
    delete raidersOf(c).outlaws;
    ask(c, 'step');
    expect(before - size(c)).toBe(3);
  });

  it('that kills too many of them ends the same way, and new people come in the end', () => {
    const { c, go } = ready(2, 0, {}, 'year3');
    ask(c, `${go}; step`);
    town(c).people = 5;
    ask(c, `step ${2 * DAY}`);
    expect(seen(c).news.at(-1)!.kind).toBe('left');
    expect(raidersOf(c).outlaws).toMatchObject({ people: 3 });
    c.sim.stateOf<RivalsState>('rivals').day = today(c) + 1;
    until(c, () => !!seen(c).town, 6);
    expect(town(c).arms).toBeUndefined();
    expect(closed(c)).toBeUndefined();
  });

  it('goes on the same from a save in the fight and after the fall', () => {
    const { c, go } = ready(8, 2, {}, 'year3');
    const copy = () => {
      const again = fresh({}, 'year3');
      again.sim.loadState(JSON.parse(JSON.stringify(c.sim.saveState(SNAPSHOT_CLASSES))), SNAPSHOT_CLASSES);
      expect(again.sim.hash()).toBe(c.sim.hash());
      return again;
    };
    ask(c, `${go}; step`);
    until(c, () => !!town(c).arms!.sieges[0]?.folk?.fight, 14);
    const fight = copy();
    until(c, () => news(c).length > 0, 14);
    ask(c, 'step');
    const after = copy();
    const end = c.sim.tick + 3 * DAY;
    for (const x of [c, fight, after]) ask(x, `step ${end - x.sim.tick}`);
    expect([fight.sim.hash(), after.sim.hash()]).toEqual([c.sim.hash(), c.sim.hash()]);
  });

  it('sends none of its soldiers home in the middle of it', () => {
    // Nobody falls: the fight goes on past dawn.
    const { c, go } = ready(8, 3, { soldiers: { wounds: 1000, strengthHome: 1 } });
    ask(c, `${go}; step`);
    until(c, () => !!town(c).arms!.sieges[0]?.folk, 14);
    ask(c, `step ${DAY - (c.sim.tick % DAY) - 2}`);
    expect(town(c).arms!.garrisons[0]!.fight).toBeDefined();
    const had = soldiers(c);
    expect(had).toBeGreaterThan(0);
    // Too few people for so many soldiers.
    town(c).people = had * 5 - 1;
    ask(c, 'step 3');
    expect(theirs(c, 'weapons')).toBe(0);
  });

  it('ends where nobody is left in the house, in a save from before too', () => {
    const { c, go } = ready(8, 1);
    ask(c, `${go}; step`);
    until(c, () => !!town(c).arms!.sieges[0]?.folk, 14);
    town(c).arms!.sieges[0]!.folk = { hits: [] };
    town(c).arms!.garrisons.find((g) => g.tile === home(c))!.hits = [];
    until(c, () => news(c).length > 0, 2);
    expect(news(c)[0]).toMatchObject({ kind: 'won', war: { place: 'hq' } });
  });

  it('leaves the word of raiders for its time, if those driven out find no place', () => {
    const { c, go } = ready(8, 0, {}, 'year3');
    const r = () => c.sim.snapshot().modules['raiders'] as RaidersSnapshot;
    ask(c, `${go}; step`);
    until(c, () => news(c).length > 0, 14);
    ask(c, 'step');
    expect(r()).toMatchObject({ warned: true, news: [] });
    delete raidersOf(c).outlaws;
    expect(r().warned).toBe(false);
    until(c, () => r().news.length > 0, 64);
    expect(r().news.map((n) => n.kind)).toEqual(['warned']);
  });

  it('that empties the town makes raiders in a war they began too, walked off or not, but defence does not', () => {
    const theirWar = (men: number) => {
      const g = ready(men, 0, {}, 'year3');
      const day = today(g.c);
      town(g.c).arms = {
        ...{ garrisons: [], armies: [], sieges: [], nextId: 0, trained: 0 },
        war: { byPlayer: 0, since: day, last: day, lost: [] },
      };
      return g;
    };
    /** The town dies out, and who of it turned raider. */
    const after = (c: SimConsole) => {
      town(c).people = 5;
      ask(c, `step ${2 * DAY}`);
      expect(seen(c).news.at(-1)!.kind).toBe('left');
      return raidersOf(c).outlaws?.people;
    };
    const fought = () => {
      const { c, go } = theirWar(4);
      ask(c, `${go}; step`);
      expect(town(c).arms!.war!.byPlayer).toBe(0);
      until(c, () => (town(c).arms!.sieges[0]?.dead ?? 0) > 0, 14);
      return c;
    };
    expect(after(fought())).toBe(3);
    // The soldiers walk off, and the war ends, before the town does.
    const gone = fought();
    const { col, row } = army(gone).posts.find((p) => p.type === 'barracks')!;
    ask(
      gone,
      `move-soldiers ${col} ${row} ${army(gone)
        .men.map((m) => m.id)
        .join(' ')}; step`,
    );
    until(gone, () => town(gone).arms!.sieges.length === 0, 3);
    delete town(gone).arms!.war;
    const late = JSON.parse(JSON.stringify(gone.sim.saveState(SNAPSHOT_CLASSES))) as never;
    expect(after(gone)).toBe(3);
    // Long after it, they just leave.
    const again = fresh({}, 'year3');
    again.sim.loadState(late, SNAPSHOT_CLASSES);
    town(again).arms!.slain! -= 40;
    expect(after(again)).toBeUndefined();
    // Nobody went for a building of theirs.
    const { c } = theirWar(2);
    expect(after(c)).toBeUndefined();
  }, 60_000);
});
