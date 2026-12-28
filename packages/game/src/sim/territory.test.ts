import type { ConfigLayer } from '@game/sim';
import type { LandService, TerritorySnapshot } from '@game/territory';
import { offsetSteps } from '@game/world';
import { describe, expect, it } from 'vitest';
import { SimConsole } from '../console/simConsole';
import { createGameSim, FOUND_AT_START } from './createGameSim';
import { NORMAL_MAP, NORMAL_RULES } from './mapSettings';
import { checkSave, restoreGame, saveGame, SNAPSHOT_CLASSES, startGame } from './saveGame';

const flat = {
  id: 'small-flat',
  version: '0.0.0',
  title: 'Small flat test map',
  dependencies: ['base'],
  config: {
    world: { widthChunks: 3, heightChunks: 3, generator: 'flat' },
    population: { constructHouses: false },
    logistics: { constructDepots: false, connectDepots: false },
    production: { construction: false },
    territory: { construct: false, hqRadius: 8 },
  },
};

const DAY = 600;

type Tile = { col: number; row: number };

function start(settings: ConfigLayer = {}) {
  const { sim } = createGameSim(5, [flat], [FOUND_AT_START, settings]);
  const c = new SimConsole(sim, { seed: 5 });
  c.exec('step 10');
  const [hq] = c.exec('depots').value as Tile[];
  return { c, hq: hq! };
}
const land = (c: SimConsole) => c.sim.snapshot().modules['territory'] as TerritorySnapshot;
const ask = (c: SimConsole, line: string) => c.exec(line).value;
const owner = (c: SimConsole, t: Tile) => (ask(c, `tile-owner ${t.col} ${t.row}`) as { owner: number }).owner;
const reason = (c: SimConsole, kind: string, t: Tile) =>
  (ask(c, `can-build ${kind} ${t.col} ${t.row}`) as { reason: string | null }).reason;
const spot = (c: SimConsole, kind: string, near: Tile, radius = 5) =>
  ask(c, `build-spot ${kind} ${near.col} ${near.row} ${radius}`) as Tile;
const units = (c: SimConsole, good: string) =>
  (ask(c, 'piles') as { good: string; units: number }[])
    .filter((p) => p.good === good)
    .reduce((n, p) => n + p.units, 0);
const settlers = (c: SimConsole) =>
  (ask(c, 'population') as { pop: number; incoming: number }[]).reduce((n, p) => n + p.pop + p.incoming, 0);

/** A manned tower at the east edge of the HQ's area, and a depot on the land it wins, out of the HQ's reach. */
function outpost(distance = 13) {
  const { c, hq } = start();
  const at = spot(c, 'building:guard-tower', { col: hq.col + 6, row: hq.row }, 1);
  c.exec(`guard-tower ${at.col} ${at.row}; step 21`);
  expect(land(c).towers).toMatchObject([{ guards: 1, holding: true }]);
  const depot = spot(c, 'depot', { col: hq.col + distance, row: hq.row }, 1);
  c.exec(`depot ${depot.col} ${depot.row}; step 41`);
  expect(ask(c, 'depots')).toHaveLength(2);
  return { c, hq, at, depot };
}

/** A house and a woodcutter by the outpost's depot. */
function settle(c: SimConsole, depot: Tile) {
  const house = spot(c, 'house', depot);
  c.exec(`house ${house.col} ${house.row}; step 1`);
  const cutter = spot(c, 'building:woodcutter', depot);
  c.exec(`place woodcutter ${cutter.col} ${cutter.row}; step 60`);
}

