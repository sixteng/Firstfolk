import type { LinkSnapshot, RoadDetail, RoadSnapshot } from '@game/roads';
import type { ConfigLayer } from '@game/sim';
import type { WorldState } from '@game/world';
import { describe, expect, it } from 'vitest';
import { hashHex, SimConsole } from '../console/simConsole';
import { createGameSim, FOUND_AT_START } from './createGameSim';
import { restoreGame, saveGame, startGame } from './saveGame';
import { NORMAL_MAP } from './mapSettings';

const flat = {
  id: 'small-flat',
  version: '0.0.0',
  title: 'Small flat test map',
  dependencies: ['base'],
  config: {
    world: { widthChunks: 2, heightChunks: 2, generator: 'flat' },
    population: { constructHouses: false },
    logistics: { constructDepots: false },
  },
};
const ANY_WAY: ConfigLayer = { roads: { milestone: '', wornPercent: 0 } };

type Depot = { id: number; col: number; row: number };

/** An HQ and a depot whose areas overlap: one network, depots 0 and 1. */
function start(settings: ConfigLayer = ANY_WAY) {
  const { sim } = createGameSim(5, [flat], [FOUND_AT_START, settings]);
  const c = new SimConsole(sim, { seed: 5 });
  c.exec('step 10');
  const [hq] = c.exec('depots').value as Depot[];
  c.exec(`depot ${hq!.col + 11} ${hq!.row}; step 20`);
  const depots = c.exec('depots').value as Depot[];
  expect(depots).toHaveLength(2);
  c.exec('line stone 0 200 0; add-stock stone 100 0; step 1');
  return { c, hq: depots[0]!, other: depots[1]! };
}
const roads = (c: SimConsole) => c.exec('roads').value as RoadSnapshot[];
const links = (c: SimConsole) => c.exec('links').value as LinkSnapshot[];
const paved = (c: SimConsole) => {
  const { layers } = c.sim.stateOf<WorldState>('world');
  const road = layers.denseLayer('road');
  const out: { col: number; row: number }[] = [];
  for (let row = 0; row < layers.heightTiles; row++)
    for (let col = 0; col < layers.widthTiles; col++) if (road.get(col, row) > 0) out.push({ col, row });
  return out;
};
function stone(c: SimConsole): number {
  const nets = c.exec('networks').value as { stock: Record<string, number> }[];
  const piles = c.exec('piles').value as { good: string; units: number }[];
  return (
    nets.reduce((n, x) => n + (x.stock['stone'] ?? 0), 0) +
    piles.filter((p) => p.good === 'stone').reduce((n, p) => n + p.units, 0)
  );
}

