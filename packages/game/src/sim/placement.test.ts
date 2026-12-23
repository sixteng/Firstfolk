import type { BuildRejection } from '@game/world';
import { describe, expect, it } from 'vitest';
import { SimConsole } from '../console/simConsole';
import { createGameSim, FOUND_AT_START } from './createGameSim';
import { difficultyConfig } from './difficulty';

const flat = {
  id: 'small-flat',
  version: '0.0.0',
  title: 'Small flat test map',
  dependencies: ['base'],
  config: {
    world: { widthChunks: 2, heightChunks: 2, generator: 'flat' },
    // Rules only: placed houses and depots stand at once (construction.test.ts builds them).
    // Far depots stand alone; tradingPost.test.ts has the rule that joins them.
    logistics: { constructDepots: false, connectDepots: false },
    population: { constructHouses: false },
  },
};

/** A game on a small flat map, founded: the HQ is at the centre. */
function start() {
  const { sim } = createGameSim(5, [flat], [FOUND_AT_START]);
  const c = new SimConsole(sim, { seed: 5 });
  const [depot] = c.exec('depots').value as { col: number; row: number; radius: number }[];
  return { c, depot: depot! };
}

const canBuild = (c: SimConsole, kind: string, col: number, row: number) =>
  (c.exec(`can-build ${kind} ${col} ${row}`).value as { reason: string | null }).reason;

describe('placement rules in the simulation', () => {
  it('checks every place command the same way the preview does', () => {
    const { c, depot } = start();
    const { col, row, radius } = depot;
    const far = col + radius + 10;
    // A free tile in the depot's area: the depot and HQ wall in their neighbours.
    const spot = c.exec(`build-spot building ${col} ${row} ${radius}`).value as { col: number; row: number };

    expect(canBuild(c, 'house', col, row)).toBe('occupied');
    expect(canBuild(c, 'building', far, row)).toBe('no-depot');
    expect(canBuild(c, 'house', far, row)).toBe('no-depot');
    expect(canBuild(c, 'depot', far, row)).toBeNull();
    expect(canBuild(c, 'hq', far, row)).toBe('already-founded');
    expect(canBuild(c, 'building', spot.col, spot.row)).toBeNull();

    c.exec(`house ${far} ${row}; place woodcutter ${col} ${row}; found ${far} ${row}; step`);
    expect(c.exec('houses').value).toHaveLength(1);
    expect(c.exec('buildings').value).toEqual([]);
    const rejected = c.exec('rejections').value as BuildRejection[];
    expect(rejected.map((r) => [r.kind, r.reason])).toEqual([
      ['house', 'no-depot'],
      ['building', 'occupied'],
      ['hq', 'already-founded'],
    ]);

    c.exec(`place woodcutter ${spot.col} ${spot.row}; depot ${far} ${row}; step`);
    expect(c.exec('buildings').value).toHaveLength(1);
    expect(c.exec('depots').value).toHaveLength(2);
    // Now the tile is taken, and the new depot's area takes houses.
    expect(canBuild(c, 'building', spot.col, spot.row)).toBe('occupied');
    expect(canBuild(c, 'house', far + 2, row)).toBeNull();
    expect(c.exec('rejections').value).toHaveLength(3);
  });

  it('refuses water on the real map', () => {
    const { sim } = createGameSim(3);
    const c = new SimConsole(sim, { seed: 3 });
    const [home] = (c.exec('map').value as { starts: { col: number; row: number }[] }).starts;
    const water = c.exec(`find water ${home!.col} ${home!.row} 128`).value as {
      col: number;
      row: number;
    } | null;
    expect(water).not.toBeNull();
    expect(canBuild(c, 'depot', water!.col, water!.row)).toBe('water');
    expect(canBuild(c, 'hq', water!.col, water!.row)).toBe('water');
    c.exec(`depot ${water!.col} ${water!.row}; found ${water!.col} ${water!.row}; step`);
    expect(c.exec('depots').value).toHaveLength(0);
  });

  it('founds the HQ on a tile the rules allow', () => {
    for (const seed of [1, 2, 3, 4]) {
      const { sim } = createGameSim(seed);
      const c = new SimConsole(sim, { seed });
      const [home] = (c.exec('map').value as { starts: { col: number; row: number }[] }).starts;
      expect(canBuild(c, 'hq', home!.col, home!.row), `seed ${seed}`).toBeNull();
      c.exec(`found ${home!.col} ${home!.row}; step`);
      const [hq] = c.exec('depots').value as { col: number; row: number; hq: boolean }[];
      expect(hq, `seed ${seed}`).toMatchObject({ col: home!.col, row: home!.row, hq: true });
      expect(canBuild(c, 'house', hq!.col, hq!.row)).toBe('occupied');
      expect(canBuild(c, 'hq', home!.col + 8, home!.row)).toBe('already-founded');
    }
  }, 20_000);

  it('keeps the HQ inside the start zone around the start position', () => {
    const { sim } = createGameSim(5, [flat]);
    const c = new SimConsole(sim, { seed: 5 });
    const [home] = (c.exec('map').value as { starts: { col: number; row: number }[] }).starts;
    const { col, row } = home!;
    // The base game's zone: 8 tiles around the start.
    expect(canBuild(c, 'hq', col + 8, row)).toBeNull();
    expect(canBuild(c, 'hq', col - 8, row)).toBeNull();
    expect(canBuild(c, 'hq', col + 9, row)).toBe('outside-start-zone');
    expect(canBuild(c, 'hq', col, row - 12)).toBe('outside-start-zone');
    // Only the HQ: depots and the rest follow their own rules.
    expect(canBuild(c, 'depot', col + 9, row)).toBeNull();

    c.exec(`found ${col + 9} ${row}; step`);
    expect(c.exec('depots').value).toHaveLength(0);
    const rejected = c.exec('rejections').value as BuildRejection[];
    expect(rejected.map((r) => [r.kind, r.reason])).toEqual([['hq', 'outside-start-zone']]);
    c.exec(`found ${col + 8} ${row}; step`);
    expect(c.exec('depots').value).toMatchObject([{ col: col + 8, row, hq: true }]);
  });

  it('lets the HQ go anywhere in a sandbox game', () => {
    const { sim } = createGameSim(5, [flat], [difficultyConfig('sandbox')]);
    const c = new SimConsole(sim, { seed: 5 });
    const [home] = (c.exec('map').value as { starts: { col: number; row: number }[] }).starts;
    expect(canBuild(c, 'hq', home!.col + 20, home!.row)).toBeNull();
  });
});

