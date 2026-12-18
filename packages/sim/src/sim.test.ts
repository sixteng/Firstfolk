import { describe, expect, it } from 'vitest';
import { intArg } from './consoleArgs';
import { Hasher } from './hash';
import { mergeConfig } from './config';
import { defineModule, type AnyModule } from './module';
import { modListHash, orderMods } from './mods';
import { Rng } from './rng';
import { Simulation, type Command } from './simulation';

describe('Rng', () => {
  it('gives the same sequence for the same seed', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    for (let i = 0; i < 1000; i++) expect(a.nextU32()).toBe(b.nextU32());
  });

  it('pins the first outputs so engine or code changes cannot slip through', () => {
    const r = new Rng(1);
    const first = [r.nextU32(), r.nextU32(), r.nextU32()];
    expect(first).toMatchInlineSnapshot(`
      [
        2116082026,
        554686676,
        546786923,
      ]
    `);
  });

  it('keeps nextInt in range', () => {
    const r = new Rng(7);
    for (let i = 0; i < 10_000; i++) {
      const v = r.nextInt(6);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(6);
    }
  });
});

describe('mergeConfig', () => {
  const defaults = { speed: 10, names: ['a', 'b'], nested: { x: 1, y: 2 } };

  it('applies layers in order, replacing arrays', () => {
    const merged = mergeConfig(defaults, { speed: 20, nested: { y: 5 } }, { names: ['c'], speed: 30 });
    expect(merged).toEqual({ speed: 30, names: ['c'], nested: { x: 1, y: 5 } });
    expect(defaults.speed).toBe(10);
  });

  it('rejects unknown keys and wrong types', () => {
    expect(() => mergeConfig(defaults, { sped: 1 })).toThrow(/Unknown config key "sped"/);
    expect(() => mergeConfig(defaults, { speed: 'fast' })).toThrow(/must be a number/);
  });
});

describe('orderMods', () => {
  it('loads dependencies first and breaks ties by id', () => {
    const mods = orderMods([
      { id: 'zeta', version: '1', dependencies: ['base'] },
      { id: 'alpha', version: '1', dependencies: ['base'] },
      { id: 'base', version: '1' },
    ]);
    expect(mods.map((m) => m.id)).toEqual(['base', 'alpha', 'zeta']);
    expect(modListHash(mods)).toBe(modListHash(orderMods([...mods].reverse())));
  });

  it('rejects missing dependencies and cycles', () => {
    expect(() => orderMods([{ id: 'a', version: '1', dependencies: ['b'] }])).toThrow(/missing/);
    expect(() =>
      orderMods([
        { id: 'a', version: '1', dependencies: ['b'] },
        { id: 'b', version: '1', dependencies: ['a'] },
      ]),
    ).toThrow(/cycle/);
  });
});

declare module './index' {
  interface Services {
    counter: { value(): number };
  }
  interface SimEvents {
    'test/counted': { value: number };
  }
}

/** A toy module: counts up each tick, adds random noise, accepts an "add" command. */
const counterModule = defineModule({
  id: 'counter',
  provides: ['counter'],
  defaults: { step: 1 },
  init: () => ({ value: new Int32Array(1), events: 0 }),
  provide: (state) => ({ counter: { value: () => state.value[0]! } }),
  tick(state, ctx) {
    state.value[0]! += ctx.config.step + ctx.rng.nextInt(3);
    if (ctx.tick % 10 === 0) ctx.emit('test/counted', { value: state.value[0]! });
  },
  commands: {
    'counter/add': (state, data) => {
      if (typeof data === 'number' && Number.isInteger(data)) state.value[0]! += data;
    },
  },
  on: {
    'test/counted': (state) => {
      state.events++;
    },
  },
  hash: (state, h: Hasher) => h.bytes(state.value).u32(state.events),
});

const readerModule = defineModule({
  id: 'reader',
  needs: ['counter'],
  defaults: {},
  init: () => ({ seen: 0 }),
  tick(state, ctx) {
    state.seen = ctx.service('counter').value();
  },
  hash: (state, h) => h.i32(state.seen),
});

function run(seed: number, commands: Command[], ticks = 500) {
  const sim = new Simulation({
    seed,
    modules: [counterModule, readerModule],
    config: [{ counter: { step: 2 } }],
  });
  for (const c of commands) sim.enqueue(c);
  for (let i = 0; i < ticks; i++) sim.step();
  return sim;
}

