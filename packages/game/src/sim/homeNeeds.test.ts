import type { PopulationSnapshot } from '@game/population';
import { describe, expect, it } from 'vitest';
import { NORMAL_MAP, NORMAL_RULES } from './mapSettings';
import { checkSave, restoreGame, saveGame, startGame } from './saveGame';

const DAY = 600;

describe('rising needs, in the base game', () => {
  const setup = { seed: 3, map: { ...NORMAL_MAP, size: 0 }, rules: NORMAL_RULES };
  const homes = (g: { console: { sim: { snapshot(): { modules: Record<string, unknown> } } } }) =>
    (g.console.sim.snapshot().modules['population'] as PopulationSnapshot).homes;

  it('is on in a new game, and survives a save', () => {
    const made = startGame(setup, {}, []);
    made.console.exec(`step ${DAY}`);
    expect(homes(made)).toMatchObject({ limit: 0, wanting: 0 });
    const save = saveGame(setup, made.game, made.console);
    expect(save.rules).toMatchObject({ risingNeeds: true });
    const back = restoreGame(checkSave(JSON.parse(JSON.stringify(save))).save!);
    expect(back).toMatchObject({ mode: 'state', hash: save.hash });
    expect(homes(back)).toEqual(homes(made));
  });

  it('is off in saves from before it', () => {
    const old = { ...setup, rules: { ...NORMAL_RULES, risingNeeds: false } };
    const made = startGame(old, {}, []);
    made.console.exec('step 5');
    const save = saveGame(old, made.game, made.console);
    const rules: Partial<typeof NORMAL_RULES> = { ...save.rules };
    delete rules.risingNeeds;
    const { save: read } = checkSave(JSON.parse(JSON.stringify({ ...save, rules })));
    expect(read!.rules).toMatchObject({ risingNeeds: false, everyoneEats: true });
    const back = restoreGame(read!);
    expect(back).toMatchObject({ mode: 'state', hash: save.hash });
    expect(homes(back)).toBeUndefined();
  });
});
