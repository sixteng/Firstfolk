import type { RivalsSnapshot, RivalsState } from '@game/rivals';
import type { ConfigLayer } from '@game/sim';
import type { LandService, TerritorySnapshot } from '@game/territory';
import type { PartnerSnapshot, TradeSnapshot } from '@game/trade';
import { describe, expect, it } from 'vitest';
import { SimConsole } from '../console/simConsole';
import { createGameSim, FOUND_AT_START } from './createGameSim';
import { mapConfig, NORMAL_MAP, NORMAL_RULES, rulesConfig } from './mapSettings';
import { SNAPSHOT_CLASSES } from './saveGame';

const DAY = 600;
const SEASON = 8 * DAY;
type Tile = { col: number; row: number };

function ask(c: SimConsole, line: string): unknown {
  const r = c.exec(line);
  if (!r.ok) throw new Error(`${line}: ${r.text}`);
  return r.value;
}
const seen = (c: SimConsole) => c.sim.snapshot().modules['rivals'] as RivalsSnapshot;
const town = (c: SimConsole) => c.sim.stateOf<RivalsState>('rivals').town!;
const trade = (c: SimConsole) => c.sim.snapshot().modules['trade'] as TradeSnapshot;
const them = (c: SimConsole): PartnerSnapshot => trade(c).partners![0]!;
const demand = (c: SimConsole) => seen(c).town?.demand;
const kinds = (c: SimConsole) => seen(c).news.map((n) => n.kind);
const today = (c: SimConsole) => Math.floor(c.sim.tick / DAY);
const theirs = (c: SimConsole, good: string) =>
  (ask(c, 'neighbours') as { goods: Record<string, number> }).goods[good] ?? 0;
const mine = (c: SimConsole, good: string) =>
  (ask(c, 'stock') as { good: string; stock: number }[]).find((x) => x.good === good)?.stock ?? 0;
function until(c: SimConsole, done: () => boolean, days: number): void {
  for (let t = 0; t < days * DAY; t += 10) {
    if (done()) return;
    ask(c, 'step 10');
  }
  throw new Error('never happened');
}

/**
 * Neighbours whose people stand still: nobody works, eats or leaves, so they
 * only ever have what they are given. All they want is cloth.
 */
function fresh(settings: ConfigLayer = {}, more: ConfigLayer = {}): SimConsole {
  const rules = rulesConfig({ ...NORMAL_RULES, neighbour: true, merchant: false, raiders: 'off' });
  const still: ConfigLayer = {
    population: { food: { depotMeals: false }, clothingGood: 'bricks' },
    production: { storesSpoil: false },
    outcome: { defeat: false },
    trade: { constructHouses: false },
    rivals: {
      handsPercent: 0,
      mealDays: 100_000,
      heatPerHead: 0,
      clothing: { good: '' },
      goals: [{ goods: ['cloth'], perTen: 0, least: 200, weight: 100 }],
      wares: [],
      ...settings,
    },
  };
  const { sim } = createGameSim(5, [], [mapConfig(NORMAL_MAP), rules, FOUND_AT_START, still, more]);
  return new SimConsole(sim, { seed: 5 });
}
function start(settings: ConfigLayer = {}, more: ConfigLayer = {}): SimConsole {
  const c = fresh(settings, more);
  ask(c, 'step 10; neighbours-come');
  until(c, () => !!town(c), 4);
  ask(c, `add-stock cloth -${mine(c, 'cloth')}; step`);
  return c;
}
const asked = (c: SimConsole) => until(c, () => demand(c) !== undefined, 40);

