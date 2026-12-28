import type { ErasConfig } from '@game/eras';
import type { HistorySnapshot } from '@game/history';
import type { MerchantConfig, MerchantSnapshot } from '@game/merchant';
import { offerOf } from '@game/merchant';
import type { ConfigLayer, DeepPartial } from '@game/sim';
import { describe, expect, it } from 'vitest';
import { SimConsole } from '../console/simConsole';
import { baseGameMods, createGameSim, FOUND_AT_START } from './createGameSim';
import { startRules } from './difficulty';
import { NORMAL_MAP, NORMAL_RULES, rulesConfig } from './mapSettings';
import { checkSave, restoreGame, saveGame, startGame } from './saveGame';

const DAY = 600;
const flat = {
  id: 'flat',
  version: '0.0.0',
  title: 'Flat test map',
  dependencies: ['base'],
  config: { world: { widthChunks: 3, heightChunks: 3, generator: 'flat' } },
};
/** Bread or tools for iron or beer, every time: iron, since nobody uses it up. */
const goods = [
  { good: 'iron', value: 3, most: 8, sells: 1, wants: 0 },
  { good: 'beer', value: 2, most: 16, sells: 1, wants: 0 },
  { good: 'bread', value: 1, most: 16, sells: 0, wants: 1 },
  { good: 'tools', value: 3, most: 8, sells: 0, wants: 1 },
];

function start(merchant: DeepPartial<MerchantConfig> = {}, more: ConfigLayer = {}) {
  const { sim } = createGameSim(
    5,
    [flat],
    [FOUND_AT_START, { merchant: { firstYear: 1, goods, ...merchant }, raiders: { startYear: 0 }, ...more }],
  );
  return new SimConsole(sim, { seed: 5 });
}
const look = (c: SimConsole) => c.exec('merchant').value as MerchantSnapshot;
/** Steps until the merchant's state is `state` (undefined: nobody is about). */
function until(c: SimConsole, state: string | undefined, most = 3 * DAY): number {
  for (let t = 0; t < most; t++) {
    if (look(c).visit?.state === state) return t;
    c.exec('step 1');
  }
  throw new Error(`never ${state}`);
}
const stock = (c: SimConsole, good: string) =>
  (c.exec('stock').value as { good: string; stock: number }[]).find((x) => x.good === good)?.stock ?? 0;
/** All there is of a good: in stores, on its way and on the ground. */
function all(c: SimConsole, good: string): number {
  const piles = c.exec('piles').value as { good: string; units: number }[];
  return stock(c, good) + piles.filter((p) => p.good === good).reduce((n, p) => n + p.units, 0);
}

