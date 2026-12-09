import { describe, expect, it } from 'vitest';
import { runHeadless } from '../headless/runHeadless';
import { createGameSim, FOUND_AT_START, type GameMod } from '../sim/createGameSim';
import { NORMAL_MAP } from '../sim/mapSettings';
import { startGame } from '../sim/saveGame';
import { SimConsole } from './simConsole';
import { parseStatements } from './words';

/** A tile near the start the build rules allow, as "col row". */
const spot = (c: SimConsole, kind = 'building') => {
  const t = c.exec(`build-spot ${kind}`).value as { col: number; row: number };
  return `${t.col} ${t.row}`;
};

/** A console on a new game whose player has founded the HQ on the start, as the first command. */
const founded = (seed: number, mods: GameMod[] = []) => {
  // A new game as the browser and the headless runner start it, so history replays there.
  const c = startGame({ seed, map: { ...NORMAL_MAP } }, {}, mods).console;
  const [home] = (c.exec('map').value as { starts: { col: number; row: number }[] }).starts;
  c.exec(`found ${home!.col} ${home!.row}; step`);
  return c;
};

describe('console parsing', () => {
  it('splits statements on lines and ;, keeps quotes, drops comments', () => {
    const st = parseStatements(
      'place woodcutter 1 2; keep "x y" 3 # note\n\n# whole line\nsend a/b {"k":"#;"}',
    );
    expect(st.map((s) => [s.name, s.args])).toEqual([
      ['place', ['woodcutter', '1', '2']],
      ['keep', ['x y', '3']],
      ['send', ['a/b', '{"k":"#;"}']],
    ]);
    expect(st[2]!.rest).toBe('a/b {"k":"#;"}');
    expect(() => parseStatements('say "open')).toThrow(/Unclosed/);
  });
});

describe('sim console', () => {
  const start = (seed = 7) => founded(seed);

  it('sends module commands through the command stream', () => {
    const c = start();
    const at = spot(c);
    expect(c.exec(`add-stock tools 5; place woodcutter ${at}`).ok).toBe(true);
    expect(c.exec('buildings').value).toEqual([]);
    c.exec('step');
    const [b] = c.exec('buildings').value as { type: string; col: number }[];
    expect(b).toMatchObject({ type: 'woodcutter', col: Number(at.split(' ')[0]) });
    // Base game: the HQ holds 16 tools; every good has a line of Min 20 = Max 20
    // until the player sets one.
    expect(c.exec('stock').value).toContainEqual({ good: 'tools', stock: 21, min: 20, max: 20 });
  });

  it('reports bad input without touching the game', () => {
    const c = start();
    const hash = c.exec('hash').text;
    for (const line of ['place woodcutter x 1', 'nonsense', 'send a/b {bad', 'step -1', 'tile 99999 0']) {
      expect(c.exec(line)).toMatchObject({ ok: false });
    }
    expect(c.exec('hash').text).toBe(hash);
    // A run stops at the first error.
    expect(c.exec('nonsense; step 5').ok).toBe(false);
    expect(c.sim.tick).toBe(1);
  });

  it('replays its history headlessly to the same state hash', () => {
    const c = start(11);
    c.exec(`add-stock tools 5; place woodcutter ${spot(c)}; line logs 10 10; step 40`);
    c.exec(`place well ${spot(c)}; step 300`);
    expect((c.exec('buildings').value as unknown[]).length).toBe(2);
    // A UI command, scheduled ahead like the worker does.
    c.send('production/setWorkers', { id: 0, count: 0 }, 2);
    c.exec('step 100');
    const report = runHeadless({ seed: 11, script: c.exec('history').text });
    expect(report.ok).toBe(true);
    expect(report.stats['tick']).toBe(c.sim.tick);
    expect(report.stats['hash']).toBe(c.exec('hash').text);
  });
});

describe('population console', () => {
  it('founds a settlement, places houses and reports per network', () => {
    // Houses stand at once here (construction.test.ts builds them).
    const { sim } = createGameSim(5, [
      {
        id: 'instant-houses',
        version: '0.0.0',
        title: 'Houses without construction',
        dependencies: ['base'],
        config: { population: { constructHouses: false } },
      },
    ]);
    const c = new SimConsole(sim, { seed: 5 });
    expect(c.exec('population').value).toEqual([]);
    const [home] = (c.exec('map').value as { starts: { col: number; row: number }[] }).starts;
    const { col, row } = home!;
    expect(c.exec(`found ${col} ${row}; step; house ${col + 4} ${row}; step`).ok).toBe(true);
    const [net] = c.exec('population').value as { network: number; pop: number; capacity: number }[];
    // 20 quarters in the HQ, its 8 porter bunks and a 6-bed house.
    expect(net).toMatchObject({ network: 0, pop: 20, capacity: 34 });
    expect((c.exec('houses').value as unknown[]).length).toBe(2);
    // Only one network, so a migration has nowhere to go and changes nothing.
    expect(c.exec('migrate 0 1 5; step').ok).toBe(true);
    expect((c.exec('population').value as { pop: number }[])[0]!.pop).toBe(20);
    expect(c.exec('migrate 0 x 5').ok).toBe(false);
  });
});

