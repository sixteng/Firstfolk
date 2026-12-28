import type { MilitarySnapshot } from '@game/military';
import { describe, expect, it } from 'vitest';
import type { TerritorySnapshot } from '@game/territory';
import type { WorldSnapshot, WorldState } from '@game/world';
import { hashHex } from '../console/simConsole';
import { runHeadless } from '../headless/runHeadless';
import { encodeMapCode, MAP_OPTIONS, NORMAL_MAP, parseMapCode, type MapSettings } from './mapSettings';
import { difficultyConfig, type Difficulty } from './difficulty';
import { worldFingerprint } from './worldFingerprint';
import soldiersSave from './saves/soldiers-before-raiders.json';
import {
  checkSave,
  restoreGame,
  saveGame,
  SNAPSHOT_CLASSES,
  startGame,
  type GameSetup,
  type SaveGame,
} from './saveGame';

const SMALL: MapSettings = { ...NORMAL_MAP, size: 0 };

/** A short game with a few buildings placed near the start, as a player would. */
function playSome(setup: GameSetup, ticks: number) {
  const { game, console } = startGame(setup);
  const start = (game.sim.snapshot().modules['world'] as WorldSnapshot).starts![0]!;
  const lines = [
    `found ${start.col} ${start.row}`,
    `depot ${start.col + 6} ${start.row}`,
    `house ${start.col + 2} ${start.row + 3}`,
    `place woodcutter ${start.col - 3} ${start.row + 2}`,
    `place sawmill ${start.col + 3} ${start.row - 2}`,
    `trade-house ${start.col + 4} ${start.row + 3}`,
    'line planks 20 20',
  ];
  console.step(40);
  for (const line of lines) {
    // Some placements may land on water on some maps; the command is still recorded.
    console.exec(line);
    console.step(97);
  }
  // A command that is scheduled but has not run yet when the game is saved.
  console.send('network/setKeep', { good: 'logs', amount: 12, network: 0 }, 5);
  console.step(ticks);
  return { game, console };
}

