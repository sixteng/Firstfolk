import type { DepotSnapshot } from '@game/logistics';
import { Status, type BuildingSnapshot } from '@game/production';
import type { HouseSnapshot } from '@game/population';
import { describe, expect, it } from 'vitest';
import {
  blueprintRadius,
  canBuildQuery,
  depotAreaHighlights,
  depotJoined,
  HQ_RADIUS,
  isUnderConstruction,
  MapIndex,
  networkNote,
  networksTouched,
  NEW_DEPOT_RADIUS,
  placeCommand,
  placementVerdict,
  tilesAround,
  touchesPlanned,
} from './placement';

const depot = (col: number, row: number, radius = 6): DepotSnapshot => ({
  id: 0,
  col,
  row,
  level: 0,
  hq: false,
  storage: 80,
  radius,
  network: 0,
  staff: 0,
  busy: 0,
  granted: 0,
  wanted: 4,
  porterSlots: 4,
  priority: 0,
  stock: {},
  incoming: {},
  rules: {},
  unserved: [],
});
const house = (col: number, row: number, quarters = false): HouseSnapshot => ({
  id: 0,
  col,
  row,
  level: 0,
  quarters,
  network: 0,
  residents: 0,
  capacity: 10,
  firewood: 0,
  fuel: [],
  cold: false,
  upgrading: false,
});

describe('placement', () => {
  const index = new MapIndex({
    logistics: { depots: [depot(10, 10)], goods: [], porters: new Int32Array(), piles: new Int32Array() },
    population: { networks: [], houses: [house(12, 10)] },
  });
  const sawmill = { id: 'sawmill' };

  it('finds what stands where', () => {
    expect(index.at(12, 10)?.kind).toBe('house');
    expect(index.at(11, 12)).toBeUndefined();
    expect(index.founded).toBe(false);
  });

  it('indexes the HQ once, with its quarters, and selects it from the tiles its walls cover', () => {
    const hqIndex = new MapIndex({
      logistics: {
        depots: [{ ...depot(20, 20), hq: true }],
        goods: [],
        porters: new Int32Array(),
        piles: new Int32Array(),
      },
      population: { networks: [], houses: [house(20, 20, true)] },
      production: {
        buildings: [],
        extensionsOpen: [],
        sites: [{ site: 4, kind: 'house', col: 21, row: 20, construction: 0, builders: 0, materials: {} }],
      },
    });
    expect(hqIndex.founded).toBe(true);
    expect(hqIndex.things.map((t) => t.kind)).toEqual(['depot', 'site']);
    expect(hqIndex.at(20, 20)).toMatchObject({ kind: 'depot', quarters: { quarters: true } });
    for (const t of tilesAround(20, 20, 1)) {
      // A site on a wall tile stays clickable.
      expect(hqIndex.at(t.col, t.row)?.kind).toBe(t.col === 21 && t.row === 20 ? 'site' : 'depot');
    }
  });

  it("asks the simulation's build rules and puts their answer into words", () => {
    expect(canBuildQuery(sawmill, 3, 4)).toBe('can-place sawmill 3 4');
    expect(canBuildQuery({ id: 'headquarters' }, 3, 4)).toBe('can-build hq 3 4');
    expect(placementVerdict(null)).toEqual({ ok: true, reason: '' });
    expect(placementVerdict(undefined)).toMatchObject({ ok: false, reason: /Checking/ });
    expect(placementVerdict('no-depot').reason).toMatch(/depot/);
    expect(placementVerdict('water').reason).toMatch(/water/);
    expect(placementVerdict('mod-reason')).toEqual({ ok: false, reason: 'mod-reason' });
  });

  it('builds the same console lines the dev console takes', () => {
    expect(placeCommand(sawmill, 3, 4)).toBe('place sawmill 3 4');
    expect(placeCommand({ id: 'depot' }, 3, 4)).toBe('depot 3 4');
    expect(placeCommand({ id: 'house' }, 3, 4)).toBe('house 3 4');
    expect(placeCommand({ id: 'headquarters' }, 3, 4)).toBe('found 3 4');
    expect(placeCommand({ id: 'trade-house' }, 3, 4)).toBe('trade-house 3 4');
    // Turned: the rotation rides as the last word of the command and of the rules' query.
    expect(placeCommand(sawmill, 3, 4, 2)).toBe('place sawmill 3 4 2');
    expect(placeCommand({ id: 'headquarters' }, 3, 4, 0)).toBe('found 3 4 0');
    expect(canBuildQuery(sawmill, 3, 4, 5)).toBe('can-place sawmill 3 4 5');
    expect(canBuildQuery({ id: 'trade-house' }, 3, 4, 1)).toBe('can-build building 3 4 trade-house 1');
    expect(canBuildQuery({ id: 'house' }, 3, 4, 1)).toBe('can-build house 3 4 1');
  });

  it('checks trade houses with the building rules and indexes them for selection', () => {
    expect(canBuildQuery({ id: 'trade-house' }, 3, 4)).toBe('can-build building 3 4 trade-house');
    const withTrade = new MapIndex({
      trade: {
        houses: [
          {
            id: 3,
            col: 9,
            row: 12,
            network: 0,
            priority: 0,
            caravans: 2,
            wanted: 2,
            maxCaravans: 6,
            links: [],
          },
        ],
        goods: [],
        caravans: new Int32Array(),
      },
    });
    expect(withTrade.at(9, 12)).toMatchObject({ kind: 'tradeHouse', id: 3 });
  });

  it('counts a hex area of radius r as 3r(r+1)+1 tiles', () => {
    expect(tilesAround(10, 11, 0)).toHaveLength(1);
    expect(tilesAround(10, 11, 1)).toHaveLength(7);
    expect(tilesAround(10, 10, 6)).toHaveLength(127);
  });
});