describe('world console', () => {
  type Tile = { col: number; row: number };
  type TileInfo = {
    tree: number;
    treeGrowing: boolean;
    temperature: number;
    moisture: number;
    waterBody: number;
    fish: number | null;
    deposit: { kind: string; amount: number } | null;
  };
  const start = (seed = 3) => {
    const c = startGame({ seed, map: { ...NORMAL_MAP } }).console;
    const [home] = (c.exec('map').value as { starts: Tile[] }).starts;
    return { c, home: home! };
  };
  const tile = (c: SimConsole, t: Tile) => c.exec(`tile ${t.col} ${t.row}`).value as TileInfo;

  it('finds trees, deposits and water, and shows what changes on them', () => {
    const { c, home } = start();
    // Only the HQ's levelled pad has changed the generated map so far.
    const changedAtStart = (c.exec('world-stats').value as { changedChunks: number }).changedChunks;
    expect(changedAtStart).toBeLessThanOrEqual(2);

    // `find` searches around the first start by default.
    const tree = c.exec('find tree').value as Tile & { distance: number };
    expect(tree).toMatchObject(c.exec(`find tree ${home.col} ${home.row}`).value as Tile);
    expect(tile(c, tree).tree).toBeGreaterThan(0);
    expect(typeof tile(c, tree).temperature).toBe('number');
    c.exec(`fell-tree ${tree.col} ${tree.row}; step`);
    expect(tile(c, tree).tree).toBe(0);
    expect((c.exec('world-stats').value as { changedChunks: number }).changedChunks).toBeGreaterThanOrEqual(
      Math.max(1, changedAtStart),
    );
    if (!tile(c, tree).treeGrowing) c.exec(`plant-tree ${tree.col} ${tree.row}; step`);
    expect(tile(c, tree).treeGrowing).toBe(true);
    expect((c.exec('world-stats').value as { treesGrowing: number }).treesGrowing).toBeGreaterThan(0);

    const kinds = (c.exec('map').value as { depositKinds: string[] }).depositKinds;
    const ore = kinds
      .map((k) => c.exec(`find ${k} ${home.col} ${home.row} 128`).value as Tile | null)
      .find((t) => t);
    expect(ore).toBeTruthy();
    expect(tile(c, ore!).deposit!.amount).toBeGreaterThan(0);

    const water = c.exec(`find water ${home.col} ${home.row} 128`).value as Tile;
    const { waterBody, fish } = tile(c, water);
    expect(waterBody).toBeGreaterThan(0);
    expect(fish).toBeGreaterThan(0);
    const { stock, cap } = (c.exec('world-stats').value as { fish: { stock: number; cap: number } }).fish;
    expect(cap).toBeGreaterThanOrEqual(stock);
    c.exec(`catch-fish ${waterBody} 1; step`);
    expect(tile(c, water).fish).toBe(fish! - 1);
    expect((c.exec('world-stats').value as { fish: { stock: number } }).fish.stock).toBe(stock - 1);
  });

  it('summarises an area and rejects bad input without touching the game', () => {
    const { c, home } = start();
    const area = c.exec(`area ${home.col} ${home.row} 3`).value as {
      tiles: number;
      terrains: Record<string, number>;
    };
    expect(area.tiles).toBe(37);
    expect(Object.values(area.terrains).reduce((a, b) => a + b, 0)).toBe(37);
    const hash = c.exec('hash').text;
    for (const line of [
      'find nothing-like-this',
      'find tree 1 1 999',
      'area 1 1 99',
      'area -1 0',
      'tile 1',
    ]) {
      expect(c.exec(line)).toMatchObject({ ok: false });
    }
    expect(c.exec('hash').text).toBe(hash);
  });
});

describe('resources console', () => {
  it('finds, inspects and drains a resource, and replays the cheats', () => {
    const c = founded(5);
    const [start] = (c.exec('map').value as { starts: { col: number; row: number }[] }).starts;
    const { col, row } = start!;
    expect((c.exec('resources').value as { name: string }[]).map((r) => r.name)).toContain('forest');

    const tree = c.exec(`find-resource forest ${col} ${row}`).value as { col: number; row: number };
    expect(tree).not.toBeNull();
    const before = c.exec(`resource forest ${tree.col} ${tree.row}`).value as {
      canWork: boolean;
      left: number;
    };
    expect(before.canWork).toBe(true);
    expect(c.exec(`fell-tree ${tree.col} ${tree.row}; step`).ok).toBe(true);
    const after = c.exec(`resource forest ${tree.col} ${tree.row}`).value as { left: number };
    expect(after.left).toBe(before.left - 1);
    expect(c.exec(`plant-tree ${tree.col} ${tree.row}; step`).ok).toBe(true);
    expect((c.exec(`tile ${tree.col} ${tree.row}`).value as { tree: number }).tree).toBe(1);

    expect(c.exec('resource gold 1 1')).toMatchObject({ ok: false });
    expect(c.exec('mine 1 1 x')).toMatchObject({ ok: false });

    const replay = runHeadless({ seed: 5, script: c.exec('history').text });
    expect(replay.stats['hash']).toBe(c.exec('hash').text);
  });
});