describe('save and load', () => {
  it('brings soldiers from before the raiders up to date', () => {
    // Made with main afef1a8: two soldiers in a barracks, two walking to a watchtower.
    const { save, problem } = checkSave(structuredClone(soldiersSave));
    expect(problem).toBeNull();
    const { game, console, mode, hash } = restoreGame(save!);
    expect(mode).toBe('state');
    expect(hash).toBe(save!.hash);
    const army = () => game.sim.snapshot().modules['military'] as MilitarySnapshot;
    expect(army().men).toMatchObject([
      { id: 0, duty: 'posting', hits: 0 },
      { id: 1, duty: 'posting', hits: 0 },
      { id: 2, hits: 0 },
      { id: 3, hits: 0 },
    ]);
    // Nobody went hungry in the save, and nobody does now.
    for (const x of army().men) expect(x.fieldTicks).toBeGreaterThan(0);
    const soldiers = game.sim.stateOf<{ soldiers: { fed: number }[] }>('military').soldiers;
    for (const x of soldiers) expect(x.fed).toBeGreaterThan(0);
    // It saves and loads again as a game of today.
    const again = restoreGame(JSON.parse(JSON.stringify(saveGame(save!, game, console))) as SaveGame);
    expect(again.mode).toBe('state');
    console.step(3000);
    again.console.step(3000);
    expect(hashHex(again.game.sim.hash())).toBe(hashHex(game.sim.hash()));
    expect(army().posts[1]).toMatchObject({ type: 'watchtower', soldiers: 2, holding: true });
    for (const x of soldiers) expect(Number.isInteger(x.fed)).toBe(true);
  });

  it('lets a game from before the armourer build one at Village, and keeps its settings', () => {
    const { save } = checkSave(structuredClone(soldiersSave));
    const { game, console: c } = restoreGame(save!);
    const locked = () =>
      (c.exec('unlocks').value as { locked: { building: string }[] }).locked.map((l) => l.building);
    expect(locked()).toContain('armourer');
    const types = (c.exec('building-types').value as { id: string }[]).map((t) => t.id);
    expect(types).toContain('armourer');
    const buildings = c.exec('buildings').value as { type: string }[];
    expect(buildings.every((b) => types.includes(b.type))).toBe(true);
    c.exec('milestone rank-village; step 11');
    expect(locked()).not.toContain('armourer');
    const again = restoreGame(JSON.parse(JSON.stringify(saveGame(save!, game, c))) as SaveGame);
    expect(again).toMatchObject({ mode: 'state' });
  });

  it('keeps blocked goods and food settings when a new good and building come in before them', () => {
    const setup = { seed: 4242, map: SMALL };
    const { game, console: c } = playSome(setup, 50);
    c.exec('block-input bakery firewood on; block-input weaponsmith coal on; ration sawmill good; step');
    const settings = c.exec('production-settings').value as { blocked: unknown[] };
    expect(settings.blocked).toHaveLength(2);
    const later = startGame(setup, {}, [
      {
        id: 'amber',
        version: '1',
        dependencies: ['base'],
        production: {
          goods: [{ id: 'amber', name: 'Amber' }],
          buildings: [{ id: 'amber-digger', name: 'Amber digger', maxWorkers: 1 }],
          recipes: [{ id: 'amber', building: 'amber-digger', outputs: [{ good: 'amber', amount: 1 }] }],
        },
      },
    ]);
    later.game.sim.loadState(game.sim.saveState(SNAPSHOT_CLASSES), SNAPSHOT_CLASSES);
    const now = later.console.exec('production-settings').value as { rationCaps: object };
    expect(now).toMatchObject({ ...settings, rationCaps: { sawmill: 'good', 'amber-digger': 'simple' } });
    const types = later.console.exec('building-types').value as { id: string }[];
    expect(types.map((t) => t.id)).toContain('amber-digger');
  });

  it('replays a saved game to the same state hash', () => {
    const setup = { seed: 4242, map: SMALL };
    const { game, console } = playSome(setup, 800);
    const save = saveGame(setup, game, console);
    expect(save.commands.length).toBeGreaterThanOrEqual(5);

    // Saves go through JSON (files) and structured clone (IndexedDB).
    const fromFile = checkSave(JSON.parse(JSON.stringify(save)));
    expect(fromFile.problem).toBeNull();
    const progress: number[] = [];
    const restored = restoreGame(fromFile.save!, (done) => progress.push(done));
    expect(restored.warnings).toEqual([]);
    expect(restored.hash).toBe(save.hash);
    expect(restored.game.sim.tick).toBe(save.tick);
    expect(progress.at(-1)).toBe(save.tick);

    // Both games go on the same way, and saving the restored one gives the same save.
    console.step(300);
    restored.console.step(300);
    expect(hashHex(restored.game.sim.hash())).toBe(hashHex(game.sim.hash()));
    expect(saveGame(setup, restored.game, restored.console).commands).toEqual(
      saveGame(setup, game, console).commands,
    );
  });

  it('loads from the saved state, with the same future as the game it came from', () => {
    const setup = { seed: 31337, map: SMALL };
    const { game, console } = playSome(setup, 2500);
    // Look at some chunks far away, as the camera would: they must not end up in the save.
    const world = game.sim.stateOf<{ layers: { ensureChunk(c: number): void } }>('world');
    for (let c = 0; c < 40; c++) world.layers.ensureChunk(c);
    const text = JSON.stringify(saveGame(setup, game, console));
    // Porters' cost fields are class instances made during play.
    expect(text).toContain('"$c":"CostField"');
    expect(text.length).toBeLessThan(2_000_000);
    const save = JSON.parse(text) as SaveGame;
    expect(save.state).toBeDefined();

    let reported = 0;
    const restored = restoreGame(save, (done) => (reported = done));
    expect(restored.mode).toBe('state');
    expect(restored.warnings).toEqual([]);
    expect(restored.hash).toBe(save.hash);
    expect(reported).toBe(save.tick);
    // The renderer needs the terrain names again in the loaded game's first snapshot.
    const first = restored.game.sim.snapshot().modules['world'] as WorldSnapshot;
    expect(first.terrains?.length).toBeGreaterThan(0);
    // A new command after loading, in both games.
    for (const c of [console, restored.console]) {
      c.send('network/setKeep', { good: 'stone', amount: 30, network: 0 }, 3);
    }
    for (let i = 0; i < 6; i++) {
      console.step(1000);
      restored.console.step(1000);
      expect(hashHex(restored.game.sim.hash())).toBe(hashHex(game.sim.hash()));
    }
    // Saving the loaded game again gives the same state as saving the original.
    expect(JSON.stringify(saveGame(setup, restored.game, restored.console))).toBe(
      JSON.stringify(saveGame(setup, game, console)),
    );
  });

  it('keeps only changed map chunks in the save', () => {
    const setup = { seed: 5, map: SMALL };
    const { game, console } = playSome(setup, 10);
    const layers = game.sim.stateOf<{ layers: { ensureChunk(c: number): void } }>('world').layers;
    const before = JSON.stringify(saveGame(setup, game, console).state).length;
    for (let c = 0; c < 200; c++) layers.ensureChunk(c);
    const after = JSON.stringify(saveGame(setup, game, console).state).length;
    expect(after).toBe(before);
  });

  it('verify mode replays from the start to the same game', () => {
    const setup = { seed: 77, map: SMALL };
    const { game, console } = playSome(setup, 600);
    const save = saveGame(setup, game, console);
    const replayed = restoreGame(save, undefined, {}, 'replay');
    expect(replayed.mode).toBe('replay');
    expect(replayed.hash).toBe(save.hash);
  });

  it('falls back to replaying when the saved state is broken, and loads version 1 saves', () => {
    const setup = { seed: 78, map: SMALL };
    const { game, console } = playSome(setup, 300);
    const save = saveGame(setup, game, console);
    const broken = restoreGame({ ...save, state: { $i: 0, $o: {} } });
    expect(broken.mode).toBe('replay');
    expect(broken.hash).toBe(save.hash);
    expect(broken.warnings.join(' ')).toContain('did not load');
    const { state: _state, ...v1 } = { ...save, version: 1 as const };
    expect(checkSave(v1).problem).toBeNull();
    const old = restoreGame(v1);
    expect(old.mode).toBe('replay');
    expect(old.hash).toBe(save.hash);
  });

  it('warns when the replay does not reach the saved state', () => {
    const setup = { seed: 9, map: SMALL };
    const { game, console } = playSome(setup, 10);
    const save = { ...saveGame(setup, game, console), hash: '00000000' };
    const warnings = restoreGame(save).warnings.join(' ');
    expect(warnings).toContain('did not load');
    expect(warnings).toContain('differs from the saved one');
  });

  it('rejects things that are not saves', () => {
    expect(checkSave(null).problem).toBe('Not a save file.');
    expect(checkSave({ format: 'other' }).problem).toBe('Not a Firstfolk save file.');
    const setup = { seed: 1, map: SMALL };
    const { game, console } = startGame(setup);
    const save = saveGame(setup, game, console);
    expect(checkSave(save).problem).toBeNull();
    expect(checkSave({ ...save, map: { ...SMALL, size: 9 } }).problem).toContain('map settings');
    expect(checkSave({ ...save, commands: [{ type: 'x' }] }).problem).toContain('broken command');
  });
});

