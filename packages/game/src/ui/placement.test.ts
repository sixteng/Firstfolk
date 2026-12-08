import type { DepotSnapshot } from '@game/logistics';
import type { HouseSnapshot } from '@game/population';
import { describe, expect, it } from 'vitest';
import { checkPlacement, MapIndex, placeCommand, tilesAround } from './placement';

const depot = (col: number, row: number, radius = 6): DepotSnapshot => ({
  id: 0,
  col,
  row,
  level: 0,
  radius,
  network: 0,
  staff: 0,
  granted: 0,
  wanted: 4,
  priority: 0,
  stock: {},
});
const hq = (col: number, row: number): HouseSnapshot => ({
  id: 0,
  col,
  row,
  level: 0,
  quarters: true,
  network: 0,
  residents: 0,
  capacity: 10,
  firewood: 0,
  cold: false,
  upgrading: false,
});

describe('placement', () => {
  const index = new MapIndex({
    logistics: { depots: [depot(10, 10)], goods: [], porters: new Int32Array(), piles: new Int32Array() },
    population: { networks: [], houses: [hq(12, 10)] },
  });
  const sawmill = { kind: 'building', building: 'sawmill' } as const;

  it('accepts land inside a depot area', () => {
    expect(checkPlacement(sawmill, 11, 12, 'grass', index).ok).toBe(true);
  });

  it('refuses water, taken tiles, unknown ground and tiles no depot reaches', () => {
    expect(checkPlacement(sawmill, 11, 12, 'shallow-water', index).ok).toBe(false);
    expect(checkPlacement(sawmill, 12, 10, 'grass', index).reason).toMatch(/already/);
    expect(checkPlacement(sawmill, 11, 12, undefined, index).ok).toBe(false);
    expect(checkPlacement(sawmill, 30, 30, 'grass', index).reason).toMatch(/depot/);
  });

  it('lets depots go anywhere on land, and the HQ once inside a depot area', () => {
    expect(checkPlacement({ kind: 'depot' }, 30, 30, 'grass', index).ok).toBe(true);
    expect(index.founded).toBe(true);
    expect(checkPlacement({ kind: 'found' }, 30, 30, 'grass', index).ok).toBe(false);
    const unfounded = new MapIndex({
      logistics: { depots: [depot(10, 10)], goods: [], porters: new Int32Array(), piles: new Int32Array() },
    });
    expect(checkPlacement({ kind: 'found' }, 11, 12, 'grass', unfounded).ok).toBe(true);
    expect(checkPlacement({ kind: 'found' }, 30, 30, 'grass', unfounded).ok).toBe(false);
  });

  it('builds the same console lines the dev console takes', () => {
    expect(placeCommand(sawmill, 3, 4)).toBe('place sawmill 3 4');
    expect(placeCommand({ kind: 'depot' }, 3, 4)).toBe('depot 3 4');
    expect(placeCommand({ kind: 'house' }, 3, 4)).toBe('house 3 4');
    expect(placeCommand({ kind: 'found' }, 3, 4)).toBe('found 3 4');
  });

  it('counts a hex area of radius r as 3r(r+1)+1 tiles', () => {
    expect(tilesAround(10, 11, 0)).toHaveLength(1);
    expect(tilesAround(10, 11, 1)).toHaveLength(7);
    expect(tilesAround(10, 10, 6)).toHaveLength(127);
  });
});
