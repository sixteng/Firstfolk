import { describe, expect, it } from 'vitest';
import { runHeadless } from '../headless/runHeadless';
import { createGameSim } from '../sim/createGameSim';
import { SimConsole } from './simConsole';
import { parseStatements } from './words';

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
  const start = (seed = 7) => {
    const { sim } = createGameSim(seed);
    return new SimConsole(sim, { seed });
  };

  it('sends module commands through the command stream', () => {
    const c = start();
    expect(c.exec('add-stock tools 5; place woodcutter 10 12').ok).toBe(true);
    expect(c.exec('buildings').value).toEqual([]);
    c.exec('step');
    const [b] = c.exec('buildings').value as { type: string; col: number }[];
    expect(b).toMatchObject({ type: 'woodcutter', col: 10 });
    expect(c.exec('stock').value).toEqual([{ good: 'tools', stock: 5, keep: 0 }]);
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
    expect(c.sim.tick).toBe(0);
  });

  it('replays its history headlessly to the same state hash', () => {
    const c = start(11);
    c.exec('add-stock tools 5; place woodcutter 7 7; keep logs 10; step 40; place well 9 9; step 300');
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
    const { sim } = createGameSim(5);
    const c = new SimConsole(sim, { seed: 5 });
    expect(c.exec('found 20 20; house 22 20; step').ok).toBe(true);
    const [net] = c.exec('population').value as { network: number; pop: number; capacity: number }[];
    expect(net).toMatchObject({ network: 0, pop: 20, capacity: 26 });
    expect((c.exec('houses').value as unknown[]).length).toBe(2);
    // One network on the stand-in, so a migration has nowhere to go and changes nothing.
    expect(c.exec('migrate 0 1 5; step').ok).toBe(true);
    expect((c.exec('population').value as { pop: number }[])[0]!.pop).toBe(20);
    expect(c.exec('migrate 0 x 5').ok).toBe(false);
  });
});

describe('world console', () => {
  type Tile = { col: number; row: number };
  const start = (seed = 3) => new SimConsole(createGameSim(seed).sim, { seed });

  it('finds things on the map and changes them through commands', () => {
    const c = start();
    const tree = c.exec('find tree').value as Tile;
    expect(tree).not.toBeNull();
    const before = c.exec(`tile ${tree.col} ${tree.row}`).value as { tree: number; temperature: number };
    expect(before.tree).toBeGreaterThan(0);
    expect(typeof before.temperature).toBe('number');
    expect(c.exec(`fell ${tree.col} ${tree.row}`).ok).toBe(true);
    // Commands land on the next step.
    expect((c.exec(`tile ${tree.col} ${tree.row}`).value as { tree: number }).tree).toBe(before.tree);
    c.exec('step');
    expect((c.exec(`tile ${tree.col} ${tree.row}`).value as { tree: number }).tree).toBe(0);
    expect((c.exec('world-stats').value as { changedChunks: number }).changedChunks).toBeGreaterThan(0);

    c.exec(`plant ${tree.col} ${tree.row}; step`);
    const planted = c.exec(`tile ${tree.col} ${tree.row}`).value as { tree: number; treeGrowing: boolean };
    expect(planted).toMatchObject({ tree: 1, treeGrowing: true });
    expect((c.exec('world-stats').value as { treesGrowing: number }).treesGrowing).toBeGreaterThan(0);
  });

  it('mines deposits and catches fish', () => {
    const c = start();
    const kinds = ['stone', 'coal', 'iron-ore', 'salt', 'clay'];
    const found = kinds.map((k) => c.exec(`find ${k} 6520 5240 128`).value as Tile | null).find((t) => t);
    expect(found).toBeTruthy();
    const { col, row } = found!;
    const amount = (c.exec(`tile ${col} ${row}`).value as { deposit: { amount: number } }).deposit.amount;
    c.exec(`mine ${col} ${row} 1; step`);
    const after = (c.exec(`tile ${col} ${row}`).value as { deposit: { amount: number } | null }).deposit;
    expect(after?.amount ?? 0).toBe(amount - 1);

    const all = c.exec('fish').value as { bodies: number; stock: number };
    expect(all.bodies).toBeGreaterThan(0);
    // The lake or sea nearest the start.
    const water = c.exec('find water 6520 5240 64').value as Tile;
    const { waterBody: body, fish } = c.exec(`tile ${water.col} ${water.row}`).value as {
      waterBody: number;
      fish: number;
    };
    const one = c.exec(`fish ${body}`).value as { stock: number; cap: number };
    expect(one.stock).toBe(fish);
    expect(one.cap).toBeGreaterThanOrEqual(one.stock);
    expect(one.stock).toBeGreaterThan(0);
    c.exec(`catch ${body} 1; step`);
    expect((c.exec(`fish ${body}`).value as { stock: number }).stock).toBe(one.stock - 1);
  });

  it('summarises an area and rejects bad input without touching the game', () => {
    const c = start();
    const area = c.exec('area 6520 5240 3').value as { tiles: number; terrains: Record<string, number> };
    expect(area.tiles).toBe(37);
    expect(Object.values(area.terrains).reduce((a, b) => a + b, 0)).toBe(37);
    const hash = c.exec('hash').text;
    for (const line of [
      'find nothing-like-this',
      'area 1 1 99',
      'fish 0',
      'fell -1 0',
      'mine 1 1 x',
      'catch 0 1',
    ]) {
      expect(c.exec(line)).toMatchObject({ ok: false });
    }
    expect(c.exec('hash').text).toBe(hash);
  });
});

describe('headless runner', () => {
  it('runs a script and reports stats', () => {
    const report = runHeadless({ seed: 3, script: 'add-stock tools 2\nplace quarry 4 4', ticks: 50 });
    expect(report).toMatchObject({ ok: true, seed: 3, mods: [{ id: 'base' }] });
    expect(report.stats).toMatchObject({ tick: 50, 'production-stats': { buildings: 1 } });
  });

  it('stops at the first failing command', () => {
    const report = runHeadless({ seed: 3, script: 'step 5\nplace quarry\nstep 5' });
    expect(report.ok).toBe(false);
    expect(report.error).toMatch(/^place quarry: Missing <col>/);
    expect(report.stats['tick']).toBe(5);
  });
});
