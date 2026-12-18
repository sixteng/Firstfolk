import type { PopulationSnapshot } from '@game/population';
import type { BuildingSnapshot, ProductionSnapshot } from '@game/production';
import { describe, expect, it } from 'vitest';
import { SimConsole } from '../console/simConsole';
import { createGameSim, FOUND_AT_START } from './createGameSim';

/**
 * Fixes for what stopped the no-cheat playtests: building with every settler
 * at work, and gatherers whose surroundings ran out. (Full depots: logistics' tests.)
 */
const flat = (config: object = {}) => ({
  id: 'small-flat',
  version: '0.0.0',
  title: 'Small flat test map',
  dependencies: ['base'],
  config: {
    world: { widthChunks: 2, heightChunks: 2, generator: 'flat' },
    logistics: { constructDepots: false },
    ...config,
  },
});

type Tile = { col: number; row: number };

function start(config: object = {}) {
  const { sim } = createGameSim(5, [flat(config)], [FOUND_AT_START]);
  const c = new SimConsole(sim, { seed: 5 });
  c.exec('step 10');
  const [hq] = c.exec('depots').value as Tile[];
  const buildings = () => (c.sim.snapshot().modules['production'] as ProductionSnapshot).buildings;
  const population = () => c.sim.snapshot().modules['population'] as PopulationSnapshot;
  /** Place a building on the first tile near the HQ that takes it. */
  const place = (type: string, from = 2): BuildingSnapshot => {
    for (let dc = from; dc < 6; dc++)
      for (let dr = -4; dr < 5; dr++) {
        const at = { col: hq!.col + dc, row: hq!.row + dr };
        if (!(c.exec(`can-place ${type} ${at.col} ${at.row}`).value as { ok: boolean }).ok) continue;
        c.exec(`place ${type} ${at.col} ${at.row}; step 1`);
        return buildings().find((b) => b.col === at.col && b.row === at.row)!;
      }
    throw new Error(`no room for a ${type}`);
  };
  const building = (id: number) => buildings().find((b) => b.id === id)!;
  return { c, place, building, population };
}

describe('builders', () => {
  it('keeps building while every settler has work, and shows who is out', () => {
    const { c, place, building, population } = start({
      population: { start: { settlers: 2, quarters: 20, clothed: true } },
    });
    // Both settlers are porters (the depot's floor): none is free.
    const b = place('woodcutter');
    let busy = 0;
    for (let i = 0; i < 60 && building(b.id).construction !== undefined; i++) {
      c.exec('step 50');
      busy = Math.max(busy, population().hqBuilders!.busy);
    }
    expect(building(b.id).construction).toBeUndefined();
    expect(busy).toBe(1);
    expect(population().hqBuilders).toEqual({ total: 2, busy: 0 });
    expect(population().networks.find((n) => n.network >= 0)!.employed).toBe(0);
  });

  it("lends a builders' hut's reserve, as many as the player keeps there", () => {
    const { c, place, building, population } = start({ population: { hqBuilders: 0 } });
    const hut = place('builders-hut');
    for (let i = 0; i < 60 && building(hut.id).construction !== undefined; i++) c.exec('step 50');
    expect(building(hut.id)).toMatchObject({ freeSlots: 0, maxWorkers: 4 });
    c.exec(`workers ${hut.id} 2; step 20`);
    const net = () => population().networks.find((n) => n.network >= 0)!;
    expect(building(hut.id)).toMatchObject({ workers: 2, workersWanted: 2 });
    expect(net().builders).toEqual({ total: 2, busy: 0 });
    const employed = net().employed;

    const b = place('woodcutter');
    let busy = 0;
    for (let i = 0; i < 60 && building(b.id).construction !== undefined; i++) {
      c.exec('step 50');
      if (building(b.id).builders) expect(net().employed).toBe(employed);
      busy = Math.max(busy, net().builders!.busy);
    }
    expect(busy).toBe(1);
    c.exec(`remove ${hut.id}; step 20`);
    expect(net().builders).toBeUndefined();
  });
});

describe('work areas', () => {
  it('moves where a gatherer works, within its range, and back', () => {
    const { c, place, building } = start();
    const b = place('forester');
    const far = { col: b.col + 11, row: b.row };
    c.exec(`work-area ${b.id} ${far.col} ${far.row}; step 1`);
    expect(building(b.id).area).toBeUndefined();
    const at = { col: b.col + 9, row: b.row };
    const before = c.sim.hash();
    c.exec(`work-area ${b.id} ${at.col} ${at.row}; step 1`);
    expect(building(b.id).area).toEqual(at);
    expect(c.sim.hash()).not.toBe(before);

    const planted = (t: Tile) =>
      (c.exec(`resource planting ${t.col} ${t.row}`).value as { growing: number }).growing;
    for (let i = 0; i < 80 && planted(at) === 0; i++) c.exec('step 50');
    expect(planted(at)).toBeGreaterThan(0);

    c.exec(`work-area ${b.id} ${b.col} ${b.row}; step 1`);
    expect(building(b.id).area).toBeUndefined();
  });

  it('leaves buildings that work no map resource, and farms, where they are', () => {
    const { c, place, building } = start();
    const b = place('farm');
    c.exec(`work-area ${b.id} ${b.col + 1} ${b.row}; step 1`);
    expect(building(b.id).area).toBeUndefined();
  });
});