describe('production console', () => {
  const start = () => founded(9);

  it('sets ration caps and blocked inputs per network, and shows them', () => {
    const c = start();
    expect(c.exec('ration smelter fine; block-input bakery coal on; step').ok).toBe(true);
    const settings = c.exec('production-settings').value as {
      rationCaps: Record<string, string>;
      blocked: unknown[];
    };
    expect(settings.rationCaps['smelter']).toBe('fine');
    expect(settings.rationCaps['quarry']).toBe('simple');
    expect(settings.blocked).toEqual([{ building: 'bakery', good: 'coal' }]);
    expect(c.exec('production-settings 1').value).toMatchObject({ network: 1, blocked: [] });
    expect(c.exec('block-input bakery coal off; step').ok).toBe(true);
    expect((c.exec('production-settings').value as { blocked: unknown[] }).blocked).toEqual([]);
    expect(c.exec('block-input bakery coal maybe').ok).toBe(false);
  });

  it("overrides one building's ration cap and hands it back to the network", () => {
    const c = start();
    c.exec(`unlock smelter; place smelter ${spot(c)}; step; building-ration 0 good; step`);
    expect(c.exec('building 0').value).toMatchObject({ type: 'smelter', rationOverride: 'good' });
    c.exec('building-ration 0 network; step');
    expect(c.exec('building 0').value).toMatchObject({ rationOverride: null });
    expect(c.exec('building-ration 0').ok).toBe(false);
  });

  it('lists recipes and checks the loaded data', () => {
    const c = start();
    expect(c.exec('recipes bakery').value).toEqual([
      {
        id: 'bread',
        building: 'bakery',
        workTicks: 400,
        inputs: ['1 flour', '1 water', '1 coal | 1 charcoal | 2 firewood'],
        outputs: '2 bread',
      },
    ]);
    const data = c.exec('production-data').value as { issues: string[]; steps: Record<string, number> };
    expect(data.issues.filter((i) => i.startsWith('error'))).toEqual([]);
    expect(data.steps['tools']).toBe(3);
  });
});

describe('headless runner', () => {
  it('runs a script and reports stats', () => {
    const c = founded(3);
    const at = c.exec('build-spot building').value as { col: number; row: number };
    const script = `${c.exec('history').text}\nadd-stock tools 2\nplace quarry ${at.col} ${at.row}`;
    const report = runHeadless({ seed: 3, script, ticks: 50 });
    expect(report).toMatchObject({ ok: true, seed: 3, mods: [{ id: 'base' }] });
    expect(report.stats).toMatchObject({ tick: 51, 'production-stats': { buildings: 1 } });
  });

  it('stops at the first failing command', () => {
    const report = runHeadless({ seed: 3, script: 'step 5\nplace quarry\nstep 5' });
    expect(report.ok).toBe(false);
    expect(report.error).toMatch(/^place quarry: Missing <col>/);
    expect(report.stats['tick']).toBe(5);
  });
});

describe('logistics and pathfinding console', () => {
  it('places depots and reports networks, piles, jobs, wear and routes', () => {
    const sim = createGameSim(
      2,
      [
        {
          id: 'small-flat',
          version: '0.0.0',
          title: 'Small flat test map',
          dependencies: ['base'],
          config: {
            world: { widthChunks: 2, heightChunks: 2, generator: 'flat' },
            logistics: { constructDepots: false },
          },
        },
      ],
      [FOUND_AT_START],
    ).sim;
    const c = new SimConsole(sim, { seed: 2 });
    expect(c.exec('depot 52 64; step').ok).toBe(true);
    const depots = c.exec('depots').value as { id: number; network: number }[];
    expect(depots.map((d) => d.network)).toEqual([0, 0]);
    expect(c.exec('line logs 5 5; porters 1 2; priority 1 3; upgrade-depot 1; step').ok).toBe(true);
    const [net] = c.exec('networks').value as {
      depots: number[];
      lines: Record<string, { min: number; max: number }>;
    }[];
    expect(net).toMatchObject({ depots: [0, 1], lines: { logs: { min: 5, max: 5 } } });
    for (const q of [
      'piles',
      'requests',
      'jobs',
      'jobs 0',
      'wear 40 64 2',
      'profiles',
      'move-cost 40 64',
      'network-stats',
    ]) {
      expect(c.exec(q).ok, q).toBe(true);
    }
    const route = c.exec('route 40 64 50 64').value as { found: boolean; steps: number; cost: number };
    expect(route.found).toBe(true);
    expect(route.steps).toBeGreaterThanOrEqual(10);
    expect(route.cost).toBeGreaterThan(0);
    expect(c.exec('move-cost 40 64').value).toHaveLength(6);
    expect(c.exec('route 1 1 2 2 boat').ok).toBe(false);
    expect(c.exec('remove-depot 1; step').ok).toBe(true);
    expect(c.exec('depots').value).toHaveLength(1);
  });
});