describe('borders between two owners', () => {
  const service = (c: SimConsole) =>
    (c.sim as unknown as { services: Map<string, LandService> }).services.get('land')!;

  it('the first claim keeps a tile; given up, it goes to whoever else claims it', () => {
    const { c, hq } = start();
    const at = spot(c, 'building:guard-tower', { col: hq.col + 6, row: hq.row }, 1);
    // Theirs reaches into the HQ's land, and what the tower would have won.
    const them = { col: hq.col + 16, row: hq.row };
    service(c).stake(2, them.col, them.row, 8);
    expect(owner(c, { col: hq.col + 8, row: hq.row })).toBe(1);
    expect(owner(c, { col: hq.col + 9, row: hq.row })).toBe(2);
    expect(reason(c, 'house', { col: hq.col + 9, row: hq.row })).toBe('their-land');
    c.exec(`guard-tower ${at.col} ${at.row}; step 21`);
    expect(land(c).towers).toMatchObject([{ holding: true }]);
    expect(owner(c, { col: hq.col + 9, row: hq.row })).toBe(2);

    // Each has a border of their own.
    expect(land(c).borders.map((b) => b.owner)).toEqual([1, 2]);
    // They go: the tower, which claimed the same ground, has it now.
    service(c).unstake(2, them.col, them.row);
    expect(owner(c, { col: hq.col + 9, row: hq.row })).toBe(1);
    expect(land(c).borders.map((b) => b.owner)).toEqual([1]);
    // And the other way round: they claim it too, and get it once the tower has no guard.
    service(c).stake(2, them.col, them.row, 8);
    expect(owner(c, { col: hq.col + 9, row: hq.row })).toBe(1);
    c.exec('guards 0 0; step 21');
    expect(owner(c, { col: hq.col + 9, row: hq.row })).toBe(2);
  });

  it('a building on land that went to someone else falls to ruin', () => {
    const { c, hq, depot } = outpost();
    settle(c, depot);
    service(c).stake(2, hq.col + 16, hq.row, 8);
    c.exec('guards 0 0; step 21');
    expect(owner(c, depot)).toBe(2);
    expect(land(c).lost.length).toBeGreaterThan(0);
    c.exec(`step ${4 * DAY}`);
    expect(ask(c, 'depots')).toHaveLength(1);
  });

  it('the outline follows who owns each tile', () => {
    const { c, hq } = start();
    service(c).stake(2, hq.col + 16, hq.row, 8);
    for (const { owner: who, edges } of land(c).borders)
      for (let i = 0; i < edges.length; i += 3) {
        const [col, row, side] = [edges[i]!, edges[i + 1]!, edges[i + 2]!];
        const [dc, dr] = offsetSteps(row)[side]!;
        expect(owner(c, { col, row })).toBe(who);
        expect(owner(c, { col: col + dc, row: row + dr })).not.toBe(who);
      }
    // Round 8 steps of land: 6 sides of 8 tiles with 2 edges each, and one more at each corner.
    expect(land(c).borders[0]!.edges.length / 3).toBe(6 * (2 * 8 + 1));
  });
});