describe('demands', () => {
  it('ask by messenger for what they miss and the player has, but not in their first season', () => {
    const c = start();
    ask(c, 'add-stock cloth 30');
    const came = today(c);
    until(c, () => seen(c).town!.messenger !== undefined, 40);
    expect(today(c) - came).toBeGreaterThanOrEqual(8);
    // On the way: nothing to answer yet, and nobody has said anything.
    expect(demand(c)).toBeUndefined();
    expect(kinds(c)).toEqual(['settled']);
    asked(c);
    expect(demand(c)).toMatchObject({ kind: 'goods', good: 'cloth', amount: 12, daysLeft: 8, have: 30 });
    expect(seen(c).news.at(-1)).toMatchObject({ kind: 'demand', asked: { good: 'cloth', amount: 12 } });
    expect(JSON.stringify(seen(c).town!.demand)).not.toMatch(/until|met|refus/);
  });

  it('ask for nothing the player has too little of', () => {
    const c = start();
    ask(c, `add-stock cloth 11; step ${5 * SEASON}`);
    expect(kinds(c)).toEqual(['settled']);
  });

  it('ask first for what they have less than half of, then for something else each time', () => {
    const goal = (good: string) => ({ goods: [good], perTen: 0, least: 200, weight: 100 });
    // They miss cloth, which the player has none of.
    const game = (stock: Record<string, number>) => {
      const c = start({ goals: ['cloth', 'planks', 'stone', 'bread'].map(goal) });
      for (const good of ['planks', 'stone', 'bread']) ask(c, `add-stock ${good} 60`);
      for (const [good, n] of Object.entries(stock)) ask(c, `neighbours-stock ${good} ${n}`);
      return c;
    };
    const next = (c: SimConsole) => {
      asked(c);
      const { good } = demand(c)!;
      ask(c, 'answer-neighbours refuse; step 1');
      until(c, () => !seen(c).town!.messenger, 10);
      return good;
    };
    const c = game({ planks: 180, stone: 150, bread: 200 });
    expect([next(c), next(c), next(c)]).toEqual(['stone', 'planks', 'stone']);
    // As soon as the player has cloth, that is what they ask for, time after time.
    ask(c, 'add-stock cloth 60');
    expect([next(c), next(c)]).toEqual(['cloth', 'cloth']);
    // Nothing else is short: they don't come.
    const full = game({ planks: 900, stone: 900, bread: 900 });
    ask(full, `step ${4 * SEASON}`);
    expect(kinds(full)).toEqual(['settled']);
  }, 60_000);

  it('take the whole payment at once, below Keep too, and ask for more after two quiet seasons', () => {
    const c = start();
    ask(c, 'add-stock cloth 40; line cloth 40 60');
    asked(c);
    ask(c, 'answer-neighbours pay; step 1');
    expect([mine(c, 'cloth'), theirs(c, 'cloth')]).toEqual([28, 12]);
    expect(demand(c)).toBeUndefined();
    const paid = today(c);
    asked(c);
    expect(today(c) - paid).toBeGreaterThanOrEqual(16);
    expect(demand(c)!.amount).toBe(18);
    // Not enough to pay with: nothing goes, and the demand stands.
    ask(c, 'add-stock cloth -20; answer-neighbours pay; step 1');
    expect(theirs(c, 'cloth')).toBe(12);
    expect(demand(c)).toBeDefined();
  });

  it('grow to a third of what a rich town has, and ask a town with little for what there is', () => {
    const amount = (have: number, met: number) => {
      const c = start();
      town(c).dealings = { next: 0, asked: met, short: ['cloth'] };
      ask(c, `add-stock cloth ${have}`);
      asked(c);
      return demand(c)!.amount;
    };
    expect(amount(210, 2)).toBe(27);
    expect(amount(210, 9)).toBe(69);
    expect(amount(60, 9)).toBe(40);
    expect(amount(20, 9)).toBe(20);
  }, 30_000);

  it('ask for nothing while the player sells them as much, but a small load is no shield', () => {
    const sold = (got: number) => {
      const c = start();
      ask(c, 'add-stock cloth 40');
      town(c).traded = [{ year: 0, season: 0, good: 'cloth', got, gave: 0, last: 1000 }];
      ask(c, `step ${2.5 * SEASON}`);
      return kinds(c).includes('demand');
    };
    expect([sold(12), sold(11)]).toEqual([false, true]);
  }, 30_000);

  it('leave whoever sells them enough of what they lack in peace, also over other goods', () => {
    const goal = (good: string) => ({ goods: [good], perTen: 0, least: 200, weight: 100 });
    const asks = (sold: number, left: number, planks = 0) => {
      const c = start({ goals: ['cloth', 'planks', 'stone'].map(goal) });
      ask(c, `add-stock planks -${mine(c, 'planks')}; add-stock stone 60`);
      // They are short of stone, but not by half. Of planks only where the player has some to ask for.
      ask(c, `neighbours-stock stone 180; neighbours-stock planks ${planks > 0 ? 0 : 200}`);
      if (left > 0) ask(c, `add-stock cloth ${left}`);
      if (planks > 0) ask(c, `add-stock planks ${planks}`);
      town(c).traded = [{ year: 0, season: 0, good: 'cloth', got: sold, gave: 0, last: 1000 }];
      ask(c, `step ${2.5 * SEASON}`);
      return seen(c).news.find((n) => n.kind === 'demand')?.asked?.good;
    };
    expect(asks(12, 40)).toBeUndefined();
    // All of it sold, and none left.
    expect(asks(12, 0)).toBeUndefined();
    // A few units are no shield.
    expect(asks(3, 0)).toBe('stone');
    // Short of two things: the sale covers only the one.
    expect(asks(12, 0, 40)).toBe('planks');
  }, 60_000);

  it('end all trade the day they are refused, for a year; a refused demand can not be paid later', () => {
    const c = start();
    ask(c, 'add-stock cloth 40');
    asked(c);
    expect(them(c).closed).toBeUndefined();
    ask(c, 'answer-neighbours refuse; step 1');
    const day = today(c);
    expect(them(c)).toMatchObject({ closed: true, sells: [], wants: [] });
    expect(kinds(c).at(-1)).toBe('refused');
    ask(c, 'answer-neighbours pay; step 1');
    expect(theirs(c, 'cloth')).toBe(0);
    // Nothing left to ask for.
    ask(c, 'neighbours-stock cloth 200; step');
    until(c, () => !them(c).closed, 40);
    expect(today(c) - day).toBe(32);
    expect(kinds(c).at(-1)).toBe('trading');
  });

  it('can be paid after a refusal where that is not final', () => {
    const c = start({ refusalIsFinal: false });
    ask(c, 'add-stock cloth 40');
    asked(c);
    ask(c, 'answer-neighbours refuse; step 1');
    expect(demand(c)).toMatchObject({ good: 'cloth', amount: 12 });
    ask(c, 'answer-neighbours pay; step 1');
    expect(theirs(c, 'cloth')).toBe(12);
    expect(them(c).closed).toBeUndefined();
  });

  it('count silence as a refusal, and a later demand that is paid opens trade again', () => {
    const c = start();
    ask(c, 'add-stock cloth 40');
    asked(c);
    const day = today(c);
    until(c, () => kinds(c).includes('refused'), 10);
    expect(today(c) - day).toBe(8);
    // The messenger walks home before another one comes.
    until(c, () => !seen(c).town!.messenger, 10);
    asked(c);
    // A refusal makes the next one bigger too, and one more is told as just that.
    expect(demand(c)!.amount).toBe(18);
    ask(c, 'answer-neighbours refuse; step 1');
    expect(seen(c).news.at(-1)).toMatchObject({ kind: 'refused', again: true });
    until(c, () => !seen(c).town!.messenger, 10);
    asked(c);
    expect(demand(c)!.amount).toBe(27);
    ask(c, 'answer-neighbours pay; step 1');
    expect(kinds(c).slice(-2)).toEqual(['met', 'trading']);
    expect(them(c).closed).toBeUndefined();
  });

  it('send caravans on the way home with their payment, and end agreements', () => {
    const wares = [
      { good: 'stone', value: 2, sells: true, buys: false, extra: 0 },
      { good: 'cloth', value: 3, sells: false, buys: true, extra: 0 },
    ];
    const goals = [
      { goods: ['cloth'], perTen: 0, least: 200, weight: 100 },
      { goods: ['stone'], perTen: 0, least: 1, weight: 1 },
    ];
    const c = start({ wares, goals });
    ask(c, 'neighbours-stock stone 90; milestone rank-hamlet; step');
    const hq = (c.sim.snapshot().modules['territory'] as TerritorySnapshot).claims[0]!;
    const at = ask(c, `build-spot building:trade-house ${hq.col + 3} ${hq.row} 6`) as Tile;
    ask(c, `trade-house ${at.col} ${at.row}; add-stock cloth 40`);
    asked(c);
    until(c, () => (trade(c).houses[0]?.caravans ?? 0) > 0, 5);
    ask(c, 'agree 0 stone cloth 1');
    const out = () =>
      (ask(c, 'trade-caravans') as { state: string; good: string }[]).find((x) => x.state === 'out');
    until(c, () => !!out(), 8);
    const before = theirs(c, 'cloth');
    ask(c, 'answer-neighbours refuse; step 25');
    expect(them(c).agreements).toEqual([]);
    expect(trade(c).news!.at(-1)).toMatchObject({ kind: 'ended', why: 'closed' });
    until(c, () => trade(c).news!.at(-1)!.kind === 'home', 12);
    expect(trade(c).news!.at(-1)).toMatchObject({ got: 0, gave: 0 });
    ask(c, `step ${2 * DAY}`);
    expect([mine(c, 'cloth'), theirs(c, 'cloth'), before]).toEqual([40, 0, 0]);
  });

  describe('that the player stops working their land', () => {
    /** A woodcutter's hut of the player's at the border with the neighbours, who want nothing but logs. */
    function atBorder() {
      const c = start(
        { goals: [{ goods: ['logs'], perTen: 0, least: 200, weight: 100 }] },
        { territory: { hqRadius: 9 } },
      );
      const { claims } = c.sim.snapshot().modules['territory'] as TerritorySnapshot;
      const hq = claims[0]!;
      const at = ask(c, `build-spot building:woodcutter ${hq.col + hq.radius - 3} ${hq.row} 10`) as Tile;
      ask(c, `place woodcutter ${at.col} ${at.row}; add-stock planks 20; add-stock stone 20`);
      const { services } = c.sim as unknown as { services: Map<string, unknown> };
      (services.get('land') as LandService).stake(2, hq.col + hq.radius + 8, hq.row, 14);
      const hut = () =>
        (ask(c, 'buildings') as { id: number; type: string; construction?: number }[]).find(
          (b) => b.type === 'woodcutter' && b.construction === undefined,
        );
      until(c, () => !!hut(), 20);
      asked(c);
      return { c, id: hut()!.id };
    }

    it('is met by switching the workplace off for good, and broken by switching it on again', () => {
      const { c, id } = atBorder();
      expect(demand(c)).toMatchObject({ kind: 'stop', good: 'logs', buildings: ['woodcutter'] });
      // There is nothing to pay with.
      ask(c, 'answer-neighbours pay; step 1');
      expect(demand(c)).toBeDefined();
      ask(c, `workers ${id} 0`);
      until(c, () => kinds(c).includes('met'), 10);
      ask(c, `step ${6 * DAY}`);
      expect(kinds(c)).not.toContain('refused');
      ask(c, `workers ${id} 1; step 60`);
      const at = seen(c).news.at(-1)!;
      expect(at).toMatchObject({ kind: 'refused', broken: true });
      // It says which building.
      const hut = (ask(c, 'buildings') as { id: number; col: number; row: number }[]).find(
        (b) => b.id === id,
      )!;
      expect([at.col, at.row]).toEqual([hut.col, hut.row]);
      expect(them(c).closed).toBe(true);
    });

    it('is refused by going on', () => {
      const { c } = atBorder();
      until(c, () => kinds(c).includes('refused'), 10);
      expect(kinds(c)).not.toContain('met');
    });
  });

  it('end with the town, and go on the same after a save', () => {
    const c = start();
    ask(c, 'add-stock cloth 30');
    const copy = () => {
      const again = fresh();
      again.sim.loadState(JSON.parse(JSON.stringify(c.sim.saveState(SNAPSHOT_CLASSES))), SNAPSHOT_CLASSES);
      expect(again.sim.hash()).toBe(c.sim.hash());
      return again;
    };
    until(c, () => seen(c).town!.messenger !== undefined, 40);
    const walking = copy();
    asked(c);
    const waiting = copy();
    asked(walking);
    for (const x of [walking, waiting]) {
      ask(x, `step ${c.sim.tick + 9 * DAY - x.sim.tick}`);
    }
    ask(c, `step ${9 * DAY}`);
    expect([walking, waiting].map((x) => x.sim.hash())).toEqual([c.sim.hash(), c.sim.hash()]);

    until(c, () => seen(c).town!.messenger !== undefined, 40);
    town(c).people = 2;
    ask(c, `step ${2 * DAY}`);
    expect(seen(c).town).toBeUndefined();
    expect(kinds(c).at(-1)).toBe('left');
    ask(c, 'answer-neighbours pay; step 1');
    expect(mine(c, 'cloth')).toBe(30);
  });
});
