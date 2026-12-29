import type { ConfigLayer } from '@game/sim';
import type { TerritorySnapshot } from '@game/territory';
import type { RivalsSnapshot, RivalsState } from '@game/rivals';
import type { PathfindingService } from '@game/pathfinding';
import { hexDistance, offsetToAxial, type WorldService } from '@game/world';
import { describe, expect, it } from 'vitest';
import { SimConsole } from '../console/simConsole';
import { createGameSim, FOUND_AT_START } from './createGameSim';
import { startRules } from './difficulty';
import { mapConfig, NORMAL_MAP, NORMAL_RULES, rulesConfig } from './mapSettings';
import { checkSave, restoreGame, saveGame, startGame } from './saveGame';

const DAY = 600;
type Tile = { col: number; row: number };
const apart = (a: Tile, b: Tile) => hexDistance(offsetToAxial(a.col, a.row), offsetToAxial(b.col, b.row));

/** A game on a normal map with the switch on, unless `settings` say otherwise. */
function start(seed = 5, settings: ConfigLayer = {}, ticks = 10) {
  const rules = rulesConfig({ ...NORMAL_RULES, neighbour: true, raiders: 'off' });
  const { sim } = createGameSim(seed, [], [mapConfig(NORMAL_MAP), rules, FOUND_AT_START, settings]);
  const c = new SimConsole(sim, { seed });
  if (ticks > 0) ask(c, `step ${ticks}`);
  return c;
}
function ask(c: SimConsole, line: string): unknown {
  const r = c.exec(line);
  if (!r.ok) throw new Error(`${line}: ${r.text}`);
  return r.value;
}
const state = (c: SimConsole) => c.sim.stateOf<RivalsState>('rivals');
const seen = (c: SimConsole) => c.sim.snapshot().modules['rivals'] as RivalsSnapshot;
const land = (c: SimConsole) => c.sim.snapshot().modules['territory'] as TerritorySnapshot;
const owner = (c: SimConsole, t: Tile) => (ask(c, `tile-owner ${t.col} ${t.row}`) as { owner: number }).owner;
/** Lets them come now. */
function come(c: SimConsole): Tile {
  ask(c, 'neighbours-come');
  for (let t = 0; t < 4 * DAY && !state(c).town; t += 50) ask(c, 'step 50');
  const { col, row } = seen(c).town!;
  return { col, row };
}
const stock = (c: SimConsole, good: string) =>
  (ask(c, 'neighbours') as { goods: Record<string, number> }).goods[good] ?? 0;

