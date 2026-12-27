import type { PopulationSnapshot, PopulationState } from '@game/population';
import type { WorldSnapshot } from '@game/world';
import { describe, expect, it } from 'vitest';
import { NORMAL_MAP, NORMAL_RULES } from './mapSettings';
import { checkSave, restoreGame, saveGame, startGame } from './saveGame';
import hamletSave from './saves/hamlet-before-room-for-65.json';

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

  it('has room for 65 in plain homes from the Hamlet on, and 50 before', () => {
    const made = startGame(setup, {}, []);
    const { col, row } = (made.game.sim.snapshot().modules['world'] as WorldSnapshot).starts![0]!;
    made.console.exec(`found ${col} ${row}`);
    made.console.exec('step 5');
    expect(homes(made)!.limits).toEqual([50, 120]);
    for (const goal of ['people', 'winter', 'bread', 'charter']) made.console.exec(`era-meet camp-${goal}`);
    made.console.exec('step');
    expect(homes(made)!.limits).toEqual([65, 120]);
    const save = saveGame(setup, made.game, made.console);
    const back = restoreGame(checkSave(JSON.parse(JSON.stringify(save))).save!);
    expect(back).toMatchObject({ mode: 'state', hash: save.hash });
    expect(homes(back)!.limits).toEqual([65, 120]);
  });

  it('gives a save of a Hamlet from before the rule the room for 65', () => {
    // Made with main e38ceae, just before the rule.
    const { save } = checkSave(structuredClone(hamletSave));
    const back = restoreGame(save!);
    expect(back).toMatchObject({ mode: 'state', hash: save!.hash });
    expect(homes(back)!.limits).toEqual([65, 120]);
  });

  it('stays without limits after the Hamlet in a save from before rising needs', () => {
    const made = startGame({ ...setup, rules: { ...NORMAL_RULES, risingNeeds: false } }, {}, []);
    for (const goal of ['people', 'winter', 'bread', 'charter']) made.console.exec(`era-meet camp-${goal}`);
    made.console.exec('step');
    expect(made.game.sim.stateOf<PopulationState>('population').milestones).toContain('rank-hamlet');
    expect(homes(made)).toBeUndefined();
  });
});