describe('depot areas while placing', () => {
  const depots = [
    { col: 10, row: 10, radius: 6, network: 0 },
    { col: 40, row: 10, radius: 6, network: 2 },
  ];

  it('colours each depot area by its network and adds planned and ghost areas', () => {
    const list = depotAreaHighlights(depots, [{ col: 10, row: 30 }], { col: 25, row: 10, radius: 6 });
    const count = (pred: (h: (typeof list)[number]) => boolean) => list.filter(pred).length;
    const area = tilesAround(0, 0, 6).length;
    expect(count((h) => h.style === 'area' && h.network === 0)).toBe(area);
    expect(count((h) => h.style === 'area' && h.network === 2)).toBe(area);
    expect(count((h) => h.style === 'planned')).toBe(tilesAround(0, 0, NEW_DEPOT_RADIUS).length);
    expect(count((h) => h.style === 'ghost')).toBe(area);
  });

  it('finds the networks a new depot would touch', () => {
    // Areas of radius 6 touch up to 13 tiles apart.
    expect(networksTouched(depots, 23, 10, 6)).toEqual([0]);
    expect(networksTouched(depots, 25, 10, 6)).toEqual([]);
    expect(networksTouched(depots, 25, 10, 8)).toEqual([0, 2]);
  });

  it('says what a new depot does to the networks', () => {
    expect(networkNote([])).toBe('starts a new network');
    expect(networkNote([3])).toBe('joins network 3');
    expect(networkNote([0, 2])).toBe('links network 0 and network 2 into one');
    expect(networkNote([0, 2, 5])).toBe('links network 0, network 2 and network 5 into one');
    expect(networkNote([], true)).toBe('joins the depot being built nearby');
    const names = ['Home', 'Oakridge', 'Hillside'];
    expect(networkNote([0, 2], false, (n) => names[n]!)).toBe('links Home and Hillside into one');
    expect(touchesPlanned([{ col: 10, row: 10 }], 23, 10, 6)).toBe(true);
    expect(touchesPlanned([{ col: 10, row: 10 }], 24, 10, 6)).toBe(false);
  });

  it('knows the area of a depot and of the HQ only', () => {
    expect(blueprintRadius({ id: 'depot' })).toBe(NEW_DEPOT_RADIUS);
    expect(blueprintRadius({ id: 'headquarters' })).toBe(HQ_RADIUS);
    expect(blueprintRadius({ id: 'house' })).toBeNull();
  });
});

