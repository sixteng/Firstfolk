import type { ErasConfig } from '@game/eras';
import type { HistorySnapshot } from '@game/history';
import type { RivalsConfig, RivalsSnapshot, RivalsState } from '@game/rivals';
import type { ConfigLayer } from '@game/sim';
import type { TerritorySnapshot } from '@game/territory';
import { POPULATION_DEFAULTS } from '@game/population';
import type { PartnerSnapshot, TradeSnapshot, TradeState } from '@game/trade';
import { describe, expect, it } from 'vitest';
import { SimConsole } from '../console/simConsole';
import { baseGameMods, createGameSim, FOUND_AT_START } from './createGameSim';
import { mapConfig, NORMAL_MAP, NORMAL_RULES, rulesConfig } from './mapSettings';

const DAY = 600;
type Tile = { col: number; row: number };

function ask(c: SimConsole, line: string): unknown {
  const r = c.exec(line);
  if (!r.ok) throw new Error(`${line}: ${r.text}`);
  return r.value;
}
function fresh(settings: ConfigLayer = {}): SimConsole {
  const rules = rulesConfig({ ...NORMAL_RULES, neighbour: true, merchant: false, raiders: 'off' });
  // Nobody eats or wears anything, so that every unit can be counted.
  const still = {
    trade: { constructHouses: false },
    population: { food: { depotMeals: false } },
    production: { storesSpoil: false },
    // Demands have tests of their own.
    rivals: { demandLeast: 1_000_000, demandMost: 1_000_000 },
  };
  const { sim } = createGameSim(5, [], [mapConfig(NORMAL_MAP), rules, FOUND_AT_START, still, settings]);
  return new SimConsole(sim, { seed: 5 });
}
const trade = (c: SimConsole) => c.sim.snapshot().modules['trade'] as TradeSnapshot;
const them = (c: SimConsole): PartnerSnapshot => trade(c).partners![0]!;
const town = (c: SimConsole) => c.sim.stateOf<RivalsState>('rivals').town!;
const goods = (c: SimConsole) => (ask(c, 'neighbours') as { goods: Record<string, number> }).goods;
const caravans = (c: SimConsole) =>
  (ask(c, 'trade-caravans') as { state: string; good: string | null; amount: number }[]).filter(
    (x) => x.state !== 'idle',
  );
const stock = (c: SimConsole, good: string) =>
  (ask(c, 'stock') as { good: string; stock: number }[]).find((x) => x.good === good)?.stock ?? 0;
const news = (c: SimConsole) => trade(c).news ?? [];

/** Sets their stores, so a test knows what they have. */
function give(c: SimConsole, amounts: Record<string, number>): void {
  for (const [good, n] of Object.entries(amounts)) ask(c, `neighbours-stock ${good} ${n}`);
  ask(c, 'step 1');
}

/** Everything there is of a good on the player's side: stores, ground, trade houses and caravans. */
function all(c: SimConsole, good: string): number {
  const piles = ask(c, 'piles') as { good: string; units: number }[];
  const s = c.sim.stateOf<TradeState>('trade');
  const g = s.goods.indexOf(good);
  let n = stock(c, good);
  for (const p of piles) if (p.good === good) n += p.units;
  s.oGood.forEach((x, o) => (n += x === g ? s.oGathered[o]! : 0));
  for (const x of caravans(c)) if (x.good === good) n += x.amount;
  for (const t of s.abroad?.trips ?? []) if (t.got > 0 && t.pay === good) n += t.give - t.took;
  return n;
}

/**
 * A town with a trading post beside its headquarters, and neighbours whose
 * people stand still: nobody works, eats or leaves, so only trade moves goods.
 */
function start(settings: ConfigLayer = {}): SimConsole {
  const idle = { rivals: { handsPercent: 0, mealDays: 100_000, heatPerHead: 0, clothing: { good: '' } } };
  const c = fresh({ ...idle, ...settings });
  ask(c, 'step 10; milestone rank-hamlet; step');
  const hq = (c.sim.snapshot().modules['territory'] as TerritorySnapshot).claims[0]!;
  const at = ask(c, `build-spot building:trade-house ${hq.col + 3} ${hq.row} 6`) as Tile;
  ask(c, `trade-house ${at.col} ${at.row}; add-stock planks 60; add-stock stone 10`);
  ask(c, 'step 5');
  until(c, () => (trade(c).houses[0]?.caravans ?? 0) > 0);
  ask(c, 'neighbours-come');
  for (let t = 0; t < 4 * DAY && !town(c); t += 50) ask(c, 'step 50');
  // 20 people: they want 50 food, 20 stone, 6 tools. Here they have 30 stone to spare and no food.
  give(c, { stone: 50, bread: 0, fish: 0, tools: 0, 'wooden-tools': 0, planks: 26, cloth: 0 });
  ask(c, 'add-stock bread 80; add-stock tools 30; step 5');
  return c;
}
function until(c: SimConsole, done: () => boolean, days = 12): void {
  for (let t = 0; t < days * DAY; t += 10) {
    if (done()) return;
    ask(c, 'step 10');
  }
  throw new Error('never happened');
}

