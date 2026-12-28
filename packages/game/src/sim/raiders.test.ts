import type { ConfigLayer } from '@game/sim';
import type { RaidersSnapshot } from '@game/raiders';
import type { TerritorySnapshot } from '@game/territory';
import { describe, expect, it } from 'vitest';
import { SimConsole } from '../console/simConsole';
import { createGameSim, FOUND_AT_START } from './createGameSim';
import { NORMAL_MAP, NORMAL_RULES, rulesConfig } from './mapSettings';
import raidsSave from './saves/raids-before-wealth.json';
import { checkSave, restoreGame, saveGame, SNAPSHOT_CLASSES, startGame } from './saveGame';

const flat = {
  id: 'flat',
  version: '0.0.0',
  title: 'Flat test map',
  dependencies: ['base'],
  config: {
    world: { widthChunks: 3, heightChunks: 3, generator: 'flat' },
    population: { constructHouses: false },
    logistics: { constructDepots: false, connectDepots: false },
    production: { construction: false },
    territory: { construct: false, hqRadius: 8 },
    raiders: { startYear: 1, intervalDays: 3, gatherDays: 1, campMin: 20, campMax: 40 },
  },
};
const DAY = 600;

type Tile = { col: number; row: number };
type Depot = Tile & { id: number; network: number; stock: Record<string, number> };
const ask = (c: SimConsole, line: string) => {
  const r = c.exec(line);
  if (!r.ok) throw new Error(`${line}: ${r.text}`);
  return r.value;
};
function start(settings: ConfigLayer = {}) {
  const { sim } = createGameSim(5, [flat], [FOUND_AT_START, settings]);
  const c = new SimConsole(sim, { seed: 5 });
  ask(c, 'step 10');
  return { c, hq: (ask(c, 'depots') as Depot[])[0]! };
}
const raiders = (c: SimConsole) => c.sim.snapshot().modules['raiders'] as RaidersSnapshot;
const land = (c: SimConsole) => c.sim.snapshot().modules['territory'] as TerritorySnapshot;
const units = (goods: readonly { amount: number }[]) => goods.reduce((n, g) => n + g.amount, 0);
function until(c: SimConsole, done: () => boolean, ticks: number): void {
  for (let t = 0; t < ticks && !done(); t += 10) ask(c, 'step 10');
  expect(done()).toBe(true);
}
/** Run until the band about to gather (or out) is home again. Returns how many raiders it had. */
function raid(c: SimConsole): number {
  until(c, () => raiders(c).band !== undefined, 5 * DAY);
  const n = raiders(c).band!.raiders;
  until(c, () => raiders(c).band === undefined, 6 * DAY);
  return n;
}
const apart = (a: Tile, b: Tile) => Math.max(Math.abs(a.col - b.col), Math.abs(a.row - b.row));