describe('turning buildings', () => {
  const answer = (c: SimConsole, line: string) =>
    c.exec(line).value as { ok: boolean; reason: string | null; rotation: number };
  const rotationAt = (c: SimConsole, col: number, row: number) =>
    (c.exec(`tile ${col} ${row}`).value as { rotation: number | null }).rotation;

  it('stands in the rotation the place command gives, with its door turned', () => {
    const { c, depot } = start();
    // Open ground in the HQ's area, clear of its walls.
    const col = depot.col;
    const row = depot.row + 4;
    // Unturned, World picks the default door: rotation 0.
    expect(answer(c, `can-place woodcutter ${col} ${row}`)).toMatchObject({ ok: true, rotation: 0 });
    for (let r = 0; r < 6; r++)
      expect(answer(c, `can-place woodcutter ${col} ${row} ${r}`)).toMatchObject({ ok: true, rotation: r });
    expect(c.exec(`place woodcutter ${col} ${row} 6`).ok).toBe(false);

    c.exec(`place woodcutter ${col} ${row} 3; step`);
    expect(c.exec('buildings').value).toHaveLength(1);
    expect(rotationAt(c, col, row)).toBe(3);
  });

  it('turns houses, depots and the HQ too, and refuses a door that has no room', () => {
    const { sim } = createGameSim(5, [flat], []);
    const c = new SimConsole(sim, { seed: 5 });
    const { col, row } = c.exec('build-spot hq').value as { col: number; row: number };
    c.exec(`found ${col} ${row} 2; step`);
    expect(rotationAt(c, col, row)).toBe(2);
    const far = col + 20;
    c.exec(`depot ${far} ${row} 5; step`);
    expect(rotationAt(c, far, row)).toBe(5);
    c.exec(`house ${far} ${row + 4} 1; step`);
    expect(rotationAt(c, far, row + 4)).toBe(1);

    // Two tiles east of that house: turned to face west (5), its door would open onto the house's wall.
    expect(answer(c, `can-build house ${far + 2} ${row + 4} 5`).reason).toBe('no-door');
    expect(answer(c, `can-build house ${far + 2} ${row + 4} 2`)).toMatchObject({ ok: true, rotation: 2 });
    c.exec(`house ${far + 2} ${row + 4} 5; step`);
    expect(rotationAt(c, far + 2, row + 4)).toBeNull();
    expect(c.exec('rejections').value).toContainEqual(expect.objectContaining({ reason: 'no-door' }));
  });

  it('replays a game with turned buildings to the same hash', () => {
    const run = () => {
      const { c, depot } = start();
      c.exec(`place woodcutter ${depot.col} ${depot.row + 4} 4; step 50`);
      return c.exec('hash').value;
    };
    expect(run()).toEqual(run());
  });
});