describe('trade with the neighbours', () => {
  it('shows what they sell and want and what a load costs, but not how much they have', () => {
    const c = start();
    expect(them(c).sells).toEqual(['stone']);
    expect(them(c).wants).toEqual(expect.arrayContaining(['bread', 'tools', 'cloth', 'weapons']));
    expect(them(c).wants).not.toContain('planks');
    // They have no bread at all, so they pay its full worth: stone is worth two.
    const rate = (pay: string) => them(c).rates.find((r) => r.sell === 'stone' && r.pay === pay);
    expect(rate('bread')).toMatchObject({ get: 3, give: 6 });
    give(c, { bread: 25 });
    expect(rate('bread')).toMatchObject({ get: 2, give: 5 });
    give(c, { bread: 49 });
    expect(rate('bread')).toMatchObject({ get: 2, give: 6 });
    give(c, { bread: 50 });
    expect(rate('bread')).toBeUndefined();
    expect(JSON.stringify(them(c))).not.toMatch(/amount|stock|leaning|percent/);
  });

  it('sends the payment by caravan and brings the goods home on the same trip', () => {
    const c = start();
    const [bread, stone] = [all(c, 'bread'), all(c, 'stone')];
    ask(c, 'barter 0 stone bread 2');
    until(c, () => caravans(c).some((x) => x.good === 'bread'));
    expect(caravans(c)).toMatchObject([{ state: 'out', good: 'bread', amount: 6 }]);
    until(c, () => caravans(c).some((x) => x.good === 'stone'));
    expect([goods(c)['bread'], goods(c)['stone']]).toEqual([6, 47]);
    until(c, () => them(c).orders.length === 0 && caravans(c).length === 0);
    ask(c, `step ${DAY}`);
    const got = 50 - goods(c)['stone']!;
    const gave = goods(c)['bread']!;
    expect(stock(c, 'stone')).toBe(stone + got);
    expect(stock(c, 'bread')).toBe(bread - gave);
    expect(news(c).map((n) => n.kind)).toEqual(['home', 'home']);
    expect(news(c).reduce((n, x) => n + x.got, 0)).toBe(got);
    // They remember it, and the statistics have it as trade.
    const sum = (key: 'got' | 'gave', good: string) =>
      (town(c).traded ?? []).reduce((n, x) => n + (x.good === good ? x[key] : 0), 0);
    expect([sum('got', 'bread'), sum('gave', 'stone')]).toEqual([gave, got]);
    ask(c, `step ${DAY}`);
    const { days } = ask(c, 'daily-stats') as HistorySnapshot;
    const total = (way: 'tradeIn' | 'tradeOut', good: string) =>
      days.reduce((n, d) => n + (Object.values(d.networks)[0]?.[way][good] ?? 0), 0);
    expect([total('tradeIn', 'stone'), total('tradeOut', 'bread')]).toEqual([got, gave]);
  }, 30_000);

  it('takes payment only from above Keep', () => {
    const c = start();
    const network = trade(c).houses[0]!.network;
    ask(
      c,
      `add-stock bread ${40 - stock(c, 'bread')}; line bread 34 200 ${network} to-nothing; barter 0 stone bread -1`,
    );
    ask(c, `step ${8 * DAY}`);
    expect(all(c, 'bread')).toBe(34);
    expect(them(c).orders).toMatchObject([{ left: -1 }]);
  }, 30_000);

  it('stops buying when they have enough, and what waited goes back', () => {
    const c = start();
    const bread = stock(c, 'bread');
    ask(c, 'barter 0 stone bread -1');
    until(c, () => (ask(c, 'trade-orders') as { gathered: number }[]).some((o) => o.gathered > 0));
    give(c, { bread: 60 });
    ask(c, `step ${2 * DAY}`);
    expect(ask(c, 'trade-orders')).toEqual([]);
    expect(caravans(c)).toEqual([]);
    expect(stock(c, 'bread')).toBe(bread);
    // Hungry again: the order still stands.
    give(c, { bread: 10 });
    until(c, () => caravans(c).length > 0);
  }, 30_000);

  it('says what each order waits for, and keeps it until it is stopped', () => {
    const c = start();
    const network = trade(c).houses[0]!.network;
    const wait = () => them(c).orders[0]?.wait;
    ask(c, `add-stock bread ${40 - stock(c, 'bread')}; line bread 38 200 ${network} to-nothing`);
    ask(c, 'barter 0 stone bread -1; step 30');
    // A load is 6 bread, and 2 are above Keep.
    expect(wait()).toEqual({ why: 'keep', short: 4 });
    ask(c, `line bread 0 200 ${network} to-nothing; step 30`);
    expect(wait()).toEqual({ why: 'carrier' });
    give(c, { bread: 60 });
    expect(wait()).toEqual({ why: 'unwanted' });
    give(c, { bread: 0, stone: 0 });
    expect(wait()).toEqual({ why: 'unsold' });
    // They shut their door: the payment goes back, the order stays, and goes on afterwards.
    give(c, { stone: 50 });
    until(
      c,
      () => caravans(c).length === 0 && (ask(c, 'trade-orders') as { gathered: number }[])[0]!.gathered > 0,
    );
    town(c).dealings = { next: 1_000, asked: 0, short: [], closed: Math.floor(c.sim.tick / DAY) + 3 };
    ask(c, 'step 120');
    expect(ask(c, 'trade-orders')).toEqual([]);
    expect(them(c)).toMatchObject({ closed: true, orders: [{ left: -1 }] });
    expect(wait()).toBeUndefined();
    until(c, () => !them(c).closed);
    until(c, () => caravans(c).length > 0);
    ask(c, 'barter 0 stone bread 0; step 1');
    expect(them(c).orders).toEqual([]);
  }, 30_000);

  it('brings the payment home when they have nothing left to give, or give less', () => {
    for (const left of [20, 21]) {
      const c = start();
      const [bread, stone] = [all(c, 'bread'), all(c, 'stone')];
      ask(c, 'barter 0 stone bread 1');
      until(c, () => caravans(c).length > 0);
      give(c, { stone: left });
      ask(c, 'barter 0 stone bread 0');
      until(c, () => caravans(c).length === 0);
      ask(c, `step ${DAY}`);
      const got = left - 20;
      expect(news(c)).toMatchObject([{ kind: 'home', got, gave: 2 * got }]);
      expect([stock(c, 'bread'), stock(c, 'stone')]).toEqual([bread - 2 * got, stone + got]);
    }
  }, 30_000);

  it('loses nothing when they leave while a caravan is on its way', () => {
    const c = start({ rivals: { mealDays: 100_000, handsPercent: 0, leastPeople: 6 } });
    ask(c, 'barter 0 stone bread -1; agree 0 stone tools 1');
    const [bread, tools, stone] = [all(c, 'bread'), all(c, 'tools'), all(c, 'stone')];
    until(c, () => caravans(c).length > 0);
    town(c).people = 1;
    ask(c, `step ${DAY}`);
    expect(town(c)).toBeNull();
    expect(trade(c).partners).toBeUndefined();
    until(c, () => caravans(c).length === 0);
    ask(c, `step ${DAY}`);
    expect([stock(c, 'bread'), stock(c, 'tools'), stock(c, 'stone')]).toEqual([bread, tools, stone]);
    expect(news(c)).toContainEqual(expect.objectContaining({ kind: 'ended', why: 'gone' }));
  }, 30_000);

  it('gives the payment back when the way is cut before it leaves', () => {
    const c = start();
    const bread = stock(c, 'bread');
    ask(c, 'barter 0 stone bread 3');
    until(c, () => (ask(c, 'trade-orders') as { gathered: number }[]).some((o) => o.gathered > 0));
    // Their home moves out of the world's reach: no way leads there any more.
    const home = town(c).buildings[0]!;
    const { col, row } = home;
    [home.col, home.row] = [0, 0];
    ask(c, `step ${2 * DAY}`);
    expect(caravans(c)).toEqual([]);
    expect(ask(c, 'trade-orders')).toEqual([]);
    expect(stock(c, 'bread')).toBe(bread);
    expect(them(c).orders).toMatchObject([{ left: 3, noWay: true }]);
    [home.col, home.row] = [col, row];
    until(c, () => caravans(c).length > 0);
    expect(them(c).orders).toMatchObject([{ noWay: false }]);
  }, 30_000);

  it('agrees on loads each season at a better price, never under what the goods are worth', () => {
    const c = start();
    give(c, { bread: 45 });
    const by = (list: 'rates' | 'terms') =>
      them(c)[list].find((r) => r.sell === 'stone' && r.pay === 'bread')!;
    expect(by('rates')).toMatchObject({ get: 2, give: 6 });
    expect(by('terms')).toMatchObject({ get: 2, give: 5 });
    const { wares } = baseGameMods()[0]!.config!['rivals'] as unknown as RivalsConfig;
    const value = (good: string) => wares.find((w) => w.good === good)!.value;
    for (let bread = 0; bread < 50; bread += 7) {
      give(c, { bread });
      for (const r of [...them(c).rates, ...them(c).terms]) {
        expect(r.give * value(r.pay)).toBeGreaterThanOrEqual(r.get * value(r.sell));
        expect(Math.max(r.give, r.get)).toBeLessThanOrEqual(6);
      }
    }
  });

  it('keeps an agreement season by season; the second one missed ends it, with none new for a year', () => {
    const c = start();
    ask(c, 'agree 0 stone bread 1; step');
    expect(them(c).agreements).toMatchObject([{ loads: 1, get: 3, give: 6, done: 0, missed: 0 }]);
    until(c, () => them(c).agreements[0]!.done === 1);
    // Kept: one load a season and no more.
    ask(c, `step ${8 * DAY}`);
    expect(them(c).agreements).toMatchObject([{ missed: 0 }]);
    expect(goods(c)['bread'] ?? 0).toBeLessThanOrEqual(12);
    // No bread any more.
    ask(c, `add-stock bread ${-stock(c, 'bread')}`);
    until(c, () => them(c).agreements.length === 0, 30);
    expect(news(c).filter((n) => n.kind !== 'home')).toMatchObject([
      { kind: 'missed' },
      { kind: 'ended', why: 'broken' },
    ]);
    expect(them(c)).toMatchObject({ sour: true, terms: [] });
    expect(them(c).rates.length).toBeGreaterThan(0);
    ask(c, 'agree 0 stone tools 1; step');
    expect(them(c).agreements).toEqual([]);
    ask(c, `step ${32 * DAY}`);
    expect(them(c).sour).toBe(false);
  }, 60_000);

  it('ends an agreement without blame when they cannot keep it', () => {
    const c = start();
    const bread = all(c, 'bread');
    ask(c, 'agree 0 stone bread 1; step');
    until(c, () => caravans(c).length > 0);
    // Under half of what they want in store.
    give(c, { stone: 9 });
    until(c, () => caravans(c).length === 0);
    ask(c, `step ${DAY}`);
    expect(news(c).map((n) => [n.kind, n.why])).toEqual([
      ['ended', 'lacked'],
      ['home', undefined],
    ]);
    expect(them(c).sour).toBe(false);
    expect(stock(c, 'bread')).toBe(bread);
  }, 30_000);

  it('goes on the same after loading a save, with caravans out and an agreement', () => {
    const c = start();
    ask(c, 'barter 0 stone bread -1; agree 0 stone tools 1');
    until(c, () => caravans(c).length > 0);
    const again = fresh({
      rivals: { handsPercent: 0, mealDays: 100_000, heatPerHead: 0, clothing: { good: '' } },
    });
    again.sim.loadState(JSON.parse(JSON.stringify(c.sim.saveState())));
    expect(again.sim.hash()).toBe(c.sim.hash());
    for (const x of [c, again]) ask(x, `step ${6 * DAY}`);
    expect(again.sim.hash()).toBe(c.sim.hash());
    expect(trade(again)).toEqual(trade(c));
  }, 30_000);

  it('leaves out what an era asks the player to bring home, and arms', () => {
    const config = baseGameMods()[0]!.config!;
    const { wares, clothing } = config['rivals'] as unknown as RivalsConfig;
    const { eras } = config['eras'] as unknown as ErasConfig;
    const asked = eras
      .flatMap((e) => e.milestones ?? [])
      .flatMap((m) => (m.kind === 'stock' ? m.goods! : []));
    expect(asked).toContain('tools');
    const sold = wares.filter((w) => w.sells).map((w) => w.good);
    expect(sold.filter((g) => [...asked, 'weapons', 'armour'].includes(g))).toEqual([]);
    // Their clothes last as long as the player's.
    expect(clothing).toEqual({ good: 'cloth', days: POPULATION_DEFAULTS.clothingWearDays });
  });

  it('wears out cloth, so that they need more of it', () => {
    const c = start({ rivals: { handsPercent: 0, mealDays: 100_000, heatPerHead: 0 } });
    give(c, { cloth: 6 });
    ask(c, `step ${12 * DAY}`);
    // 20 people, a piece each lasting 48 days.
    expect(goods(c)['cloth']).toBe(1);
  }, 30_000);

  it('is not there without neighbours', () => {
    const { sim } = createGameSim(5, [], [mapConfig(NORMAL_MAP), FOUND_AT_START]);
    const c = new SimConsole(sim, { seed: 5 });
    ask(c, 'step 10; barter 0 stone bread 3; agree 0 stone bread 1; step 60');
    expect(trade(c).partners).toBeUndefined();
    expect(c.sim.stateOf<TradeState>('trade').abroad).toBeUndefined();
    expect((c.sim.snapshot().modules['rivals'] as RivalsSnapshot).town).toBeUndefined();
  });
});