describe('the land a game was made with', () => {
  const landOf = (save: SaveGame) => {
    const { game } = restoreGame(save);
    const { hqRadius } = game.sim.snapshot().modules['territory'] as TerritorySnapshot;
    const world = game.sim.stateOf<WorldState>('world');
    const start = world.starts[0]!;
    let stone = 0;
    for (let row = start.row - 12; row <= start.row + 12; row++)
      for (let col = start.col - 12; col <= start.col + 12; col++) {
        const d = world.deposits.get(col, row);
        if (d !== undefined && d >>> 16 === 0) stone += d & 0xffff;
      }
    return { hqRadius, stone };
  };

  it('is smaller deposits and a smaller home today, and stays in the save', () => {
    const setup = { seed: 4242, map: SMALL };
    const { game, console } = playSome(setup, 10);
    const save = saveGame(setup, game, console);
    expect(save.startedWith).toEqual({ depositPercent: 20, startStonePercent: 25, hqRadius: 19 });
    expect(landOf(save).hqRadius).toBe(19);
  });

  it('comes back as it was for a save from before the change', () => {
    const setup = { seed: 4242, map: SMALL };
    const before = { ...setup, startedWith: { depositPercent: 100, startStonePercent: 100, hqRadius: 30 } };
    const { game, console } = playSome(before, 10);
    const { startedWith: _, ...old } = JSON.parse(
      JSON.stringify(saveGame(before, game, console)),
    ) as SaveGame;
    const { save, problem } = checkSave(old);
    expect(problem).toBeNull();
    expect(save!.startedWith).toEqual({ depositPercent: 100, startStonePercent: 100, hqRadius: 30 });
    const restored = restoreGame(save!);
    expect(restored.mode).toBe('state');
    expect(restored.hash).toBe(save!.hash);
    const now = startGame(setup);
    const then = landOf(save!);
    const today = landOf(saveGame(setup, now.game, now.console));
    expect(then.hqRadius).toBe(30);
    expect(then.stone).toBeGreaterThan(today.stone * 10);
    // Saved again, it still knows.
    expect(saveGame(save!, restored.game, restored.console).startedWith).toEqual(save!.startedWith);
  });

  it('is the very map those saves were made on (the map pinned before the change)', () => {
    const startedWith = { depositPercent: 100, startStonePercent: 100, hqRadius: 30 };
    const map = worldFingerprint({ seed: 1, map: { ...NORMAL_MAP }, startedWith }, 0);
    expect(map.chunks).toBe('df9b6d44');
  }, 30_000);

  it('rejects broken sizes', () => {
    const setup = { seed: 1, map: SMALL };
    const { game, console } = startGame(setup);
    const save = saveGame(setup, game, console);
    for (const startedWith of [null, {}, { ...save.startedWith, depositPercent: 0 }, { depositPercent: 20 }])
      expect(checkSave({ ...save, startedWith }).problem).toContain('deposit or border');
  });

  it('holds more on Easy than on Normal, and less on Hard', () => {
    const percent = (d: Difficulty) =>
      (difficultyConfig(d)['world'] as { generation?: { depositPercent: number } } | undefined)?.generation
        ?.depositPercent ?? 20;
    expect(percent('easy')).toBeGreaterThan(percent('normal'));
    expect(percent('hard')).toBeLessThan(percent('normal'));
  });
});

