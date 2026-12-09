import { describe, expect, it } from 'vitest';
import { catalogOfMods, gameCatalog, STATUS_NAMES, statusText } from './catalog';
import { MANIFEST } from './art';
import { galleryBuildingTypes } from './debug/galleryLayout';
import { createGameSim } from './sim/createGameSim';
import { baseGameMods, type GameMod } from './sim/gameMods';
import { buildMenu } from './ui/buildMenu';
import { TIME_GROUPS } from './ui/statsView';

/** A mod with a good and a building the base game has never heard of. */
const AMBER: GameMod = {
  id: 'amber',
  version: '1',
  dependencies: ['base'],
  production: {
    goods: [{ id: 'amber', name: 'Amber', group: 'luxury' }],
    buildings: [{ id: 'amber-digger', name: 'Amber digger', maxWorkers: 1 }],
    recipes: [
      {
        id: 'dig-amber',
        building: 'amber-digger',
        inputs: [],
        outputs: [{ good: 'amber', amount: 1 }],
        ticks: 100,
      },
    ],
  },
};

describe('game catalog', () => {
  it('holds every base good and building with its name', () => {
    const c = gameCatalog();
    expect(c.goods.length).toBeGreaterThan(10);
    expect(c.goodName('planks')).toBe('Planks');
    expect(c.buildingName('sawmill')).toBe('Sawmill');
    expect(c.makes('sawmill')).toContain('planks');
    expect(c.rationTiers.length).toBeGreaterThan(0);
  });

  it("shows a mod's new good and building everywhere the views look", () => {
    const c = catalogOfMods([...baseGameMods(), AMBER]);
    // Names and ledger group, as the panels, statistics and Storage ledger show them.
    expect(c.goodName('amber')).toBe('Amber');
    expect(c.goodGroup('amber')).toBe('luxury');
    expect(c.goods.map((g) => g.id)).toContain('amber');
    // A building that makes something gets a Statistics tab and a "Makes" line.
    expect(c.buildingName('amber-digger')).toBe('Amber digger');
    expect(c.makes('amber-digger')).toEqual(['amber']);
    // The build menu lists it (under Other, as no tab names it).
    const tabs = buildMenu(
      c.buildMenu,
      c.buildings.map((b) => b.id),
      true,
    );
    expect(tabs.find((t) => t.id === 'other')?.items.map((i) => i.id)).toContain('amber-digger');
    // The simulation loads the same data: the UI and the game agree.
    const { sim } = createGameSim(1, [AMBER]);
    const types = sim.query('building-types', []) as { id: string }[];
    expect(types.map((t) => t.id)).toEqual(c.buildings.map((b) => b.id));
    // The graphics gallery (debug.html) lays out every building type the game loads.
    expect(
      galleryBuildingTypes(
        types.map((t) => t.id),
        MANIFEST,
      ),
    ).toContain('amber-digger');
  });

  it('has words for every building status and a statistics group for every finished one', () => {
    for (const [value, name] of STATUS_NAMES) {
      expect(statusText(value)).not.toBe(String(value));
      if (name === 'UnderConstruction') continue;
      expect(
        TIME_GROUPS.some((g) => (g.statuses as readonly string[]).includes(name)),
        name,
      ).toBe(true);
    }
  });
});
