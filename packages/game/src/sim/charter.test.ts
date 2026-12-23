import type { CharterSnapshot, CharterState } from '@game/charter';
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
    logistics: { constructDepots: false, connectDepots: false },
    charter: { construct: false },
    // Room on the player's land for a second network.
    territory: { hqRadius: 30 },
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

/** Plenty of every good of the current tier in stock. */
function stockUp(c: SimConsole, network: number) {
  for (const g of charter(c).goods) c.exec(`add-stock ${g.good} ${g.need + charter(c).floor} ${network}`);
}
const approveAll = (c: SimConsole) => {
  for (const g of charter(c).goods) c.exec(`charter-approve ${g.good} all`);
};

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

  it('takes nothing the player did not approve, then down to the floor, below Keep', () => {
    const { c, hq } = start();
    placeNearHq(c, hq);
    c.exec('step 1500');
    expect(charter(c).goods.every((g) => g.have === 0 && g.coming === 0 && g.approved === 0)).toBe(true);

    // The HQ starts with 32 planks. Keep is 100: it holds back trade, not an approved delivery.
    c.exec(`line planks 100 0 ${hq.network}; charter-approve planks all`);
    c.exec('step 6000');
    const planks = good(c, 'planks');
    expect(planks).toMatchObject({ approved: 40, coming: 0 });
    expect(planks.stock).toBe(charter(c).floor);
    expect(planks.have).toBeGreaterThan(20);
    // Stone was never approved.
    expect(good(c, 'stone')).toMatchObject({ have: 0, coming: 0 });
  });

  it('at low priority leaves the next day’s meals of people who eat from the depots', () => {
    const { c, hq } = start();
    placeNearHq(c, hq);
    // Nobody needs a meal each day alone: a day on which some eat.
    let meals = 0;
    for (let day = 0; day < 9 && meals < 2; day++) {
      c.exec('step 600');
      meals = good(c, 'bread').others;
    }
    expect(meals).toBeGreaterThanOrEqual(2);
    // Every food they eat is held for the whole need; what nobody eats is not.
    expect(good(c, 'planks').others).toBe(0);
    c.exec(`add-stock bread ${charter(c).floor + meals - good(c, 'bread').stock} ${hq.network}`);
    c.exec('charter-approve bread all; step 100');
    expect(good(c, 'bread')).toMatchObject({ coming: 0, have: 0, stock: charter(c).floor + meals });
    c.exec('charter-priority high; step 60');
    expect(good(c, 'bread').coming).toBe(meals);
  });

  it('stops at an approved amount, and when the approval is taken back', () => {
    const { c, hq } = start();
    placeNearHq(c, hq);
    c.exec('charter-approve planks 6; step 3000');
    expect(good(c, 'planks')).toMatchObject({ have: 6, coming: 0, approved: 6 });
    c.exec('charter-approve planks all; step 60; charter-approve planks 0; step 2000');
    const { have } = good(c, 'planks');
    // Only what a porter carried already still came.
    expect(have).toBeLessThanOrEqual(6 + 4);
    c.exec('step 1000');
    expect(good(c, 'planks')).toMatchObject({ have, coming: 0 });
    expect(c.exec('charter-approve planks -1').ok).toBe(false);
  });

  it('gives goods back only when told to, half of them, and leaves them there', () => {
    const { c, hq } = start();
    placeNearHq(c, hq);
    c.exec('charter-approve planks all; step 6000');
    const before = good(c, 'planks').have;
    expect(before).toBeGreaterThan(20);
    // Far below Keep, and still nothing goes back on its own.
    c.exec(`line planks 200 0 ${hq.network}; step 1500`);
    expect(good(c, 'planks').have).toBe(before);

    c.exec('charter-give-back planks 10; step 3000');
    expect(good(c, 'planks')).toMatchObject({ have: before - 10, approved: before - 10, coming: 0 });
    expect(good(c, 'planks').stock).toBe(charter(c).floor + 5);
    expect(charter(c).released).toBe(5);
  });

  it('is no store: removing it unfinished loses half of what it holds too', () => {
    const { c, hq } = start();
    placeNearHq(c, hq);
    c.exec('charter-approve planks all; step 6000');
    const { have, back, stock } = good(c, 'planks');
    expect(back).toBe(Math.floor(have / 2));
    c.exec('remove-charter; step 3000');
    const planks = (c.exec('stock').value as { good: string; stock: number }[]).find(
      (l) => l.good === 'planks',
    )!;
    // No refund of its own cost here: this Charter was never built.
    expect(planks.stock).toBe(stock + back);
  });

  it('loads a game from before approvals: same hash rules, nothing approved, orders taken back', () => {
    const { c, hq } = start();
    placeNearHq(c, hq);
    const s = c.sim.stateOf<CharterState>('charter');
    c.exec('charter-approve planks all; step 60');
    expect(s.asked[0]).toBeGreaterThan(0);
    delete s.approved;
    c.exec('step 3000');
    const { have } = good(c, 'planks');
    expect(have).toBeLessThanOrEqual(4);
    expect(good(c, 'planks')).toMatchObject({ approved: 0, coming: 0 });
    c.exec('charter-approve planks 12; step 4000');
    expect(good(c, 'planks').have).toBe(12);
  });

  it('finishes a tier, which opens a depot level and counts for the era', () => {
    const { c, hq } = start();
    const eras = () => c.sim.snapshot().modules['eras'] as ErasSnapshot;
    const depotNeeds = () =>
      (c.sim.snapshot().modules['logistics'] as { upgradeNeeds?: string[] }).upgradeNeeds;
    expect(depotNeeds()![1]).toBe('charter-founding');

    placeNearHq(c, hq);
    c.exec('charter-priority high');
    stockUp(c, hq.network);
    approveAll(c);
    for (let t = 0; t < 30000 && charter(c).finished.length === 0; t += 500) c.exec('step 500');
    const snap = charter(c);
    expect(snap.finished).toHaveLength(1);
    expect(snap.tier).toBe(1);
    expect(snap.goods.map((g) => g.good)).toContain('cloth');
    // The next tier needs its own approval.
    expect(snap.goods.every((g) => g.approved === 0)).toBe(true);
    c.exec('step 60');
    expect(depotNeeds()![1]).toBe('');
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
      approveAll(c);
      c.exec('step 3000');
      return c.sim.hash();
    };
    expect(run()).toBe(run());
  });
});
