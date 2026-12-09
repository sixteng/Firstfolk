import { describe, expect, it } from 'vitest';
import { SimConsole } from '../console/simConsole';
import { createGameSim, FOUND_AT_START } from './createGameSim';

const flat = {
  id: 'small-flat',
  version: '0.0.0',
  title: 'Small flat test map',
  dependencies: ['base'],
  config: { world: { widthChunks: 2, heightChunks: 2, generator: 'flat' } },
};

type Tile = { col: number; row: number };
type Site = {
  site: number;
  kind: string;
  col: number;
  row: number;
  materials: Record<string, { have: number; need: number }>;
};

function start() {
  const { sim } = createGameSim(5, [flat], [FOUND_AT_START]);
  const c = new SimConsole(sim, { seed: 5 });
  const [depot] = c.exec('depots').value as (Tile & { radius: number })[];
  return { c, depot: depot! };
}

const sites = (c: SimConsole) => c.exec('sites').value as Site[];

/** Step until no site is left, up to `limit` ticks. Returns the ticks it took. */
function buildAll(c: SimConsole, limit = 6000): number {
  for (let t = 0; t < limit; t += 100) {
    if (sites(c).length === 0) return t;
    expect(c.exec('step 100').ok).toBe(true);
  }
  return limit;
}

describe('construction of houses, depots and trade houses', () => {
  it('houses only house people once they are built', () => {
    const { c, depot } = start();
    const list = () => c.exec('houses').value as { built?: false }[];
    const houses = list().length;
    const capacity = () => (c.exec('population').value as { capacity: number }[])[0]!.capacity;
    c.exec('step'); // the start depot's porter bunks count from the first tick
    const before = capacity();
    const at = c.exec(`build-spot house ${depot.col} ${depot.row} ${depot.radius}`).value as Tile;
    expect(c.exec(`house ${at.col} ${at.row}; step`).ok).toBe(true);

    // Listed at once, as a house still being built.
    expect(list()).toHaveLength(houses + 1);
    expect(list().at(-1)).toMatchObject({ col: at.col, row: at.row, built: false });
    expect(sites(c)).toMatchObject([{ kind: 'house', col: at.col, row: at.row }]);
    expect(sites(c)[0]!.materials['planks']!.need).toBeGreaterThan(0);
    // The tile is taken while it is being built.
    expect((c.exec(`can-build house ${at.col} ${at.row}`).value as { reason: string }).reason).toBe(
      'occupied',
    );
    expect(capacity()).toBe(before);

    expect(buildAll(c)).toBeLessThan(6000);
    expect(list()).toHaveLength(houses + 1);
    expect(list().every((h) => h.built === undefined)).toBe(true);
    expect(capacity()).toBeGreaterThan(before);
  });

  it('builds a depot outside every area with goods and a builder from the nearest depot', () => {
    const { c, depot } = start();
    const far = { col: depot.col + depot.radius + 10, row: depot.row };
    expect(c.exec(`depot ${far.col} ${far.row}; step`).ok).toBe(true);
    // A site, not a depot: no porters, stock or area yet.
    expect(c.exec('depots').value).toHaveLength(1);
    expect(sites(c)).toMatchObject([{ kind: 'depot', ...far }]);
    expect((c.exec(`can-build house ${far.col + 2} ${far.row}`).value as { reason: string }).reason).toBe(
      'no-depot',
    );

    expect(buildAll(c)).toBeLessThan(6000);
    const depots = c.exec('depots').value as (Tile & { network: number })[];
    expect(depots).toHaveLength(2);
    expect(depots[1]).toMatchObject(far);
    expect(
      (c.exec(`can-build house ${far.col + 2} ${far.row}`).value as { reason: string | null }).reason,
    ).toBeNull();
  });

  it('opens a trade house only once it is built', () => {
    const { c, depot } = start();
    const tradeHouses = () => (c.exec('trade-stats').value as { tradeHouses: number }).tradeHouses;
    const at = c.exec(`build-spot building ${depot.col} ${depot.row} ${depot.radius}`).value as Tile;
    // A trade house is locked until there is a second network, and costs bricks.
    c.exec(`trade-house ${at.col} ${at.row}; step`);
    expect(c.exec('rejections').value).toMatchObject([{ reason: 'locked' }]);
    expect(c.exec('unlock trade-house; add-stock bricks 2; step').ok).toBe(true);
    expect(c.exec(`trade-house ${at.col} ${at.row}; step`).ok).toBe(true);
    expect(tradeHouses()).toBe(0);
    expect(sites(c)).toMatchObject([{ kind: 'trade-house', col: at.col, row: at.row }]);
    expect(buildAll(c)).toBeLessThan(6000);
    expect(tradeHouses()).toBe(1);
  });

  it('removes house, depot and trade-house sites before they are built', () => {
    const { c, depot } = start();
    const reason = (kind: string, t: Tile) =>
      (c.exec(`can-build ${kind} ${t.col} ${t.row}`).value as { reason: string | null }).reason;
    const house = c.exec(`build-spot house ${depot.col} ${depot.row} ${depot.radius}`).value as Tile;
    expect(c.exec(`house ${house.col} ${house.row}; step`).ok).toBe(true);
    const trade = c.exec(`build-spot building ${depot.col} ${depot.row} ${depot.radius}`).value as Tile;
    expect(c.exec(`unlock trade-house; step; trade-house ${trade.col} ${trade.row}; step`).ok).toBe(true);
    const far = { col: depot.col + depot.radius + 10, row: depot.row };
    expect(c.exec(`depot ${far.col} ${far.row}; step 200`).ok).toBe(true);
    expect(
      sites(c)
        .map((x) => x.kind)
        .sort(),
    ).toEqual(['depot', 'house', 'trade-house']);
    const houses = (c.exec('houses').value as unknown[]).length;

    for (const site of sites(c)) expect(c.exec(`remove-site ${site.site}; step`).ok).toBe(true);
    expect(sites(c)).toEqual([]);
    expect((c.exec('houses').value as unknown[]).length).toBe(houses - 1);
    // The tiles are free again, and nothing gets built there.
    expect(reason('house', house)).toBeNull();
    expect(reason('building', trade)).toBeNull();
    expect(reason('depot', far)).toBeNull();
    c.exec('step 3000');
    expect(c.exec('depots').value).toHaveLength(1);
    expect((c.exec('trade-stats').value as { tradeHouses: number }).tradeHouses).toBe(0);
    expect((c.exec('houses').value as unknown[]).length).toBe(houses - 1);
  });
});
