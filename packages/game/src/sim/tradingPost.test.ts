import type { PopulationSnapshot } from '@game/population';
import type { TerritorySnapshot } from '@game/territory';
import type { TradeSnapshot } from '@game/trade';
import { describe, expect, it } from 'vitest';
import { SimConsole } from '../console/simConsole';
import { createGameSim, FOUND_AT_START } from './createGameSim';
import { NORMAL_MAP } from './mapSettings';
import { restoreGame, saveGame, startGame } from './saveGame';

const flat = {
  id: 'small-flat',
  version: '0.0.0',
  title: 'Small flat test map',
  dependencies: ['base'],
  config: {
    world: { widthChunks: 3, heightChunks: 3, generator: 'flat' },
    trade: { constructHouses: false },
    territory: { hqRadius: 8 },
  },
};

type Tile = { col: number; row: number };
const ask = (c: SimConsole, line: string) => {
  const r = c.exec(line);
  if (!r.ok) throw new Error(`${line}: ${r.text}`);
  return r.value;
};
const land = (c: SimConsole) => c.sim.snapshot().modules['territory'] as TerritorySnapshot;
const trade = (c: SimConsole) => c.sim.snapshot().modules['trade'] as TradeSnapshot;
const spot = (c: SimConsole, kind: string, near: Tile, radius = 5) =>
  ask(c, `build-spot ${kind} ${near.col} ${near.row} ${radius}`) as Tile;
const people = (c: SimConsole) => ask(c, 'population') as { network: number; pop: number }[];
const popOf = (c: SimConsole, network: number) => people(c).find((p) => p.network === network)?.pop ?? 0;
const depots = (c: SimConsole) =>
  ask(c, 'depots') as (Tile & {
    id: number;
    network: number;
    type?: string;
    stock: Record<string, number>;
  })[];
const stock = (c: SimConsole, network: number, good: string) =>
  (ask(c, `stock ${network}`) as { good: string; stock: number }[]).find((l) => l.good === good)?.stock ?? 0;

/** A founded settlement with a trade house, goods to spare and a place 30 tiles off for a post. */
function start() {
  const { sim } = createGameSim(5, [flat], [FOUND_AT_START]);
  const c = new SimConsole(sim, { seed: 5 });
  ask(c, 'step 10; milestone rank-hamlet; step');
  const hq = depots(c)[0]!;
  const at = spot(c, 'building:trade-house', { col: hq.col + 3, row: hq.row });
  ask(
    c,
    `trade-house ${at.col} ${at.row}; add-stock planks 40; add-stock stone 20; add-stock bricks 6; add-stock bread 30; add-stock wooden-tools 2; step`,
  );
  const far = { col: hq.col + 30, row: hq.row };
  return { c, hq, far };
}
/** Step until `done`, up to `ticks`. */
function until(c: SimConsole, done: () => boolean, ticks: number): void {
  for (let t = 0; t < ticks && !done(); t += 20) ask(c, 'step 20');
  expect(done()).toBe(true);
}
const party = (c: SimConsole) => trade(c).parties?.[0];

