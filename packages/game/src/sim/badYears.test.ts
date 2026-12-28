import type { ConfigLayer } from '@game/sim';
import type { OutcomeSnapshot } from '@game/outcome';
import { describe, expect, it } from 'vitest';
import { SimConsole } from '../console/simConsole';
import { createGameSim, FOUND_AT_START } from './createGameSim';
import { startRules } from './difficulty';
import { NORMAL_MAP, NORMAL_RULES, rulesConfig } from './mapSettings';
import { checkSave, restoreGame, saveGame, startGame } from './saveGame';

const DAY = 600;
const flat = {
  id: 'flat',
  version: '0.0.0',
  title: 'Flat test map',
  dependencies: ['base'],
  config: { world: { widthChunks: 3, heightChunks: 3, generator: 'flat' } },
};

function start(settings: ConfigLayer) {
  const { sim } = createGameSim(5, [flat], [FOUND_AT_START, settings]);
  return new SimConsole(sim, { seed: 5 });
}
const now = (c: SimConsole) => (c.exec('season').value as { now: string | null }).now;

describe('bad years in the base game', () => {
  it('a hard winter shows nowhere before its first day, the fuel forecast included', () => {
    const hard = start({ seasons: { firstYear: 1, drySummer: { chance: 0 } }, raiders: { startYear: 0 } });
    const usual = start({ seasons: { firstYear: 9 }, raiders: { startYear: 0 } });
    /** All the UI and the renderer are given. */
    const shown = (c: SimConsole) => c.sim.snapshot();
    const fuelDays = (c: SimConsole) =>
      (c.sim.snapshot().modules['outcome'] as OutcomeSnapshot).supplies.find((s) => s.id === 'firewood')!
        .daysLeft!;
    for (const c of [hard, usual]) c.exec('step 5; add-stock firewood 200; step 595');
    for (let day = 1; day < 24; day++) {
      expect(shown(hard)).toEqual(shown(usual));
      for (const c of [hard, usual]) c.exec(`step ${DAY}`);
    }
    for (const c of [hard, usual]) c.exec(`step 1`);
    expect([now(hard), now(usual)]).toEqual(['hard-winter', null]);
    expect(fuelDays(hard)).toBeLessThan(fuelDays(usual) / 2);
  });

  it('are a switch: on in a new game, off in Sandbox unless picked, off in older saves', () => {
    expect(rulesConfig(NORMAL_RULES)['seasons']).toBeUndefined();
    expect(rulesConfig({ badYears: false })['seasons']).toEqual({ firstYear: 0 });
    expect([startRules('normal').badYears, startRules('sandbox').badYears]).toEqual([true, false]);
    const setup = { seed: 3, map: { ...NORMAL_MAP, size: 0 } };
    const salt = (s: Parameters<typeof startGame>[0]) =>
      startGame(s).game.sim.stateOf<{ salt: number }>('seasons').salt;
    expect(salt(setup)).toBeGreaterThan(0);
    expect(salt({ ...setup, difficulty: 'sandbox' })).toBe(0);
    expect(salt({ ...setup, difficulty: 'sandbox', rules: { badYears: true } })).toBe(salt(setup));

    // An older save has no word of them, and no such module in its state.
    const off = { ...setup, rules: { ...NORMAL_RULES, badYears: false } };
    const made = startGame(off);
    made.console.exec('step 50');
    const save = JSON.parse(JSON.stringify(saveGame(off, made.game, made.console)));
    delete save.rules.badYears;
    const modules = save.state.$o.modules.$a as { $o: { id: string } }[];
    save.state.$o.modules.$a = modules.filter((m) => m.$o.id !== 'seasons');
    expect(save.state.$o.modules.$a).toHaveLength(modules.length - 1);
    const old = checkSave(save).save!;
    expect(old.rules).toMatchObject({ badYears: false });
    const back = restoreGame(old);
    expect(back).toMatchObject({ mode: 'state', hash: save.hash, warnings: [] });
  });

  it('cold drives people out faster than hunger, but not in older saves', () => {
    const setup = { seed: 3, map: { ...NORMAL_MAP, size: 0 } };
    const pace = (s: Parameters<typeof startGame>[0]) => {
      const { config } = startGame(s).game.sim.options;
      const layers = config!.map((l) => (l['population'] ?? {}) as Record<string, number>);
      return ['leavePercent', 'coldLeavePercent'].map((k) => layers.reduce((v, l) => l[k] ?? v, 5));
    };
    expect(pace(setup)).toEqual([5, 15]);
    expect(pace({ ...setup, difficulty: 'easy' })).toEqual([2, 6]);
    expect(pace({ ...setup, difficulty: 'hard' })).toEqual([10, 25]);

    // An older save has no word of it. Cold then goes at the pace of hunger, whatever the difficulty.
    const made = startGame({ ...setup, difficulty: 'hard' });
    const save = JSON.parse(
      JSON.stringify(saveGame({ ...setup, difficulty: 'hard' }, made.game, made.console)),
    );
    expect(save.rules.coldDrivesOut).toBe(true);
    delete save.rules.coldDrivesOut;
    const old = checkSave(save).save!;
    expect(old.rules).toMatchObject({ coldDrivesOut: false });
    expect(pace(old)).toEqual([10, -1]);
  });

  it('are the same after loading', () => {
    const setup = { seed: 3, map: { ...NORMAL_MAP, size: 0 }, rules: NORMAL_RULES };
    const made = startGame(setup);
    made.console.exec('step 50');
    const save = JSON.parse(JSON.stringify(saveGame(setup, made.game, made.console)));
    const back = restoreGame(checkSave(save).save!);
    expect(back).toMatchObject({ mode: 'state', hash: save.hash });
    for (const c of [made.console, back.console]) c.exec(`step ${DAY}`);
    expect(back.console.sim.hash()).toBe(made.console.sim.hash());
    expect(back.game.sim.stateOf('seasons')).toEqual(made.game.sim.stateOf('seasons'));
  });
});
