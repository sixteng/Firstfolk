import type { HistorySnapshot } from '@game/history';
import type { PopulationConfig, PopulationSnapshot } from '@game/population';
import type { ProductionConfig, ProductionSnapshot } from '@game/production';
import type { TerritoryConfig, TerritorySnapshot } from '@game/territory';
import type { ConfigLayer } from '@game/sim';
import { describe, expect, it } from 'vitest';
import { SimConsole } from '../console/simConsole';
import { createGameSim, FOUND_AT_START } from './createGameSim';
import { NORMAL_MAP, NORMAL_RULES, rulesConfig } from './mapSettings';
import { checkSave, restoreGame, saveGame, startGame } from './saveGame';

const flat = {
  id: 'small-flat',
  version: '0.0.0',
  title: 'Small flat test map',
  dependencies: ['base'],
  config: {
    world: { widthChunks: 3, heightChunks: 3, generator: 'flat' },
    population: { constructHouses: false },
    production: { construction: false },
    territory: { construct: false },
  },
};
const DAY = 600;
type Tile = { col: number; row: number };

function start(settings: ConfigLayer = {}) {
  const { sim, mods } = createGameSim(5, [flat], [FOUND_AT_START, settings]);
  const c = new SimConsole(sim, { seed: 5 });
  c.exec('step 10');
  const [hq] = c.exec('depots').value as Tile[];
  return { c, hq: hq!, base: mods.find((m) => m.id === 'base')!.config! };
}
const people = (c: SimConsole) => c.sim.snapshot().modules['population'] as PopulationSnapshot;
const towers = (c: SimConsole) => (c.sim.snapshot().modules['territory'] as TerritorySnapshot).towers;
const settlers = (c: SimConsole) => people(c).networks.reduce((n, x) => n + x.pop, 0);

describe('everyone eats, in the base game', () => {
  it('a unit of food lasts as long at work, at a tower and from the depots', () => {
    const { base } = start();
    const population = base['population'] as unknown as PopulationConfig;
    const production = base['production'] as unknown as ProductionConfig;
    const territory = base['territory'] as unknown as TerritoryConfig;
    expect(production.everyoneEats).toBe(true);
    expect(production.mealTicks).toBe(population.food.mealDays * DAY);
    expect(territory.mealTicks).toBe(production.mealTicks);
  });

  it('a town that does nothing eats its stores, starves and falls', () => {
    const { c } = start();
    const { stock, days } = people(c).food!;
    expect(stock).toBeGreaterThan(50);
    expect(days).toBeGreaterThan(20);
    c.exec(`step ${45 * DAY}`);
    expect(people(c).food!.stock).toBe(0);
    expect(c.exec('outcome').value).toMatchObject({ defeat: { ranOut: [{ id: 'food' }] } });
  });

  it('guards eat at their tower, and are hungry when no food comes', () => {
    const { c, hq } = start();
    const at = c.exec(`build-spot building:guard-tower ${hq.col + 5} ${hq.row} 3`).value as Tile;
    c.exec(`guard-tower ${at.col} ${at.row}; step ${DAY}`);
    expect(towers(c)).toMatchObject([{ guards: 1 }]);
    expect(towers(c)[0]!.hungry).toBeUndefined();
    for (const good of ['bread', 'fish']) c.exec(`add-stock ${good} -500 0`);
    c.exec(`step ${17 * DAY}`);
    const [tower] = towers(c);
    // Out of food: hungry, or gone for it.
    expect(tower!.hungry === true || tower!.guards === 0).toBe(true);
  });

  it('guards who ordered bread that never came take the fish that did', () => {
    const { c, hq } = start();
    const at = c.exec(`build-spot building:guard-tower ${hq.col + 5} ${hq.row} 3`).value as Tile;
    for (const good of ['bread', 'fish']) c.exec(`add-stock ${good} -500 0`);
    c.exec(`guard-tower ${at.col} ${at.row}; step 200`);
    // Nothing in store: the order stands for bread.
    expect(towers(c)).toMatchObject([{ guards: 1, hungry: true }]);
    c.exec(`add-stock fish 60; step ${DAY}`);
    expect(towers(c)[0]).toMatchObject({ guards: 1 });
    expect(towers(c)[0]!.hungry).toBeUndefined();
    // And back again, once only bread is left.
    c.exec(`add-stock fish -500 0; add-stock bread 200; step ${20 * DAY}`);
    expect(towers(c)[0]!.hungry).toBeUndefined();
    expect(towers(c)[0]!.guards).toBe(1);
  });

  it('a new guard at a starving tower has the full grace days', () => {
    // Guards eat only meat here, and there is none. Everyone else has bread.
    const { c, hq } = start({ territory: { guardFood: ['meat'] } });
    const at = c.exec(`build-spot building:guard-tower ${hq.col + 5} ${hq.row} 3`).value as Tile;
    c.exec(`add-stock bread 200; guard-tower ${at.col} ${at.row}`);
    const left = () => (c.exec('outcome').value as { left: { total: number } }).left.total;
    const lost: number[] = [];
    for (let day = 0; day < 16; day++) {
      const before = left();
      c.exec(`step ${DAY}`);
      if (left() > before) lost.push(day);
    }
    // Normal: three days of patience each.
    const gaps = lost.slice(1).map((day, i) => day - lost[i]!);
    expect(gaps.length).toBeGreaterThan(1);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(3);
  });

  it('is off in saves from before it, which keep their old food rules', () => {
    const setup = { seed: 3, map: { ...NORMAL_MAP, size: 0 }, rules: NORMAL_RULES };
    const made = startGame(setup, {}, []);
    made.console.exec('step 5');
    const save = saveGame(setup, made.game, made.console);
    expect(save.rules).toMatchObject({ everyoneEats: true });
    const older: Partial<typeof NORMAL_RULES> = { ...save.rules };
    delete older.everyoneEats;
    const { save: old } = checkSave(JSON.parse(JSON.stringify({ ...save, rules: older })));
    expect(old!.rules).toMatchObject({ everyoneEats: false });
    const back = restoreGame(old!);
    expect(back).toMatchObject({ mode: 'state', hash: save.hash });
    const before = settlers(back.console);
    back.console.exec(`step ${40 * DAY}`);
    // Nobody eats from the depots, so nobody starves.
    expect(people(back.console).food).toBeUndefined();
    expect(people(back.console).reputation).toBeUndefined();
    expect(settlers(back.console)).toBeGreaterThanOrEqual(before);
    const { buildings } = back.console.sim.snapshot().modules['production'] as ProductionSnapshot;
    expect(buildings.some((b) => b.hungry)).toBe(false);
  });
});