describe('trading posts far away', () => {
  it('are founded by a party that brings its own goods and settlers', () => {
    const { c, hq, far } = start();
    const total = people(c).reduce((n, p) => n + p.pop, 0);
    expect(ask(c, `can-found 0 ${far.col} ${far.row}`)).toMatchObject({ ok: true, tiles: 30 });
    ask(c, `found-post 0 ${far.col} ${far.row}; step`);
    expect(party(c)).toMatchObject({
      state: 'gathering',
      settlers: { need: 8 },
      goods: { planks: { need: 14 } },
    });
    until(c, () => party(c)?.state === 'travelling', 3000);
    // They are in no network now, but still the player's settlers.
    expect(popOf(c, 0)).toBe(total - 8);
    const pop = c.sim.snapshot().modules['population'] as PopulationSnapshot;
    expect(pop.growth!.settlers).toBe(total);
    until(c, () => party(c)?.state === 'building', 1200);
    until(c, () => party(c) === undefined, 700);

    const post = depots(c).find((d) => d.type === 'trading-post')!;
    expect(post).toMatchObject({ ...far, network: post.id });
    expect(post.stock).toMatchObject({ planks: 10, stone: 4, bread: 12, 'wooden-tools': 2 });
    expect(popOf(c, post.network)).toBe(8);
    // Its own land, without a guard, where the player can build at once.
    expect(land(c).claims).toContainEqual({ ...far, radius: 9 });
    expect(trade(c).houses[1]).toMatchObject({ ...far, network: post.network, post: true });
    const house = spot(c, 'house', far);
    ask(c, `house ${house.col} ${house.row}; step 1500`);
    expect(
      (ask(c, 'houses') as (Tile & { level?: number })[]).find(
        (h) => h.col === house.col && h.row === house.row,
      ),
    ).toHaveProperty('level');
    // Home sends what the post's lines lack, once it has some to spare. (Its store came full: make room.)
    ask(c, `add-stock bread -12 ${post.network}; add-stock planks 60; line planks 5 60 0`);
    ask(c, `line planks 18 18 ${post.network}; step`);
    expect(stock(c, post.network, 'planks')).toBeLessThan(18);
    until(c, () => stock(c, post.network, 'planks') >= 18, 4000);
    expect(hq.network).not.toBe(post.network);
  });

  it('keep clear of every network, while other depots must join one', () => {
    const { c, hq, far } = start();
    const reason = (kind: string, t: Tile) =>
      (ask(c, `can-build ${kind} ${t.col} ${t.row}`) as { reason: string | null }).reason;
    const post = (t: Tile) => (ask(c, `can-found 0 ${t.col} ${t.row}`) as { reason: string | null }).reason;
    expect(post({ col: hq.col + 13, row: hq.row })).toBe('too-close');
    expect(post({ col: hq.col + 14, row: hq.row })).toBeNull();
    expect(reason('depot', { col: hq.col + 8, row: hq.row })).toBeNull();
    expect(reason('depot', far)).toBe('not-your-land');
    const free = new SimConsole(
      createGameSim(5, [flat], [FOUND_AT_START, { territory: { enabled: false } }]).sim,
      { seed: 5 },
    );
    free.exec('step 10');
    expect((ask(free, `can-build depot ${far.col} ${far.row}`) as { reason: string }).reason).toBe(
      'not-connected',
    );
    // Only a party builds one.
    ask(c, `depot trading-post ${far.col} ${far.row}; step 5`);
    expect(depots(c)).toHaveLength(1);
  });

  it('call their party back with nothing lost, before it leaves and on the way', () => {
    const { c, far } = start();
    const goods = ['planks', 'stone', 'bricks', 'bread', 'wooden-tools'];
    const pop = popOf(c, 0);
    const had = goods.map((g) => stock(c, 0, g));
    ask(c, `found-post 0 ${far.col} ${far.row}; step 200; recall-party 0; step`);
    expect(party(c)).toBeUndefined();
    ask(c, 'step 900');
    expect(goods.map((g) => stock(c, 0, g))).toEqual(had);

    ask(c, `found-post 0 ${far.col} ${far.row}; step`);
    until(c, () => party(c)?.state === 'travelling', 3000);
    ask(c, 'step 60; recall-party 0; step');
    expect(party(c)).toMatchObject({ state: 'returning' });
    until(c, () => party(c) === undefined, 600);
    ask(c, 'step 900');
    expect(popOf(c, 0)).toBeGreaterThanOrEqual(pop);
    expect(goods.map((g) => stock(c, 0, g))).toEqual(had);
    expect(depots(c)).toHaveLength(1);
  });

  it('give up their land and send their people home when torn down', () => {
    const { c, far } = start();
    ask(c, `found-post 0 ${far.col} ${far.row}; step`);
    until(c, () => trade(c).houses.length === 2, 6000);
    ask(c, 'add-stock planks 20; line planks 20 20 0; step 50; remove-trade-house 1; step');
    expect(trade(c).houses).toHaveLength(2);
    const { id } = depots(c)[1]!;
    const pop = people(c).reduce((n, p) => n + p.pop, 0);
    ask(c, `remove-depot ${id}; step 2`);
    expect(trade(c).houses).toHaveLength(1);
    expect(land(c).claims).toHaveLength(1);
    expect((ask(c, `tile-owner ${far.col} ${far.row}`) as { owner: number }).owner).toBe(0);
    ask(c, `house ${far.col - 30} ${far.row - 4}; step 2400`);
    expect(popOf(c, 0)).toBeGreaterThanOrEqual(Math.min(pop, 20));
    expect(people(c).filter((p) => p.network > 0 && p.pop > 0)).toEqual([]);
  });

  it('carry on from a save in the middle of a journey', () => {
    const setup = { seed: 5, map: { ...NORMAL_MAP }, optionalMods: [] };
    const { game, console: c } = startGame(setup, {});
    ask(c, 'step 1');
    const home = (c.sim.snapshot().modules['world'] as { starts: Tile[] }).starts[0]!;
    ask(
      c,
      `found ${home.col} ${home.row}; step 5; milestone rank-hamlet; add-stock bricks 10; add-stock planks 40; add-stock stone 20; add-stock bread 20; add-stock wooden-tools 2; step`,
    );
    const at = spot(c, 'building:trade-house', depots(c)[0]!, 5);
    ask(c, `trade-house ${at.col} ${at.row}`);
    until(c, () => trade(c).houses.length === 1, 6000);
    let far: Tile | null = null;
    for (const [dc, dr] of [
      [45, 0],
      [0, 45],
      [-45, 0],
      [0, -45],
    ] as const) {
      for (let k = 0; k < 12 && !far; k++) {
        const t = { col: home.col + dc + k, row: home.row + dr + k };
        if ((ask(c, `can-found 0 ${t.col} ${t.row}`) as { ok: boolean }).ok) far = t;
      }
    }
    ask(c, `found-post 0 ${far!.col} ${far!.row}; step`);
    until(c, () => party(c)?.state === 'travelling', 6000);
    const back = restoreGame(structuredClone(saveGame(setup, game, c)));
    for (const x of [c, back.console]) x.exec('step 1500');
    expect(back.console.sim.hash()).toBe(c.sim.hash());
    expect(trade(back.console).houses).toHaveLength(2);
  }, 60_000);
});
