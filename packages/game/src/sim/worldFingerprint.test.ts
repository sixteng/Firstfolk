import { describe, expect, it } from 'vitest';
import { runHeadless } from '../headless/runHeadless';
import { encodeMapCode, NORMAL_MAP, parseMapCode } from './mapSettings';
import { startGame } from './saveGame';
import pinned from './worldFingerprints.json';
import { checkFingerprints, type PinnedMap } from './worldFingerprint';

describe('world fingerprints', () => {
  it('match the pinned maps (a change means every seed code gives a new world)', () => {
    for (const r of checkFingerprints(pinned as Record<string, PinnedMap>)) {
      expect(
        r.ok,
        `${r.name}: map ${JSON.stringify(r.actual)} vs pinned ${JSON.stringify(r.expected)}. ` +
          'If world generation changed on purpose, run `npm run determinism -- --pin`.',
      ).toBe(true);
    }
  }, 30_000);
});

describe('headless runner and browser start the same world', () => {
  const browserStart = (text: string) => {
    // What the New Game screen and `?seed=` / `?code=` do with what the player typed.
    const setup = parseMapCode(text)!;
    return startGame(setup).game.sim.hash().toString(16).padStart(8, '0');
  };

  it('for a plain seed: normal map settings in both', () => {
    const run = runHeadless({ seed: 7, script: '' });
    expect(run.code).toBe(encodeMapCode(7, NORMAL_MAP));
    expect(run.stats['hash']).toBe(browserStart('7'));
  });

  it('for a seed code', () => {
    const code = encodeMapCode(99, {
      size: 0,
      water: 3,
      mountains: 2,
      minerals: 1,
      climate: 0,
      ruggedness: 2,
    });
    const run = runHeadless({ seed: 1, code, script: '' });
    expect(run.seed).toBe(99);
    expect(run.stats['hash']).toBe(browserStart(code));
  });
});