describe('roads', () => {
  it('paves the way between two depots with stone, one tile at a time, and trips get faster', () => {
    const { c } = start();
    const before = stone(c);
    const ticks = () => routeTicks(c);
    const slow = ticks();
    c.exec('pave 0 1; step 1');
    const total = roads(c)[0]!.todo;
    expect(total).toBeGreaterThan(5);
    let last = 0;
    for (let i = 0; i < 100 && roads(c)[0]!.todo > 0; i++) {
      c.exec('step 50');
      const now = paved(c).length;
      expect(now - last).toBeLessThanOrEqual(2);
      last = now;
    }
    expect(roads(c)[0]).toMatchObject({ todo: 0, builders: 0 });
    expect(paved(c)).toHaveLength(total);
    c.exec('step 300');
    expect(before - stone(c)).toBe(total);
    expect(ticks()).toBeLessThan(slow * 0.6);
    const [road] = c.exec('roads').value as RoadDetail[];
    expect(road).toMatchObject({ paved: total });
    expect(road!.way).toHaveLength(total);
    // The builder is back at work elsewhere, and the works site is gone.
    c.exec('pave 0 1; step 1');
    expect(roads(c)).toHaveLength(1);
  });

  it('gives stone back when cancelled or lifted', () => {
    const { c } = start();
    const before = stone(c);
    c.exec('pave 0 1; step 350');
    const done = paved(c).length;
    expect(done).toBeGreaterThan(0);
    expect(roads(c)[0]!.todo).toBeGreaterThan(0);
    c.exec('cancel-road 0; step 1500');
    expect(roads(c)[0]).toMatchObject({ todo: 0, builders: 0 });
    expect(paved(c)).toHaveLength(done);
    expect(stone(c)).toBe(before - done);
    c.exec('lift-road 0; step 1500');
    expect(roads(c)).toEqual([]);
    expect(paved(c)).toEqual([]);
    expect(stone(c)).toBe(before - done + Math.floor(done / 2));
  });

  it('waits for the era and for a worn way', () => {
    const { c } = start({});
    c.exec('pave 0 1; step 1');
    expect(roads(c)).toEqual([]);
    c.exec('milestone rank-hamlet; step 1; pave 0 1; step 1');
    // Nobody has walked there.
    expect(roads(c)).toEqual([]);
  });

  it('lists links goods are relayed over', () => {
    const { c, other } = start();
    expect(links(c)).toEqual([]);
    // A woodcutter by the far depot asks for planks the HQ holds.
    c.exec(`place woodcutter ${other.col + 4} ${other.row}; add-stock planks 40 0; step 500`);
    const [link] = links(c);
    expect(link).toMatchObject({ from: 0, to: 1, why: null });
    expect(link!.tripsPerDay).toBeGreaterThan(0);
    expect(link!.cost).toEqual([{ good: 'stone', amount: link!.toPave }]);
    expect(link!.way).toHaveLength(link!.toPave);
    // What it promises is what the trip takes once paved.
    expect(link!.ticksPaved).toBeLessThan(link!.ticks);
    c.exec('pave 0 1; step 8000');
    const [road] = c.exec('roads').value as RoadDetail[];
    expect(road).toMatchObject({ todo: 0, ticks: link!.ticksPaved });
  });

  it('takes no building on a road or where one is being paved, until it is lifted', () => {
    const { c } = start();
    c.exec('pave 0 1; step 350');
    const done = paved(c);
    const way = (c.exec('roads').value as RoadDetail[])[0]!.way;
    const why = (t: { col: number; row: number }) =>
      (c.exec(`can-build house ${t.col} ${t.row}`).value as { reason: string | null }).reason;
    // Halfway along lie tiles still to come; neither they nor paved ones take a building.
    const paving = way.filter((t) => !done.some((d) => d.col === t.col && d.row === t.row));
    const clear = (tiles: typeof way) => tiles.filter((t) => why(t) === 'road');
    expect(clear(done).length).toBeGreaterThan(0);
    expect(clear(paving).length).toBeGreaterThan(0);
    const at = clear(done)[0]!;
    // Beside the road its walls would stand on it.
    expect([why({ col: at.col, row: at.row + 1 }), why({ col: at.col, row: at.row - 1 })]).toContain('road');
    c.exec(`house ${at.col} ${at.row}; step 5`);
    expect(paved(c)).toContainEqual(at);
    expect(roads(c)[0]!.tiles).toBe(way.length);
    c.exec('lift-road 0; step 1');
    expect(why(at)).not.toBe('road');
  });

  it('plays the same twice', () => {
    const run = () => {
      const { c } = start();
      c.exec('pave 0 1; step 500');
      return hashHex(c.sim.hash());
    };
    expect(run()).toBe(run());
  });

  it('loads saves from before roads with the same hash', () => {
    const setup = { seed: 31, map: { ...NORMAL_MAP, size: 0 } };
    const { game, console } = startGame(setup);
    console.step(50);
    const save = JSON.parse(JSON.stringify(saveGame(setup, game, console)));
    // As an older version wrote it: no roads module, no road layer.
    const mods = save.state.$o.modules.$a as { $o: { id: string } }[];
    save.state.$o.modules.$a = mods.filter((m) => m.$o.id !== 'roads');
    expect(save.state.$o.modules.$a).toHaveLength(mods.length - 1);
    const restored = restoreGame(save);
    expect(restored.mode).toBe('state');
    expect(restored.warnings).toEqual([]);
    console.step(200);
    restored.console.step(200);
    expect(hashHex(restored.game.sim.hash())).toBe(hashHex(game.sim.hash()));
  });
});

/** Ticks a trip from the HQ to the other depot takes on empty paths. */
function routeTicks(c: SimConsole): number {
  const field = c.sim.stateOf<{ fields: { costAt(col: number, row: number): number }[] }>('logistics')
    .fields[0]!;
  const other = (c.exec('depots').value as Depot[])[1]!;
  return field.costAt(other.col, other.row);
}
