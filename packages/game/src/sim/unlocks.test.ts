import { mergeProduction, parseProduction } from '@game/production';
import { describe, expect, it } from 'vitest';
import baseProduction from '@game/mod-base/production.json';
import baseMod from '@game/mod-base/mod.json';
import { SimConsole } from '../console/simConsole';
import { createGameSim, FOUND_AT_START } from './createGameSim';
import { unlockRules } from './unlockRules';

const flat = {
  id: 'small-flat',
  version: '0.0.0',
  title: 'Small flat test map',
  dependencies: ['base'],
  config: { world: { widthChunks: 2, heightChunks: 2, generator: 'flat' } },
};

type Tile = { col: number; row: number };
interface Unlocks {
  opened: { building: string; tick: number }[];
  atStart: string[];
  locked: {
    building: string;
    needs: { goods?: string[][]; deposit?: string; hidden?: boolean; event?: string };
  }[];
}

function start() {
  const { sim } = createGameSim(5, [flat], [FOUND_AT_START]);
  const c = new SimConsole(sim, { seed: 5 });
  const [depot] = c.exec('depots').value as (Tile & { radius: number })[];
  return { c, depot: depot! };
}
const unlocks = (c: SimConsole) => c.exec('unlocks').value as Unlocks;
const open = (c: SimConsole) => {
  const u = unlocks(c);
  return [...u.atStart, ...u.opened.map((o) => o.building)].sort();
};
const lockedSet = (c: SimConsole) => new Set(unlocks(c).locked.map((l) => l.building));

describe('building unlocks', () => {
  it('opens the start set, and what the start stock feeds, once the HQ stands', () => {
    const { c } = start();
    c.exec('step 10');
    expect(open(c)).toEqual(
      [
        'builders-hut',
        'farm',
        'fisher',
        'forester',
        'prospector',
        'quarry',
        'sheep-farm',
        'smokehouse',
        'well',
        'woodcutter',
        'woodworker',
      ].sort(),
    );
    // Locked ones say what they lack: an input, a deposit to find, a milestone.
    const needs = Object.fromEntries(unlocks(c).locked.map((l) => [l.building, l.needs]));
    expect(needs['sawmill']).toEqual({ goods: [['offcuts', 'logs']] });
    expect(needs['bakery']).toEqual({ goods: [['flour'], ['water']] });
    expect(needs['iron-mine']).toEqual({ deposit: 'iron-ore', hidden: true });
    expect(needs['clay-pit']).toEqual({ deposit: 'clay' });
    expect(needs['weaponsmith']).toEqual({ event: 'military' });
    expect(needs['trade-house']).toEqual({ event: 'second-network' });
  });

  it('refuses to place a locked building, and opens it for good once its input arrives', () => {
    const { c, depot } = start();
    const at = c.exec(`build-spot building ${depot.col} ${depot.row} ${depot.radius}`).value as Tile;
    expect(
      (c.exec(`can-build building ${at.col} ${at.row} sawmill`).value as { reason: string }).reason,
    ).toBe('locked');
    c.exec(`place sawmill ${at.col} ${at.row}; step`);
    expect(c.exec('buildings').value).toEqual([]);
    expect(c.exec('rejections').value).toMatchObject([{ reason: 'locked' }]);

    c.exec('add-stock logs 1; step 10');
    expect(lockedSet(c).has('sawmill')).toBe(false);
    expect(lockedSet(c).has('charcoal-burner')).toBe(false);
    const snap = c.sim.snapshot().modules['unlocks'] as { recent: { building: string }[] };
    expect(snap.recent.map((r) => r.building)).toEqual(
      expect.arrayContaining(['sawmill', 'charcoal-burner']),
    );
    expect(c.exec(`place sawmill ${at.col} ${at.row}; step`).ok).toBe(true);
    expect(c.exec('buildings').value).toHaveLength(1);
    // Permanent: the logs going again changes nothing.
    c.exec('add-stock logs -1; step 10');
    expect(lockedSet(c).has('sawmill')).toBe(false);
  });

  it('opens deposit buildings when a deposit is found, and the rest on milestones', () => {
    const { c } = start();
    c.exec('step 10');
    c.exec('prospected iron-ore; step');
    expect(lockedSet(c).has('iron-mine')).toBe(false);
    c.exec('milestone military; step');
    expect(lockedSet(c).has('weaponsmith')).toBe(false);
  });

  it('opens the trade house once a second depot network stands (and the Hamlet era is reached)', () => {
    const { c, depot } = start();
    c.exec('milestone rank-hamlet');
    const far = { col: depot.col + depot.radius * 2 + 10, row: depot.row };
    c.exec(`depot ${far.col} ${far.row}; step`);
    for (let t = 0; t < 6000 && (c.exec('depots').value as unknown[]).length < 2; t += 100)
      c.exec('step 100');
    c.exec('step 10');
    const nets = new Set((c.exec('depots').value as { network: number }[]).map((d) => d.network));
    expect(nets.size).toBe(2);
    expect(lockedSet(c).has('trade-house')).toBe(false);
  });

  it('plays the same with unlocks off: everything open from the start', () => {
    const { sim } = createGameSim(5, [flat], [FOUND_AT_START, { unlocks: { enabled: false } }]);
    const c = new SimConsole(sim, { seed: 5 });
    c.exec('step 10');
    expect(unlocks(c).locked).toEqual([]);
  });
});

describe('the unlock path in the base game data', () => {
  it('reaches every building from the start set and start stock', () => {
    const { data, problems } = parseProduction(baseProduction);
    expect(problems).toEqual([]);
    const merged = mergeProduction([data]);
    const config = baseMod.config as { logistics: { startStock: { good: string }[] } };
    const rules = unlockRules(merged);
    const held = new Set(config.logistics.startStock.map((s) => s.good));
    // Deposits can always be found (clay is in every start kit; prospecting finds the rest) and milestones reached.
    const opened = new Set<string>();
    for (let changed = true; changed;) {
      changed = false;
      for (const r of rules) {
        if (opened.has(r.building)) continue;
        if (r.inputs && !r.inputs.some((list) => list.every((slot) => slot.some((g) => held.has(g)))))
          continue;
        opened.add(r.building);
        changed = true;
        for (const recipe of merged.recipes)
          if (recipe.building === r.building)
            for (const o of [...recipe.outputs, ...recipe.byproducts]) held.add(o.good);
      }
    }
    expect(merged.buildings.filter((b) => !opened.has(b.id)).map((b) => b.id)).toEqual([]);
    // Every good gets made.
    expect(merged.goods.filter((g) => !held.has(g.id)).map((g) => g.id)).toEqual([]);
  });
});
