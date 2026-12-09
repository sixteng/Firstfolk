import type { BuildRejection } from '@game/world';
import { describe, expect, it } from 'vitest';
import { SimConsole } from '../console/simConsole';
import { createGameSim } from './createGameSim';

/** Rules only: everything placed stands at once, so the test is about prospecting. */
const quick = {
  id: 'quick-build',
  version: '0.0.0',
  title: 'No construction',
  dependencies: ['base'],
  config: {
    world: { widthChunks: 32, heightChunks: 32 },
    logistics: { constructDepots: false },
    population: { constructHouses: false },
    production: { construction: false },
  },
};

type Tile = { col: number; row: number };

/** A game founded next to a coal deposit, with a prospector's hut placed beside the mountain. */
function start(seed = 3) {
  const { sim } = createGameSim(seed, [quick]);
  const c = new SimConsole(sim, { seed });
  const [home] = (c.exec('map').value as { starts: Tile[] }).starts;
  const coal = c.exec(`find coal ${home!.col} ${home!.row} 128`).value as Tile;
  expect(coal).not.toBeNull();
  const hq = c.exec(`build-spot hq ${coal.col} ${coal.row} 12`).value as Tile;
  c.exec(`found ${hq.col} ${hq.row}; step`);
  const hut = c.exec(`build-spot building ${coal.col} ${coal.row} 5`).value as Tile;
  return { c, coal, hut };
}

const canPlace = (c: SimConsole, type: string, t: Tile) =>
  (c.exec(`can-place ${type} ${t.col} ${t.row}`).value as { reason: string | null }).reason;

describe('prospecting in the game', () => {
  it('lets a coal mine go only near a known find of coal', () => {
    const { c, coal } = start();
    const spot = c.exec(`build-spot building ${coal.col} ${coal.row} 2`).value as Tile;
    expect(spot).not.toBeNull();
    expect(canPlace(c, 'coal-mine', spot)).toBe('no-find');
    // Other buildings don't care.
    expect(canPlace(c, 'woodcutter', spot)).toBeNull();
    c.exec(`place coal-mine ${spot.col} ${spot.row}; step`);
    expect(c.exec('buildings coal-mine').value).toEqual([]);
    const rejections = c.exec('rejections').value as BuildRejection[];
    expect(rejections.at(-1)).toMatchObject({ kind: 'building', reason: 'no-find' });

    c.exec(`reveal ${coal.col} ${coal.row} 6; step`);
    const mineSpot = c.exec(`mine-spot coal ${coal.col} ${coal.row}`).value as Tile;
    expect(mineSpot).not.toBeNull();
    expect(canPlace(c, 'coal-mine', mineSpot)).toBeNull();
    c.exec(`place coal-mine ${mineSpot.col} ${mineSpot.row}; step`);
    expect(c.exec('buildings coal-mine').value).toHaveLength(1);
  });

  it("searches the rock with a prospector's hut until the area is searched", () => {
    const { c, hut } = start();
    c.exec(`place prospector ${hut.col} ${hut.row}; step`);
    const [b] = c.exec('buildings prospector').value as { id: number }[];
    expect(b).toBeDefined();
    // A few game days: it hires a worker, walks over and digs.
    c.exec('step 3000');
    const stats = c.exec('knowledge').value as { searched: number; finds: Record<string, number> };
    expect(stats.searched).toBeGreaterThan(0);
    const area = c.exec(`prospect-area ${hut.col} ${hut.row}`).value as { tiles: number; searched: number };
    expect(area.searched).toBeGreaterThan(0);
    expect(area.searched).toBeLessThanOrEqual(area.tiles);
  });

  it('runs a deeper survey ordered on a marker', () => {
    const { c, coal, hut } = start();
    c.exec(`place prospector ${hut.col} ${hut.row}; reveal ${coal.col} ${coal.row} 6; step`);
    c.exec(`survey ${coal.col} ${coal.row}; step`);
    expect((c.exec(`find-at ${coal.col} ${coal.row}`).value as { order: unknown }).order).not.toBeNull();
    // The rest of the area is searched already, so the hut's cycles go to the survey.
    c.exec('step 6000');
    const at = c.exec(`find-at ${coal.col} ${coal.row}`).value as {
      surveyed: boolean;
      amount: number;
      survey: { best: Tile | null; total: number } | null;
    };
    expect(at.surveyed).toBe(true);
    expect(at.amount).toBeGreaterThan(0);
    expect(at.survey?.best).not.toBeNull();
  });
});