describe('the travelling merchant', () => {
  it('comes once a season from the first year on, stays two days and leaves', () => {
    const c = start();
    const seen: string[] = [];
    let last = '';
    for (let t = 0; t < 16 * 60; t++) {
      c.exec('step 10');
      const now = look(c).visit?.state ?? '-';
      if (now !== last) seen.push(now);
      last = now;
    }
    expect(seen).toEqual(['-', 'coming', 'here', 'leaving', '-', 'coming', 'here', 'leaving', '-']);
    expect(look(c).news.map((n) => n.kind)).toEqual(['arrived', 'left', 'arrived', 'left']);
    const { news } = look(c);
    expect(news[1]!.day - news[0]!.day).toBe(2);
    expect(news[1]!.got).toBeUndefined();

    const late = start({ firstYear: 2 });
    late.exec(`step ${31 * DAY}`);
    expect(look(late)).toEqual({ news: [] });
  });

  it('shows what they trade only once they are here', () => {
    const c = start();
    until(c, 'coming');
    expect(look(c).visit!.trade).toBeUndefined();
    until(c, 'here');
    expect(look(c).visit!.trade).toMatchObject({
      ticksLeft: 2 * DAY,
      wants: expect.arrayContaining([{ good: 'bread', here: 0, coming: 0 }]),
      deals: expect.arrayContaining([
        { sell: 'iron', pay: 'bread', get: 1, give: 6, want: 0, done: 0 },
        { sell: 'iron', pay: 'tools', get: 1, give: 2, want: 0, done: 0 },
        { sell: 'beer', pay: 'bread', get: 1, give: 4, want: 0, done: 0 },
        { sell: 'beer', pay: 'tools', get: 3, give: 4, want: 0, done: 0 },
      ]),
    });
  });

  it('barters: porters bring the payment and take the goods to the stores', () => {
    const c = start({}, { population: { food: { depotMeals: false } } });
    c.exec('step 5; add-stock bread 100');
    until(c, 'here');
    const [bread, iron] = [all(c, 'bread'), all(c, 'iron')];
    c.exec('merchant-trade iron bread 3; step 1000');
    expect(all(c, 'bread')).toBe(bread - 18);
    expect(stock(c, 'iron')).toBe(iron + 3);
    const { news } = (until(c, 'leaving'), look(c));
    expect(news.at(-1)).toMatchObject({
      kind: 'left',
      got: [{ good: 'iron', amount: 3 }],
      gave: [{ good: 'bread', amount: 18 }],
    });
    // The statistics have it as trade.
    c.exec(`step ${DAY}`);
    const { days } = c.exec('daily-stats').value as HistorySnapshot;
    const sum = (way: 'tradeIn' | 'tradeOut', good: string) =>
      days.reduce((n, d) => n + (Object.values(d.networks)[0]?.[way][good] ?? 0), 0);
    expect([sum('tradeIn', 'iron'), sum('tradeOut', 'bread')]).toEqual([3, 18]);
  });

  it('has no more than their load, whatever pays for it', () => {
    const c = start();
    until(c, 'here');
    const deal = (pay: string) =>
      look(c).visit!.trade!.deals.find((d) => d.sell === 'iron' && d.pay === pay)!.want;
    c.exec('merchant-trade iron bread 5; merchant-trade iron tools 99; step 1');
    expect([deal('bread'), deal('tools')]).toEqual([5, 3]);
    c.exec('merchant-trade iron bread 99; step 1');
    expect(deal('bread')).toBe(5);
    c.exec(
      'merchant-trade iron bread -4; merchant-trade iron planks 3; merchant-trade stone bread 3; step 1',
    );
    expect([deal('bread'), deal('tools')]).toEqual([0, 3]);
  });

  it('gives back what the player takes out of a deal, and what bought nothing when they leave', () => {
    const c = start({}, { population: { food: { depotMeals: false } } });
    // Too little for the second piece of iron.
    c.exec('step 5');
    for (const x of ['bread', 'fish']) c.exec(`add-stock ${x} ${-stock(c, x)}`);
    c.exec('add-stock bread 10');
    until(c, 'here');
    const iron = all(c, 'iron');
    c.exec('merchant-trade iron bread 2; step 900');
    const bread = () => look(c).visit!.trade!.wants.find((w) => w.good === 'bread')!;
    expect(bread()).toEqual({ good: 'bread', here: 4, coming: 2 });
    expect(all(c, 'bread')).toBe(0);
    until(c, 'leaving');
    c.exec(`step ${DAY}`);
    expect([stock(c, 'bread'), stock(c, 'iron')]).toEqual([4, iron + 1]);

    // Next visit: the player thinks better of it while the bread is on its way.
    until(c, 'here', 9 * DAY);
    c.exec('add-stock bread 40');
    c.exec('merchant-trade iron bread 4; step 60; merchant-trade iron bread 0');
    c.exec('step 1000');
    const done = look(c).visit!.trade!.deals.find((d) => d.sell === 'iron' && d.pay === 'bread')!.done;
    expect(bread()).toEqual({ good: 'bread', here: 0, coming: 0 });
    expect(all(c, 'bread')).toBe(44 - 6 * done);
  });

  it('loses no goods, whenever the merchant packs up', () => {
    for (const before of [40, 70, 100, 130]) {
      const c = start({}, { population: { food: { depotMeals: false } } });
      c.exec('step 5; add-stock bread 60');
      until(c, 'here');
      const bread = all(c, 'bread');
      const iron = all(c, 'iron');
      c.exec(`step ${2 * DAY - before}; merchant-trade iron bread 8`);
      until(c, 'leaving');
      const { got = [], gave = [] } = look(c).news.at(-1)!;
      c.exec(`step ${DAY}`);
      expect(stock(c, 'bread')).toBe(bread - (gave[0]?.amount ?? 0));
      expect(stock(c, 'iron')).toBe(iron + (got[0]?.amount ?? 0));
    }
  });

  it('nobody builds where they stand', () => {
    const c = start();
    until(c, 'here');
    const { col, row } = look(c).visit!;
    const ask = (at: number) => (c.exec(`can-build house ${at} ${row}`).value as { reason: string }).reason;
    expect([ask(col - 1), ask(col), ask(col + 1)].filter((r) => r === 'merchant').length).toBeGreaterThan(1);
    until(c, undefined);
    expect(ask(col)).not.toBe('merchant');
  });

  it('offers what the seed says, two and two different goods, and nothing about the year', () => {
    const config = baseGameMods()[0]!.config!['merchant'] as unknown as MerchantConfig;
    for (let visit = 0; visit < 200; visit++) {
      const o = offerOf(77, visit, config);
      expect(offerOf(77, visit, config)).toEqual(o);
      const names = [...o.sells.map((x) => x.good), ...o.wants];
      expect(new Set(names).size).toBe(4);
      expect(names).not.toContain('weapons');
      expect(names).not.toContain('armour');
      const value = (good: string) => config.goods.find((g) => g.good === good)!.value;
      for (const d of o.deals) {
        expect(d.give * value(d.pay)).toBe(2 * d.get * value(d.sell));
        expect(d.get).toBeLessThanOrEqual(8);
      }
      for (const { good, most } of o.sells) expect(most).toBe(value(good) >= 3 ? 8 : 16);
    }
    // The same goods with and without bad years.
    const trade = (firstYear: number) => {
      const c = start({ goods: config.goods }, { seasons: { firstYear } });
      until(c, 'here');
      return look(c);
    };
    expect(trade(1)).toEqual(trade(0));
  });

  it('sells nothing that an era asks the player to bring home', () => {
    const config = baseGameMods()[0]!.config!;
    const { goods } = config['merchant'] as unknown as MerchantConfig;
    const { eras } = config['eras'] as unknown as ErasConfig;
    const asked = eras
      .flatMap((e) => e.milestones ?? [])
      .flatMap((m) => (m.kind === 'stock' ? m.goods! : []));
    expect(asked).toContain('tools');
    expect(goods.filter((g) => g.sells > 0 && asked.includes(g.good))).toEqual([]);
  });

  it('is a switch: on in a new game, off in older saves, which keep their hash', () => {
    expect(rulesConfig(NORMAL_RULES)['merchant']).toBeUndefined();
    expect(rulesConfig({ merchant: false })['merchant']).toEqual({ firstYear: 0 });
    expect(startRules('sandbox').merchant).toBe(true);
    const setup = { seed: 3, map: { ...NORMAL_MAP, size: 0 }, rules: { ...NORMAL_RULES, merchant: false } };
    const made = startGame(setup);
    made.console.exec('step 50');
    const save = JSON.parse(JSON.stringify(saveGame(setup, made.game, made.console)));
    delete save.rules.merchant;
    const modules = save.state.$o.modules.$a as { $o: { id: string } }[];
    save.state.$o.modules.$a = modules.filter((m) => m.$o.id !== 'merchant');
    expect(save.state.$o.modules.$a).toHaveLength(modules.length - 1);
    const old = checkSave(save).save!;
    expect(old.rules).toMatchObject({ merchant: false });
    expect(restoreGame(old)).toMatchObject({ mode: 'state', hash: save.hash, warnings: [] });
  });

  it('goes on after loading, in the middle of a deal', () => {
    const c = start();
    c.exec('step 5; add-stock bread 60');
    until(c, 'here');
    c.exec('merchant-trade iron bread 4; step 100');
    const again = start();
    again.sim.loadState(JSON.parse(JSON.stringify(c.sim.saveState())));
    expect(again.sim.hash()).toBe(c.sim.hash());
    for (const x of [c, again]) x.exec(`step ${3 * DAY}`);
    expect(again.sim.hash()).toBe(c.sim.hash());
    expect(look(again)).toEqual(look(c));
  });
});