describe('fish and meat go bad in the stores, in the base game', () => {
  const held = (c: SimConsole, good: string) =>
    (c.exec('stock').value as { good: string; stock: number }[]).find((x) => x.good === good)?.stock ?? 0;
  const fill = 'add-stock fish 100; add-stock meat 100; add-stock preserved-food 50';

  it('fish after 8 days, meat after 12; preserved food keeps, and the statistics count the loss', () => {
    const { c } = start();
    c.exec(`${fill}; step ${7 * DAY}`);
    expect(held(c, 'fish')).toBeGreaterThan(50);
    c.exec(`step ${2 * DAY}`);
    expect(held(c, 'fish')).toBe(0);
    expect(held(c, 'meat')).toBeGreaterThan(50);
    c.exec(`step ${4 * DAY}`);
    expect(held(c, 'meat')).toBe(0);
    expect(held(c, 'preserved-food')).toBeGreaterThan(30);
    const { days } = c.exec('daily-stats').value as HistorySnapshot;
    const lost = (of: (d: HistorySnapshot['days'][number]) => Record<string, number>, good: string) =>
      days.reduce((n, d) => n + (of(d)[good] ?? 0), 0);
    expect(lost((d) => d.spoiled, 'fish')).toBeGreaterThan(50);
    expect(lost((d) => d.networks['0']!.spoiled, 'fish')).toBe(lost((d) => d.spoiled, 'fish'));
    expect(lost((d) => d.spoiled, 'preserved-food')).toBe(0);
  });

  it('not with Food spoils off', () => {
    const { c } = start(rulesConfig({ spoilage: false }));
    c.exec(`${fill}; step ${14 * DAY}`);
    expect(held(c, 'fish') + held(c, 'meat')).toBeGreaterThan(100);
  });

  it('is saved with the game, and off in saves from before it', () => {
    const setup = { seed: 3, map: { ...NORMAL_MAP, size: 0 }, rules: NORMAL_RULES };
    const made = startGame(setup, {}, []);
    made.console.exec('step 5');
    const [spot] = made.console.sim.stateOf<{ starts: Tile[] }>('world').starts;
    made.console.exec(`found ${spot!.col} ${spot!.row}; step 5; ${fill}; step ${3 * DAY}`);
    const save = JSON.parse(JSON.stringify(saveGame(setup, made.game, made.console)));
    const back = restoreGame(checkSave(structuredClone(save)).save!);
    expect(back).toMatchObject({ mode: 'state', hash: save.hash });
    for (const x of [made.console, back.console]) x.exec(`step ${6 * DAY}`);
    expect(held(back.console, 'fish')).toBe(0);
    expect(back.console.sim.hash()).toBe(made.console.sim.hash());

    // A save from before knows nothing of ages in store.
    delete save.rules.storesSpoil;
    delete save.rules.spoilage;
    const old = checkSave(save).save!;
    expect(old.rules).toMatchObject({ storesSpoil: false });
    const config = rulesConfig(old.rules) as { production: unknown };
    expect(config.production).toEqual({ storesSpoil: false });
  });
});