describe('neighbours', () => {
  it('come on a day the seed picks in years 3 to 5, and nothing says so before', () => {
    const days = [1, 2, 3, 4, 5, 6].map((seed) => state(start(seed)).day);
    for (const day of days) {
      expect(day).toBeGreaterThanOrEqual(2 * 32);
      expect(day).toBeLessThan(5 * 32);
    }
    expect(new Set(days).size).toBeGreaterThan(3);
    expect(seen(start())).toEqual({ news: [] });
  });

  it('settle away from the player, with land of their own, and the player is told', () => {
    const c = start();
    const home = come(c);
    const hq = land(c).claims[0]!;
    expect(apart(home, hq) - hq.radius - 14).toBeGreaterThanOrEqual(24);
    expect(owner(c, home)).toBe(2);
    expect(land(c).borders.map((b) => b.owner)).toEqual([1, 2]);
    expect(seen(c).news).toMatchObject([{ kind: 'settled', ...home }]);
    expect(seen(c).town!.buildings).toMatchObject([{ type: 'hq', built: 100 }]);
    const { reason } = ask(c, `can-build house ${home.col + 4} ${home.row}`) as { reason: string };
    expect(reason).toBe('their-land');
  });

  it('settle elsewhere when the player already holds their place', () => {
    const left = come(start());
    const c = start();
    // The player's trading post stands where they would have lived.
    ask(c, 'milestone rank-hamlet; step');
    const hq = land(c).claims[0]!;
    const at = ask(c, `build-spot building:trade-house ${hq.col + 3} ${hq.row} 6`) as Tile;
    ask(c, `trade-house ${at.col} ${at.row}`);
    for (const g of ['planks 60', 'stone 30', 'bricks 8', 'bread 40', 'wooden-tools 4'])
      ask(c, `add-stock ${g}`);
    ask(c, `step ${2 * DAY}`);
    ask(c, `found-post 0 ${left.col} ${left.row}`);
    for (let t = 0; t < 12 * DAY && land(c).claims.length < 2; t += 50) ask(c, 'step 50');
    expect(owner(c, left)).toBe(1);
    const taken = come(c);
    expect(apart(taken, left)).toBeGreaterThan(30);
  });

  it('build somewhere else when a spot takes no building or would close them in', () => {
    for (const trouble of ['no door', 'shut in']) {
      const c = start();
      come(c);
      const services = (c.sim as unknown as { services: Map<string, unknown> }).services;
      const world = services.get('world') as WorldService;
      const pathfinding = services.get('pathfinding') as PathfindingService;
      const { occupy, vacate } = world;
      const { field } = pathfinding;
      let bad: Tile | null = null;
      let stands = false;
      world.occupy = (col, row, rotation) => {
        bad ??= { col, row };
        const here = bad.col === col && bad.row === row;
        if (here && trouble === 'no door') return -1;
        if (here) stands = true;
        return occupy(col, row, rotation);
      };
      world.vacate = (col, row) => {
        if (bad?.col === col && bad.row === row) stands = false;
        vacate(col, row);
      };
      pathfinding.field = (...args) =>
        stands ? Object.assign(Object.create(field(...args)), { costAt: () => -1 }) : field(...args);
      ask(c, `step ${DAY}`);
      expect(bad).not.toBeNull();
      expect(stands).toBe(false);
      const built = seen(c).town!.buildings.slice(1);
      expect(built).toHaveLength(1);
      expect(built[0]).not.toMatchObject(bad!);
    }
  });

  it('live off what they have: a building that is gone makes nothing more', () => {
    const grow = (without: string) => {
      const c = start();
      come(c);
      let made = 0;
      let last = stock(c, 'water');
      for (let day = 0; day < 40; day++) {
        ask(c, `step ${DAY}`);
        const b = seen(c).town!.buildings.find((x) => x.type === without && x.built === 100);
        if (b) ask(c, `neighbours-remove ${b.col} ${b.row}`);
        const now = stock(c, 'water');
        made += Math.max(0, now - last);
        last = now;
      }
      return made;
    };
    expect(grow('')).toBeGreaterThan(5);
    expect(grow('well')).toBe(0);
  }, 30_000);

  it('claim land with towers, only what nobody holds, and dig what lies in it', () => {
    const c = start();
    come(c);
    const mine = land(c).borders[0]!.edges.slice();
    ask(c, `step ${40 * DAY}`);
    const { buildings } = seen(c).town!;
    const towers = buildings.filter((b) => b.type === 'guard-tower' && b.built === 100);
    expect(towers.length).toBeGreaterThan(0);
    for (const b of buildings) expect(owner(c, b)).toBe(2);
    expect(land(c).borders[0]!.edges).toEqual(mine);
    expect(buildings.length).toBeGreaterThan(8);
  }, 30_000);

  it('starve and leave when they have nothing to eat, and their land is free again', () => {
    const c = start(5, {
      rivals: {
        goods: [{ good: 'planks', amount: 10 }],
        workplaces: [],
        demandLeast: 1_000_000,
        demandMost: 1_000_000,
      },
    });
    const home = come(c);
    ask(c, `step ${60 * DAY}`);
    expect(seen(c).town).toBeUndefined();
    expect(seen(c).news.map((n) => n.kind)).toEqual(['settled', 'left']);
    expect(owner(c, home)).toBe(0);
    expect(land(c).borders.map((b) => b.owner)).toEqual([1]);
  }, 30_000);

  it('go on the same after loading a save', () => {
    const c = start();
    come(c);
    ask(c, `step ${10 * DAY + 77}`);
    const again = start(5, {}, 0);
    again.sim.loadState(JSON.parse(JSON.stringify(c.sim.saveState())));
    expect(again.sim.hash()).toBe(c.sim.hash());
    // Looking at the game never changes it.
    seen(c);
    for (const x of [c, again]) ask(x, `step ${5 * DAY}`);
    expect(again.sim.hash()).toBe(c.sim.hash());
    expect(seen(again)).toEqual(seen(c));
  }, 30_000);

  it('come in new games, the Sandbox too, but not in older saves or without borders', () => {
    expect(NORMAL_RULES.neighbour).toBe(true);
    expect(startRules('sandbox').neighbour).toBe(true);
    expect(rulesConfig(NORMAL_RULES)['rivals']).toEqual({ enabled: true });
    expect(rulesConfig({ ...NORMAL_RULES, neighbour: false })['rivals']).toBeUndefined();
    expect(state(start(5, { territory: { enabled: false } })).day).toBe(0);

    const setup = { seed: 3, map: { ...NORMAL_MAP, size: 0 }, rules: { ...NORMAL_RULES, neighbour: false } };
    const made = startGame(setup);
    made.console.exec('step 50');
    const save = JSON.parse(JSON.stringify(saveGame(setup, made.game, made.console)));
    delete save.rules.neighbour;
    const modules = save.state.$o.modules.$a as { $o: { id: string } }[];
    save.state.$o.modules.$a = modules.filter((m) => m.$o.id !== 'rivals');
    expect(save.state.$o.modules.$a).toHaveLength(modules.length - 1);
    const old = checkSave(save).save!;
    expect(old.rules).toMatchObject({ neighbour: false });
    expect(restoreGame(old)).toMatchObject({ mode: 'state', hash: save.hash, warnings: [] });
  });
});