describe('construction sites in the map index', () => {
  const site = {
    site: 7,
    kind: 'depot',
    col: 5,
    row: 6,
    construction: 10,
    builders: 0,
    materials: { planks: { have: 1, need: 3 } },
  };

  it('makes a house, depot or trade-house site clickable', () => {
    const t = new MapIndex({ production: { buildings: [], extensionsOpen: [], sites: [site] } }).at(5, 6);
    expect(t).toMatchObject({ kind: 'site', id: 7, info: { kind: 'depot' } });
  });

  it('finds the finished building where a selected site stood', () => {
    const before = new MapIndex({ production: { buildings: [], extensionsOpen: [], sites: [site] } }).at(
      5,
      6,
    )!;
    const after = new MapIndex({
      logistics: { depots: [depot(5, 6)], porters: new Int32Array(), goods: [], piles: new Int32Array() },
    });
    expect(after.same(before)).toMatchObject({ kind: 'depot', col: 5, row: 6 });
  });
});

describe('isUnderConstruction', () => {
  const building = (construction?: number): BuildingSnapshot => ({
    id: 1,
    type: 'woodcutter',
    col: 3,
    row: 4,
    workers: 0,
    workersWanted: 1,
    maxWorkers: 1,
    status: Status.Working,
    recipe: null,
    percent: 0,
    rationTier: null,
    doorstep: 0,
    extensions: [],
    freeSlots: 0,
    ...(construction === undefined ? {} : { construction }),
  });

  it('marks sites and unfinished buildings, not finished ones', () => {
    const site = { site: 2, kind: 'house', col: 1, row: 1, construction: 40, builders: 1, materials: {} };
    expect(isUnderConstruction({ kind: 'site', id: 2, col: 1, row: 1, info: site })).toBe(true);
    expect(isUnderConstruction({ kind: 'building', id: 1, col: 3, row: 4, info: building(0) })).toBe(true);
    expect(isUnderConstruction({ kind: 'building', id: 1, col: 3, row: 4, info: building() })).toBe(false);
    expect(isUnderConstruction({ kind: 'house', id: 0, col: 1, row: 2, info: house(1, 2) })).toBe(false);
    expect(isUnderConstruction({ kind: 'depot', id: 0, col: 5, row: 6, info: depot(5, 6) })).toBe(false);
  });
});

describe('depot add-ons when placing', () => {
  const at = (id: number, col: number, row: number, radius = 6) => ({ ...depot(col, row, radius), id });
  it('has no area of its own: placing one shows only the areas it may go in', () => {
    expect(blueprintRadius({ id: 'warehouse' })).toBeNull();
    expect(blueprintRadius({ id: 'porter-lodge' })).toBeNull();
    const warehouse = { ...at(3, 12, 10, 0), parent: 0 };
    expect(depotAreaHighlights([warehouse], [], null)).toEqual([]);
    expect(networksTouched([warehouse], 13, 10, 6)).toEqual([]);
  });

  it('joins the nearest depot whose area holds the tile, as the game does', () => {
    const depots = [at(0, 10, 10), at(1, 16, 10), { ...at(2, 12, 10, 0), parent: 0 }];
    expect(depotJoined(depots, 11, 10)?.id).toBe(0);
    expect(depotJoined(depots, 15, 10)?.id).toBe(1);
    expect(depotJoined(depots, 40, 40)).toBeNull();
    // A tile its porters can't reach isn't in its area.
    const cut = [{ ...at(0, 10, 10), unserved: [11, 10] }];
    expect(depotJoined(cut, 11, 10)).toBeNull();
  });
});
