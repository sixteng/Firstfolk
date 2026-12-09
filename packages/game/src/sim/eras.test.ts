import { describe, expect, it } from 'vitest';
import type { ErasSnapshot } from '@game/eras';
import { SimConsole } from '../console/simConsole';
import { createGameSim, FOUND_AT_START } from './createGameSim';
import { optionalModsById } from './gameMods';
import { NORMAL_MAP } from './mapSettings';
import { checkSave, restoreGame, saveGame, setupOf, startGame, type GameSetup } from './saveGame';

const flat = {
  id: 'small-flat',
  version: '0.0.0',
  title: 'Small flat test map',
  dependencies: ['base'],
  config: {
    world: { widthChunks: 2, heightChunks: 2, generator: 'flat' },
    population: { constructHouses: false },
  },
};

function start(withEras: boolean) {
  const mods = withEras ? [flat, ...optionalModsById(['eras'])] : [flat];
  const { sim } = createGameSim(5, mods, [FOUND_AT_START]);
  return new SimConsole(sim, { seed: 5 });
}
const eras = (c: SimConsole) => c.sim.snapshot().modules['eras'] as ErasSnapshot | undefined;
const locked = (c: SimConsole) =>
  (c.exec('unlocks').value as { locked: { building: string; needs: { event?: string } }[] }).locked;

describe('eras mod (optional)', () => {
  it('is not in a game without the mod', () => {
    const c = start(false);
    c.exec('step 10');
    expect(eras(c)).toBeUndefined();
    expect(c.sim.options.modules.map((m) => m.id)).not.toContain('eras');
  });

  it('starts in Camp with its milestones and progress', () => {
    const c = start(true);
    c.exec('step 60');
    const e = eras(c)!;
    expect(e.eras.map((x) => x.name)).toEqual(['Camp', 'Hamlet', 'Village']);
    expect(e.era).toBe(0);
    expect(e.milestones.map((m) => m.id)).toEqual(['camp-people', 'camp-winter', 'camp-bread']);
    const people = e.milestones.find((m) => m.id === 'camp-people')!;
    expect(people).toMatchObject({ have: 20, need: 40, done: false });
  });

  it('ranks up once every milestone is met, in any order, and opens what waits for the rank', () => {
    const c = start(true);
    c.exec('step 10');
    // A second network alone no longer opens the trade house: it waits for the Hamlet too.
    c.exec('milestone second-network');
    c.exec('step 1');
    expect(locked(c).find((l) => l.building === 'trade-house')?.needs.event).toBe('rank-hamlet');

    for (const id of ['camp-bread', 'camp-people']) c.exec(`era-meet ${id}`);
    c.exec('step 1');
    expect(eras(c)!.era).toBe(0);
    c.exec('era-meet camp-winter');
    c.exec('step 1');
    const e = eras(c)!;
    expect(e.era).toBe(1);
    expect(e.ranks).toHaveLength(1);
    expect(e.milestones.map((m) => m.id)).toEqual(['hamlet-iron', 'hamlet-network', 'hamlet-tools']);
    expect(locked(c).some((l) => l.building === 'trade-house')).toBe(false);
  });

  it('holds house upgrades back until their era', () => {
    const c = start(true);
    c.exec('step 10');
    const level = () =>
      (
        c.sim.snapshot().modules['population'] as {
          houses: { quarters: boolean; level: number; nextNeeds?: string }[];
        }
      ).houses;
    // Put down a finished house next to the HQ's quarters, then try to upgrade it.
    const [depot] = c.exec('depots').value as { col: number; row: number }[];
    let placed = false;
    for (let dc = 2; dc < 6 && !placed; dc++) {
      for (let dr = -3; dr < 4 && !placed; dr++) {
        const r = c.exec(`house ${depot!.col + dc} ${depot!.row + dr}`);
        c.exec('step 1');
        placed = r.ok && level().some((h) => !h.quarters);
      }
    }
    expect(placed).toBe(true);
    const house = () => level().find((h) => !h.quarters)!;
    expect(house().nextNeeds).toBe('rank-hamlet');
    const id = (
      c.sim.snapshot().modules['population'] as { houses: { id: number; quarters: boolean }[] }
    ).houses.find((h) => !h.quarters)!.id;
    c.exec(`upgrade-house ${id}`);
    c.exec('step 1');
    expect(level().find((h) => !h.quarters)!).toMatchObject({ level: 0 });

    for (const m of ['camp-people', 'camp-winter', 'camp-bread']) c.exec(`era-meet ${m}`);
    c.exec('step 1');
    expect(house().nextNeeds).toBeUndefined();
  });

  it('saves and loads with the mod ticked', () => {
    const setup: GameSetup = { seed: 3, map: { ...NORMAL_MAP }, optionalMods: ['eras'] };
    const { game, console } = startGame(setup);
    console.exec('step 30');
    const save = saveGame(setup, game, console);
    expect(save.optionalMods).toEqual(['eras']);
    expect(save.mods.map((m) => m.id)).toContain('eras');
    const back = restoreGame(save);
    expect(back.hash).toBe(save.hash);
    expect(back.game.sim.snapshot().modules['eras']).toBeDefined();
    expect(back.warnings).toEqual([]);
  });

  it('a running game keeps its whole setup, so its saves load with the mod (and difficulty)', () => {
    const setup: GameSetup = { seed: 4, map: { ...NORMAL_MAP }, difficulty: 'hard', optionalMods: ['eras'] };
    const { game, console } = startGame(setup);
    console.exec('step 20');
    const save = saveGame(setupOf(setup), game, console);
    expect(save.optionalMods).toEqual(['eras']);
    expect(save.difficulty).toBe('hard');
    expect(restoreGame(save).hash).toBe(save.hash);
  });

  it('loads a save that lost its optional mod list, from the mods it names', () => {
    const setup: GameSetup = { seed: 6, map: { ...NORMAL_MAP }, optionalMods: ['eras'] };
    const { game, console } = startGame(setup);
    console.exec('step 20');
    // As saves were made before the fix: the running game forgot the optional mods.
    const save = saveGame({ seed: 6, map: { ...NORMAL_MAP } }, game, console);
    expect(save.optionalMods).toBeUndefined();
    const checked = checkSave(JSON.parse(JSON.stringify(save)));
    expect(checked.save?.optionalMods).toEqual(['eras']);
    const back = restoreGame(checked.save!);
    expect(back.mode).toBe('state');
    expect(back.hash).toBe(save.hash);
    expect(back.game.sim.snapshot().modules['eras']).toBeDefined();
  });
});
