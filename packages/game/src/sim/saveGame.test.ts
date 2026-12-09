import { describe, expect, it } from 'vitest';
import type { WorldSnapshot } from '@game/world';
import { hashHex } from '../console/simConsole';
import { encodeMapCode, MAP_OPTIONS, NORMAL_MAP, parseMapCode, type MapSettings } from './mapSettings';
import { checkSave, restoreGame, saveGame, startGame, type GameSetup } from './saveGame';

const SMALL: MapSettings = { ...NORMAL_MAP, size: 0 };

/** A short game with a few buildings placed near the start, as a player would. */
function playSome(setup: GameSetup, ticks: number) {
  const { game, console } = startGame(setup);
  const start = (game.sim.snapshot().modules['world'] as WorldSnapshot).starts![0]!;
  const lines = [
    `depot ${start.col + 6} ${start.row}`,
    `house ${start.col + 2} ${start.row + 3}`,
    `place woodcutter ${start.col - 3} ${start.row + 2}`,
    'keep planks 20',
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

  it('warns when the replay does not reach the saved state', () => {
    const setup = { seed: 9, map: SMALL };
    const { game, console } = playSome(setup, 10);
    const save = { ...saveGame(setup, game, console), hash: '00000000' };
    expect(restoreGame(save).warnings.join(' ')).toContain('differs from the saved one');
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

describe('map settings', () => {
  it('change the generated world', () => {
    const small = startGame({ seed: 3, map: SMALL }).game.sim;
    const huge = startGame({ seed: 3, map: NORMAL_MAP }).game.sim;
    expect((small.snapshot().modules['world'] as WorldSnapshot).widthChunks).toBe(32);
    expect((huge.snapshot().modules['world'] as WorldSnapshot).widthChunks).toBe(128);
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
