import type { CharterSnapshot } from '@game/charter';
import type { ErasSnapshot } from '@game/eras';
import { describe, expect, it } from 'vitest';
import { SimConsole } from '../console/simConsole';
import { createGameSim, FOUND_AT_START } from './createGameSim';

const flat = {
  id: 'small-flat',
  version: '0.0.0',
  title: 'Small flat test map',
  dependencies: ['base'],
  config: {
    world: { widthChunks: 2, heightChunks: 2, generator: 'flat' },
    population: { constructHouses: false },
    logistics: { constructDepots: false },
    charter: { construct: false },
  },
};

type Tile = { col: number; row: number };

function start() {
  const { sim } = createGameSim(5, [flat], [FOUND_AT_START]);
  const c = new SimConsole(sim, { seed: 5 });
  c.exec('step 10');
  const [hq] = c.exec('depots').value as (Tile & { radius: number; network: number; id: number })[];
  return { c, hq: hq! };
}
const charter = (c: SimConsole) => c.sim.snapshot().modules['charter'] as CharterSnapshot;
const good = (c: SimConsole, g: string) => charter(c).goods.find((x) => x.good === g)!;
const rejections = (c: SimConsole) =>
  (c.exec('rejections').value as { reason: string }[]).map((r) => r.reason);

/** Place the Charter next to the HQ; returns its tile. */
function placeNearHq(c: SimConsole, hq: Tile): Tile {
  for (let dc = 2; dc < 6; dc++) {
    for (let dr = -3; dr < 4; dr++) {
      const at = { col: hq.col + dc, row: hq.row + dr };
      c.exec(`place-charter ${at.col} ${at.row}; step 1`);
      if (charter(c).placed) return at;
    }
  }
  throw new Error('no room for the Charter');
}

/** Low Min and Max for every good of the current tier, and plenty in stock. */
function stockUp(c: SimConsole, network: number, extra = 0) {
  for (const g of charter(c).goods) {
    c.exec(`line ${g.good} 0 ${g.need + extra} ${network}`);
    c.exec(`add-stock ${g.good} ${g.need + extra} ${network}`);
  }
}

describe('the Charter', () => {
  it('stands only in the HQ network, once', () => {
    const { c, hq } = start();
    // Outside any depot area.
    c.exec(`place-charter ${hq.col + hq.radius + 8} ${hq.row}; step 1`);
    expect(charter(c).placed).toBe(false);
    expect(rejections(c)).toContain('no-depot');

    // A second network: no Charter there.
    const far = { col: hq.col + hq.radius * 2 + 10, row: hq.row };
    c.exec(`depot ${far.col} ${far.row}; step 5`);
    c.exec(`place-charter ${far.col + 2} ${far.row}; step 1`);
    expect(charter(c).placed).toBe(false);
    expect(rejections(c)).toContain('charter-hq-only');

    placeNearHq(c, hq);
    expect(charter(c)).toMatchObject({ placed: true, built: true, feeding: true, priority: 'low', tier: 0 });
    c.exec(`place-charter ${hq.col - 3} ${hq.row}; step 1`);
    expect(rejections(c)).toContain('charter-exists');
  });

  it('takes only stock above Min, bit by bit', () => {
    const { c, hq } = start();
    placeNearHq(c, hq);
    // The HQ starts with 32 planks; Min and Max 20 leave 12 above Min.
    c.exec(`line planks 20 20 ${hq.network}`);
    c.exec('step 1500');
    const planks = good(c, 'planks');
    expect(planks.have + planks.coming).toBeLessThanOrEqual(12);
    expect(planks.have).toBeGreaterThan(0);
    expect(planks.stock).toBeGreaterThanOrEqual(20);
    // Stone (10 at start, Min 20): nothing above Min, nothing taken.
    expect(good(c, 'stone').have).toBe(0);
  });

  it('gives goods of its unfinished tier back when the network falls below Min', () => {
    const { c, hq } = start();
    placeNearHq(c, hq);
    c.exec(`line planks 0 0 ${hq.network}`);
    c.exec('step 2000');
    const before = good(c, 'planks').have;
    expect(before).toBeGreaterThan(10);
    // Now the network wants 10 planks for itself.
    c.exec(`line planks 10 10 ${hq.network}`);
    c.exec('step 1500');
    const after = good(c, 'planks');
    expect(after.have).toBeLessThan(before);
    expect(after.stock).toBeGreaterThanOrEqual(10 - 4);
    expect(charter(c).released).toBeGreaterThan(0);
  });

  it('finishes a tier, which opens its rewards and counts for the era', () => {
    const { c, hq } = start();
    const eras = () => c.sim.snapshot().modules['eras'] as ErasSnapshot;
    const depotNeeds = () =>
      (c.sim.snapshot().modules['logistics'] as { upgradeNeeds?: string[] }).upgradeNeeds;
    const workshopNeeds = () =>
      (c.sim.snapshot().modules['production'] as { upgradeNeeds?: string[] }).upgradeNeeds;
    expect(depotNeeds()![1]).toBe('charter-founding');
    expect(workshopNeeds()![1]).toBe('charter-market');

    placeNearHq(c, hq);
    c.exec('charter-priority high');
    stockUp(c, hq.network);
    for (let t = 0; t < 30000 && charter(c).finished.length === 0; t += 500) c.exec('step 500');
    const snap = charter(c);
    expect(snap.finished).toHaveLength(1);
    expect(snap.tier).toBe(1);
    expect(snap.goods.map((g) => g.good)).toContain('cloth');
    c.exec('step 60');
    expect(depotNeeds()![1]).toBe('');
    expect(workshopNeeds()![1]).toBe('charter-market');
    expect(eras().milestones.find((m) => m.id === 'camp-charter')).toMatchObject({ done: true });
  });

  it('sets its priority: low (the default), normal or high', () => {
    const { c, hq } = start();
    placeNearHq(c, hq);
    expect(charter(c).priority).toBe('low');
    c.exec('charter-priority normal; step 1');
    expect(charter(c).priority).toBe('normal');
    c.exec('charter-priority bogus; step 1');
    expect(charter(c).priority).toBe('normal');
  });

  it('plays the same twice', () => {
    const run = () => {
      const { c, hq } = start();
      placeNearHq(c, hq);
      stockUp(c, hq.network);
      c.exec('step 3000');
      return c.sim.hash();
    };
    expect(run()).toBe(run());
  });
});