describe('headless runs from a seed code', () => {
  it('replay a game with map settings to the same hash', () => {
    const setup = { seed: 2024, map: { ...SMALL, water: 2, climate: 3 } };
    const { game, console } = playSome(setup, 200);
    const script = console.replayScript();
    const code = encodeMapCode(setup.seed, setup.map);
    expect(script).toContain(`--code ${code}`);
    const report = runHeadless({ seed: 0, code: code.toLowerCase(), script });
    expect(report.ok).toBe(true);
    expect(report.code).toBe(code);
    expect(report.stats['hash']).toBe(hashHex(game.sim.hash()));
    expect(() => runHeadless({ seed: 0, code: 'nope', script: '' })).toThrow('Not a seed code');
  });
});

describe('map settings', () => {
  it('change the generated world', () => {
    const small = startGame({ seed: 3, map: SMALL }).game.sim;
    const normal = startGame({ seed: 3, map: NORMAL_MAP }).game.sim;
    expect((small.snapshot().modules['world'] as WorldSnapshot).widthChunks).toBe(32);
    // A new game defaults to a medium map.
    expect((normal.snapshot().modules['world'] as WorldSnapshot).widthChunks).toBe(64);
    const wet = startGame({ seed: 3, map: { ...SMALL, water: 3 } }).game.sim;
    expect(wet.hash()).not.toBe(small.hash());
  });
});

describe('seed codes', () => {
  it('round-trip every setting and seed', () => {
    const seeds = [0, 1, 123456789, 0xffffffff];
    for (const seed of seeds) {
      for (const option of MAP_OPTIONS) {
        for (let level = 0; level < option.choices.length; level++) {
          const map = { ...NORMAL_MAP, [option.key]: level };
          const code = encodeMapCode(seed, map);
          expect(code).toMatch(/^[0-9A-Z]{5}-[0-9A-Z]{5}$/);
          expect(parseMapCode(code)).toEqual({ seed, map });
        }
      }
    }
  });

  it('read sloppy input and plain numbers', () => {
    const code = encodeMapCode(77, SMALL);
    expect(parseMapCode(` ${code.toLowerCase().replace('-', '')} `)).toEqual({ seed: 77, map: SMALL });
    expect(parseMapCode('1234')).toEqual({ seed: 1234, map: NORMAL_MAP });
    expect(parseMapCode('99999999999')).toBeNull();
    expect(parseMapCode('hello')).toBeNull();
    expect(parseMapCode('UUUUU-UUUUU')).toBeNull();
    expect(parseMapCode('ZZZZZ-ZZZZZ')).toBeNull();
  });

  it('catch typos with the check digit', () => {
    const code = encodeMapCode(123456789, NORMAL_MAP).replace('-', '');
    let caught = 0;
    let tried = 0;
    for (let i = 0; i < code.length; i++) {
      for (const c of '0123456789ABCDEFGHJKMNPQRSTVWXYZ') {
        if (c === code[i]) continue;
        tried++;
        if (parseMapCode(code.slice(0, i) + c + code.slice(i + 1)) === null) caught++;
      }
    }
    // A wrong character is caught unless it is exactly 16 away from the right one.
    expect(caught / tried).toBeGreaterThan(0.95);
  });
});