describe('raiders', () => {
  it('camp on nobody’s land some way off, where nobody can build then', () => {
    const { c, hq } = start();
    expect(raiders(c).camp).toBeUndefined();
    ask(c, `step ${DAY}`);
    ask(c, 'milestone rank-hamlet; step');
    const camp = raiders(c).camp!;
    expect(apart(camp, hq)).toBeGreaterThanOrEqual(20);
    expect(apart(camp, hq)).toBeLessThanOrEqual(60);
    expect(raiders(c).news.map((n) => n.kind)).toEqual(['warned', 'settled']);
    expect(
      (ask(c, `can-build depot:trading-post ${camp.col} ${camp.row}`) as { reason: string }).reason,
    ).toBe('raider-camp');
  });

  it('gather in plain sight, then carry food off to their camp', () => {
    const { c, hq } = start();
    until(c, () => raiders(c).band !== undefined, 6 * DAY);
    const band = raiders(c).band!;
    expect(band).toMatchObject({ state: 'gathering', raiders: 2, col: hq.col, row: hq.row });
    // A day to gather, and the walk on top.
    expect(band.ticksLeft).toBeGreaterThan(DAY - 20);
    until(c, () => raiders(c).band!.state === 'robbing', 3 * DAY);
    const before = (ask(c, 'depots') as Depot[])[0]!.stock;
    until(c, () => raiders(c).band!.state === 'returning', DAY);
    const { loot } = raiders(c).band!;
    expect(units(loot)).toBe(8);
    expect(loot[0]).toEqual({ good: 'bread', amount: 8 });
    // Porters and eaters may take some too, but the eight are gone.
    expect((ask(c, 'depots') as Depot[])[0]!.stock['bread'] ?? 0).toBeLessThanOrEqual(before['bread']! - 8);
    until(c, () => raiders(c).band === undefined, 2 * DAY);
    expect(raiders(c).camp!.goods).toEqual(loot);
  });

  it('stay few until the town is a Hamlet, then carry more, and two raids that paid make them grow', () => {
    const { c } = start({ raiders: { wealthOfGoods: [], wealthOfWorkplace: 0 } });
    const had = () => units(raiders(c).camp!.goods);
    expect([raid(c), raid(c), raid(c)]).toEqual([2, 2, 2]);
    expect(had()).toBe(24);
    // Word of the Hamlet comes too late for a band that has already gathered.
    until(c, () => raiders(c).band !== undefined, 5 * DAY);
    ask(c, 'milestone rank-hamlet; step; add-stock bread 150; step');
    expect(raid(c)).toBe(2);
    expect(had()).toBe(32);
    expect([raid(c), raid(c), raid(c), raid(c)]).toEqual([2, 4, 6, 6]);
    expect(had()).toBe(32 + 8 * (2 + 4 + 6 + 6));
    // Nobody fought them, so nobody is missing.
    expect(c.sim.stateOf<{ camp: object }>('raiders').camp).not.toHaveProperty('short');
  });

  // Years of four days: a raid every two years. No bigger for raids that paid.
  const quick = (over: object = {}): ConfigLayer => ({
    time: { daysPerSeason: 1 },
    raiders: { intervalDays: 8, growth: 0, maxBand: 9, wealthOfGoods: [], ...over },
  });
  /** The size of the next band, and the year (from 1) it gathered in. */
  function next(c: SimConsole): { year: number; n: number } {
    until(c, () => raiders(c).band !== undefined, 12 * DAY);
    const { year } = ask(c, 'date') as { year: number };
    const n = raiders(c).band!.raiders;
    until(c, () => raiders(c).band === undefined, 8 * DAY);
    return { year: year + 1, n };
  }

  it('are one more every year once the town is a Hamlet, up to the most, in a poor town too', () => {
    const { c } = start(quick({ maxBand: 7 }));
    ask(c, 'milestone rank-hamlet; step; add-stock bread 150; step');
    for (let k = 0; k < 4; k++) {
      const { year, n } = next(c);
      expect(n).toBe(Math.min(7, 2 + (year - 1)));
    }
    // So are those at the camp between raids: striking it late is no easier than meeting a band.
    expect(raiders(c).camp!.raiders).toBe(7);
  });

  it('are more for a rich town, by what it had on average over the last days', () => {
    const { c } = start({
      raiders: { wealthOfGoods: [{ good: 'iron', value: 30 }], wealthDays: 4, maxBand: 20, intervalDays: 9 },
    });
    ask(c, `milestone rank-hamlet; step ${2 * DAY}`);
    const size = () => raiders(c).camp!.raiders;
    expect(size()).toBe(2);
    // 40 iron in store: worth 1200, twelve raiders. A dawn counts for a quarter.
    ask(c, 'add-stock iron 40; step');
    expect(size()).toBe(2);
    const seen = [1, 2, 3, 4].map(() => (ask(c, `step ${DAY}`), size()));
    // The first dawns were few, so the new one counts for more than a quarter of them.
    for (let k = 1; k < 4; k++) expect(seen[k]!).toBeGreaterThan(seen[k - 1]!);
    expect(seen[3]).toBe(12);
  });

  it('give a town that grows up late no discount', () => {
    const { c } = start(quick({ boldYears: 0 }));
    ask(c, 'add-stock bread 150; step');
    next(c);
    const { year } = next(c);
    expect(year).toBeGreaterThan(2);
    ask(c, 'milestone rank-hamlet; step');
    expect(raiders(c).camp!.raiders).toBeGreaterThanOrEqual(2 + (year - 1));
  });

  it('do not grow with the years while they go easy on a town below Hamlet', () => {
    const { c } = start(quick({ boldYears: 0 }));
    ask(c, 'add-stock bread 150; step');
    expect([next(c).n, next(c).n, next(c).n]).toEqual([2, 2, 2]);
    expect(units(raiders(c).camp!.goods)).toBe(3 * 8);
  });

  it('stop going easy on a small town after `boldYears`, if that is set', () => {
    const { c } = start(quick({ boldYears: 3 }));
    ask(c, 'add-stock bread 150; step');
    for (let k = 0; k < 3; k++) {
      const before = units(raiders(c).camp?.goods ?? []);
      const { year, n } = next(c);
      const each = (units(raiders(c).camp!.goods) - before) / n;
      expect(each).toBe(year > 3 ? 8 : 4);
      // Then the years count, all of them, though it never grew.
      expect(n).toBe(year > 3 ? 2 + (year - 1) : 2);
    }
  });

  it('do not come for empty stores', () => {
    const { c, hq } = start({ logistics: { startStock: [], startFood: [] }, raiders: { boldAfter: '' } });
    expect(units(Object.values(hq.stock).map((amount) => ({ amount })))).toBe(0);
    // An empty store is not worth the walk: no band gathers at all.
    ask(c, `step ${8 * DAY}`);
    expect(raiders(c)).toMatchObject({ news: [{ kind: 'warned' }, { kind: 'settled' }] });
    expect(raiders(c).band).toBeUndefined();
  });

  it('take anything where nothing they came for is left', () => {
    const { c } = start({
      logistics: { startStock: [{ good: 'planks', amount: 30 }], startFood: [] },
    });
    raid(c);
    expect(raiders(c).camp!.goods).toEqual([{ good: 'planks', amount: 8 }]);
  });

  it('wreck the nearest building when they are many: a guard tower takes its land with it', () => {
    const { c, hq } = start({ raiders: { firstBand: 3, boldAfter: '' } });
    ask(c, 'add-stock bread 100; step');
    const at = ask(c, `build-spot building:guard-tower ${hq.col + 3} ${hq.row} 2`) as Tile;
    ask(c, `guard-tower ${at.col} ${at.row}; step 40`);
    expect(land(c).towers).toHaveLength(1);
    expect(land(c).claims).toHaveLength(2);
    raid(c);
    expect(land(c).towers).toHaveLength(0);
    expect(land(c).claims).toHaveLength(1);
    expect(raiders(c).news.at(-1)).toMatchObject({ kind: 'wrecked', building: 'guard-tower', ...at });
    // The next is a workplace: gone too, its worker free again.
    const cutter = ask(c, `build-spot building:woodcutter ${hq.col + 3} ${hq.row} 3`) as Tile;
    ask(c, `place woodcutter ${cutter.col} ${cutter.row}; step 60`);
    const people = () => (ask(c, 'outcome') as { population: number }).population;
    const site = () =>
      (ask(c, 'buildings') as { type: string; workers: number }[]).find((b) => b.type === 'woodcutter');
    until(c, () => site()?.workers === 1, 2 * DAY);
    until(c, () => raiders(c).band?.state === 'robbing', 6 * DAY);
    const before = people();
    until(c, () => raiders(c).band?.state === 'returning', DAY);
    expect(raiders(c).news.at(-1)).toMatchObject({
      kind: 'wrecked',
      building: 'woodcutter',
      killed: 1,
      ...cutter,
    });
    // Whoever worked there is dead, and people hear of it. Nothing is left of the building.
    expect(people()).toBe(before - 1);
    const town = c.sim.snapshot().modules['population'] as {
      reputation: { percent: number; killed?: number };
    };
    expect(town.reputation).toMatchObject({ killed: 1 });
    expect(ask(c, 'outcome')).toMatchObject({ killed: 1, left: { total: 0 } });
    expect(town.reputation.percent).toBeLessThan(100);
    expect(ask(c, 'piles')).toEqual([]);
    expect((ask(c, `can-build house ${cutter.col} ${cutter.row}`) as { reason: string }).reason).toBeNull();
  });

  it('wreck one building for every three of them', () => {
    const { c, hq } = start({ raiders: { firstBand: 7, boldAfter: '', wealthOfWorkplace: 0 } });
    for (const k of [-3, 3, 5]) {
      const t = ask(c, `build-spot building:woodcutter ${hq.col + k} ${hq.row} 4`) as Tile;
      ask(c, `place woodcutter ${t.col} ${t.row}; step 40`);
    }
    raid(c);
    expect(raiders(c).news.filter((n) => n.kind === 'wrecked')).toHaveLength(2);
    expect(ask(c, 'buildings') as unknown[]).toHaveLength(1);
  });

  it('wreck nothing before the town is a Hamlet, however many they are', () => {
    const { c, hq } = start({ raiders: { firstBand: 8 } });
    const at = ask(c, `build-spot building:guard-tower ${hq.col + 3} ${hq.row} 2`) as Tile;
    ask(c, `guard-tower ${at.col} ${at.row}; step 40`);
    expect(raid(c)).toBe(8);
    expect(land(c).towers).toHaveLength(1);
  });

  it('go round what is built in their way, also where there are no borders', () => {
    const { c } = start({ territory: { enabled: false } });
    const built = (ask(c, 'depots') as Depot[]).length;
    until(c, () => raiders(c).band?.state === 'marching', 6 * DAY);
    ask(c, 'step 60');
    const { atCol, atRow, col, row } = raiders(c).band!;
    for (let k = 1; k < 5; k++) {
      const t = {
        col: Math.round(atCol + ((col - atCol) * k) / 6),
        row: Math.round(atRow + ((row - atRow) * k) / 6),
      };
      c.exec(`depot ${t.col} ${t.row}`);
    }
    ask(c, 'step');
    expect((ask(c, 'depots') as Depot[]).length).toBeGreaterThan(built);
    until(c, () => raiders(c).band === undefined, 4 * DAY);
    expect(units(raiders(c).camp!.goods)).toBe(8);
  });

  it('never come when switched off, and the game then plays as if they did not exist', () => {
    const off = start({ raiders: { startYear: 0 } }).c;
    const later = start({ raiders: { startYear: 9 } }).c;
    ask(off, `step ${10 * DAY}`);
    ask(later, `step ${10 * DAY}`);
    expect(raiders(off)).toMatchObject({ warned: false, news: [] });
    expect(off.sim.hash()).toBe(later.sim.hash());
  });
});

