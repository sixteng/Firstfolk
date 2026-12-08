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

describe('resources console', () => {
  it('finds, inspects and drains a resource, and replays the cheats', () => {
    const { sim } = createGameSim(5);
    const c = new SimConsole(sim, { seed: 5 });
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
  const start = () => new SimConsole(createGameSim(9).sim, { seed: 9 });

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
    c.exec('place smelter 5 5; step; building-ration 0 good; step');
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