describe('Simulation', () => {
  const commands: Command[] = [
    { tick: 5, player: 1, type: 'counter/add', data: 100 },
    { tick: 5, player: 0, type: 'counter/add', data: 7 },
    { tick: 9, player: 0, type: 'unknown/command' },
  ];

  it('is deterministic: same seed and commands give the same hash', () => {
    expect(run(1, commands).hash()).toBe(run(1, commands).hash());
  });

  it('leaves an unhashed module out of the hash', () => {
    const watcher = defineModule({
      id: 'watcher',
      needs: ['counter'],
      defaults: {},
      unhashed: true,
      init: () => ({ seen: 0 }),
      tick(state, ctx) {
        state.seen = ctx.service('counter').value();
      },
      hash: (state, h) => h.i32(state.seen),
    });
    const sim = new Simulation({
      seed: 1,
      modules: [counterModule, readerModule, watcher],
      config: [{ counter: { step: 2 } }],
    });
    for (const c of commands) sim.enqueue(c);
    for (let i = 0; i < 500; i++) sim.step();
    expect(sim.stateOf<{ seen: number }>('watcher').seen).toBeGreaterThan(0);
    expect(sim.hash()).toBe(run(1, commands).hash());
  });

  it('changes the hash when the seed or the commands change', () => {
    const base = run(1, commands).hash();
    expect(run(2, commands).hash()).not.toBe(base);
    expect(run(1, commands.slice(1)).hash()).not.toBe(base);
  });

  it('applies config layers, commands, services and events', () => {
    const sim = run(1, commands, 50);
    const counter = sim.stateOf<{ value: Int32Array; events: number }>('counter');
    expect(counter.events).toBe(5);
    // step 2 plus noise 0..2 per tick, plus 107 from commands.
    expect(counter.value[0]).toBeGreaterThanOrEqual(50 * 2 + 107);
    expect(counter.value[0]).toBeLessThanOrEqual(50 * 4 + 107);
    expect(sim.stateOf<{ seen: number }>('reader').seen).toBe(counter.value[0]);
  });

  it('rejects modules whose needs are not met, and commands in the past', () => {
    expect(() => new Simulation({ seed: 1, modules: [readerModule] })).toThrow(/needs "counter"/);
    const sim = run(1, [], 3);
    expect(() => sim.enqueue({ tick: 1, player: 0, type: 'counter/add' })).toThrow(/in the past/);
  });
});

describe('console commands and queries', () => {
  const consoleModule = defineModule({
    ...counterModule,
    console: {
      add: { help: 'Add to the counter', command: 'counter/add', parse: (args) => intArg(args, 0, 'amount') },
    },
    queries: {
      value: { help: 'Counter value', stat: true, run: (state) => state.value[0] },
      noisy: { help: 'Breaks the rules', run: (_state, _args, ctx) => ctx.rng.nextInt(3) },
    },
  });
  const make = (modules: AnyModule[] = [consoleModule]) => new Simulation({ seed: 1, modules });

  it('lists what modules register', () => {
    expect(
      make()
        .consoleEntries()
        .map((e) => [e.name, e.module, e.kind, e.stat]),
    ).toEqual([
      ['add', 'counter', 'command', false],
      ['noisy', 'counter', 'query', false],
      ['value', 'counter', 'query', true],
    ]);
  });

  it('turns words into a sim command, and checks them', () => {
    const sim = make();
    expect(sim.consoleCommand('add', ['5'])).toEqual({ type: 'counter/add', data: 5 });
    expect(() => sim.consoleCommand('add', ['x'])).toThrow(/integer/);
    expect(() => sim.consoleCommand('value', [])).toThrow(/No console command/);
  });

  it('runs queries without changing the state hash', () => {
    const sim = make();
    sim.step();
    const hash = sim.hash();
    expect(sim.query('value', [])).toBe(sim.stateOf<{ value: Int32Array }>('counter').value[0]);
    expect(sim.hash()).toBe(hash);
    expect(() => sim.query('noisy', [])).toThrow(/drew from ctx.rng/);
  });

  it('rejects clashing names and bindings to commands nobody handles', () => {
    const other = defineModule({
      ...readerModule,
      id: 'other',
      needs: [],
      queries: { value: { help: '', run: () => 0 } },
    });
    expect(() => make([consoleModule, other])).toThrow(/is used by "counter" and "other"/);
    const dangling = defineModule({
      ...consoleModule,
      console: { add: { help: '', command: 'counter/nope', parse: () => 0 } },
    });
    expect(() => make([dangling])).toThrow(/sends "counter\/nope"/);
  });
});