describe('the New Game setting', () => {
  const setup = { seed: 3, map: { ...NORMAL_MAP, size: 0 }, rules: NORMAL_RULES };

  it('picks the year they come', () => {
    expect(rulesConfig(NORMAL_RULES)['raiders']).toBeUndefined();
    expect(rulesConfig({ raiders: 'year3' })['raiders']).toEqual({ startYear: 3 });
    expect(rulesConfig({ raiders: 'off' })['raiders']).toEqual({ startYear: 0 });
  });

  it('is off in a save from before there were raiders', () => {
    const { game, console: c } = startGame(setup, {});
    const save = JSON.parse(JSON.stringify(saveGame(setup, game, c))) as ReturnType<typeof saveGame>;
    expect(checkSave(structuredClone(save)).save!.rules).toMatchObject({ raiders: 'year4' });
    delete save.rules!.raiders;
    expect(checkSave(save).save!.rules).toMatchObject({ raiders: 'off', spoilage: true });
    save.rules = { ...save.rules, raiders: 'never' as 'off' };
    expect(checkSave(save).problem).toContain('raiders');
  });

  it('a save from when every raid changed the size of the next band goes on under today’s rules', () => {
    // From main 1757d5b: a Hamlet with a band of two on its way.
    const back = restoreGame(checkSave(structuredClone(raidsSave)).save!);
    expect(back.warnings).toEqual([]);
    expect(back.mode).toBe('state');
    expect(raiders(back.console).band!.raiders).toBe(2);
    expect(back.game.sim.stateOf('raiders')).toMatchObject({ paid: 0, wealth: [] });
    // Its camp is full.
    expect(back.game.sim.stateOf<{ camp: object }>('raiders').camp).not.toHaveProperty('short');
    ask(back.console, `step ${2 * DAY}`);
    expect(back.game.sim.stateOf<{ wealth: number[] }>('raiders').wealth).toHaveLength(2);
  });

  it('a save in the middle of a raid carries on the same', () => {
    const { game, console: c } = startGame(setup, {});
    ask(c, 'step 1');
    const home = (c.sim.snapshot().modules['world'] as { starts: Tile[] }).starts[0]!;
    ask(c, `found ${home.col} ${home.row}; step 5`);
    for (let k = 0; k < 40 && !raiders(c).camp; k++) ask(c, 'raid; step');
    ask(c, 'raid; step');
    expect(raiders(c).band).toMatchObject({ state: 'gathering', raiders: 2 });
    until(c, () => raiders(c).band?.state === 'marching', 4 * DAY);
    ask(c, 'step 50');
    const save = JSON.parse(JSON.stringify(saveGame(setup, game, c))) as ReturnType<typeof saveGame>;
    const back = restoreGame(save);
    expect(back.warnings).toEqual([]);
    expect(back.mode).toBe('state');
    ask(c, 'step 900');
    ask(back.console, 'step 900');
    expect(back.game.sim.hash()).toBe(c.sim.hash());
    expect(raiders(back.console)).toEqual(raiders(c));
    expect(game.sim.saveState(SNAPSHOT_CLASSES)).toBeDefined();
  });
});