describe('borders', () => {
  it('let players build only on their own land, which the HQ claims first', () => {
    const { c, hq } = start();
    expect(owner(c, hq)).toBe(1);
    expect(owner(c, { col: hq.col + 8, row: hq.row })).toBe(1);
    expect(owner(c, { col: hq.col + 9, row: hq.row })).toBe(0);
    const out = { col: hq.col + 12, row: hq.row };
    for (const kind of ['depot', 'house', 'building', 'building:guard-tower'])
      expect(reason(c, kind, out)).toBe('not-your-land');
    c.exec(`depot ${out.col} ${out.row}; step 1`);
    expect(ask(c, 'depots')).toHaveLength(1);
    expect(ask(c, 'rejections')).toMatchObject([{ reason: 'not-your-land' }]);
  });

  it('move out with a guard tower, once it is built and has a guard', () => {
    const { c, hq } = start({ territory: { construct: true }, production: { construction: true } });
    const at = spot(c, 'building:guard-tower', { col: hq.col + 5, row: hq.row }, 2);
    const out = { col: at.col + 9, row: at.row };
    c.exec(`guard-tower ${at.col} ${at.row}; step 40`);
    expect(land(c).towers).toMatchObject([{ built: false, guards: 0, holding: false }]);
    expect(owner(c, out)).toBe(0);
    c.exec('step 2000');
    expect(land(c).towers).toMatchObject([{ built: true, guards: 1, holding: true }]);
    expect(owner(c, out)).toBe(1);
    expect(owner(c, { col: out.col + 1, row: out.row })).toBe(0);
    // More guards than one don't widen it; none at all gives it up.
    c.exec('guards 0 5; step 21');
    expect(land(c).towers[0]).toMatchObject({ wanted: 2, guards: 2 });
    c.exec('guards 0 0; step 21');
    expect(land(c).towers[0]).toMatchObject({ guards: 0, holding: false });
    expect(owner(c, out)).toBe(0);
  });

  it('stop what stands on lost land, and it goes on when the land is won back', () => {
    const { c, depot } = outpost();
    settle(c, depot);
    const before = settlers(c);
    expect(ask(c, 'buildings')).toMatchObject([{ type: 'woodcutter', workers: 1 }]);
    c.exec('guards 0 0; step 60');
    expect(land(c).lost.map((l) => l.daysLeft)).toEqual([3, 3, 3]);
    expect(ask(c, 'buildings')).toMatchObject([{ status: 'LandLost', workers: 0 }]);
    expect((ask(c, 'depots') as object[])[1]).toMatchObject({ lost: true, network: -1, staff: 0 });
    expect(ask(c, 'houses')).toMatchObject([{ quarters: true }, { lost: true, capacity: 0 }]);
    expect(settlers(c)).toBe(before);
    c.exec('guards 0 1; step 100');
    expect(land(c).lost).toEqual([]);
    expect(ask(c, 'buildings')).toMatchObject([{ workers: 1 }]);
    expect((ask(c, 'depots') as object[])[1]).toMatchObject({ network: 0 });
    expect((ask(c, 'depots') as object[])[1]).not.toHaveProperty('lost');
    expect((ask(c, 'houses') as { capacity: number }[])[1]!.capacity).toBeGreaterThan(0);
  });

  it('send people who lost their home to the nearest network with room', () => {
    // An area of its own: the depot stands too far out to touch the HQ's.
    const { c, hq, depot } = outpost(15);
    c.exec(`house ${hq.col} ${hq.row - 4}; house ${hq.col - 4} ${hq.row}; step 11`);
    const house = spot(c, 'house', depot);
    c.exec(`house ${house.col} ${house.row}; step 11; migrate 0 1 4; step 400`);
    const people = () => ask(c, 'population') as { network: number; pop: number; incoming: number }[];
    expect(people().find((p) => p.network === 1)!.pop).toBeGreaterThanOrEqual(4);
    const before = settlers(c);
    c.exec('guards 0 0; step 45');
    expect(land(c).lost).toHaveLength(2);
    expect(people().filter((p) => p.network !== 0 && p.pop > 0)).toEqual([]);
    expect(people().find((p) => p.network === 0)!.incoming).toBeGreaterThanOrEqual(4);
    expect(settlers(c)).toBe(before);
  });

  it('leave ruins after three days: half the cost and everything stored', () => {
    const { c, depot } = outpost();
    settle(c, depot);
    c.exec('guards 0 0; step 30');
    const id = (ask(c, 'depots') as { id: number }[])[1]!.id;
    const planks = (ask(c, 'depots') as { stock: Record<string, number> }[])[1]!.stock['planks'] ?? 0;
    c.exec(`step ${2 * DAY}`);
    expect(ask(c, 'depots')).toHaveLength(2);
    expect(land(c).lost.map((l) => l.daysLeft)).toEqual([1, 1, 1]);
    c.exec(`step ${DAY}`);
    expect(id).toBe(1);
    expect(ask(c, 'depots')).toHaveLength(1);
    expect(ask(c, 'buildings')).toEqual([]);
    expect(ask(c, 'houses')).toHaveLength(1);
    expect(land(c).lost).toEqual([]);
    // Depot 3 planks + 2 stone, house 2 planks, woodcutter 2 planks: half of each, rounded down.
    expect(units(c, 'planks')).toBeGreaterThanOrEqual(planks + 3);
    expect(units(c, 'stone')).toBe(1);
    // Nobody was lost with it.
    expect(settlers(c)).toBeGreaterThanOrEqual(20);
  });

  it('keep land another tower still holds, and give back half a torn-down tower', () => {
    const { c, at, depot } = outpost();
    const second = spot(c, 'building:guard-tower', { col: depot.col - 2, row: depot.row }, 3);
    c.exec(`guard-tower ${second.col} ${second.row}; step 41`);
    expect(land(c).towers).toHaveLength(2);
    c.exec('remove-guard-tower 0; step 2');
    expect(land(c).towers).toMatchObject([{ id: 1, holding: true }]);
    expect(land(c).lost).toEqual([]);
    expect(owner(c, depot)).toBe(1);
    expect(owner(c, at)).toBe(1);
    expect(units(c, 'planks')).toBe(1);
  });

  it('are off when the rule is: no towers, building anywhere', () => {
    const { c, hq } = start({ territory: { enabled: false } });
    expect(reason(c, 'building:guard-tower', { col: hq.col + 4, row: hq.row })).toBe('no-borders');
    expect(reason(c, 'depot', spot(c, 'depot', { col: hq.col + 12, row: hq.row }))).toBeNull();
    expect(land(c)).toMatchObject({ enabled: false, claims: [], towers: [] });
  });

  it('come back from a save, halfway to ruin', () => {
    const { c } = outpost();
    c.exec(`guards 0 0; step ${DAY}`);
    expect(land(c).lost).toHaveLength(1);
    c.exec('step 7');
    const again = createGameSim(5, [flat], [FOUND_AT_START]).sim;
    again.loadState(c.sim.saveState(SNAPSHOT_CLASSES), SNAPSHOT_CLASSES);
    expect(again.hash()).toBe(c.sim.hash());
    const c2 = new SimConsole(again, { seed: 5 });
    for (const x of [c, c2]) x.exec(`step ${3 * DAY}`);
    expect(land(c2).lost).toEqual([]);
    expect(again.hash()).toBe(c.sim.hash());
  });

  it('stay off in saves from before there were any', () => {
    const setup = { seed: 3, map: { ...NORMAL_MAP, size: 0 }, rules: NORMAL_RULES };
    const made = startGame(setup, {}, []);
    made.console.exec('step 5');
    const save = saveGame(setup, made.game, made.console);
    expect(save.rules).toMatchObject({ borders: true });
    const older: Partial<typeof NORMAL_RULES> = { ...save.rules };
    delete older.borders;
    const { save: old } = checkSave(JSON.parse(JSON.stringify({ ...save, rules: older })));
    expect(old!.rules).toMatchObject({ borders: false });
    const back = restoreGame(old!);
    expect(back).toMatchObject({ mode: 'state', hash: save.hash });
    expect(land(back.console).enabled).toBe(false);
  });
});
