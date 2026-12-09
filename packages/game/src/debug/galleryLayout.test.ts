import baseProduction from '@game/mod-base/production.json';
import { describe, expect, it } from 'vitest';
import { MANIFEST } from '../art';
import { BASE_HEIGHT, Gallery, STATES } from './galleryLayout';

const make = () =>
  new Gallery({
    manifest: MANIFEST,
    buildingTypes: baseProduction.buildings.map((b) => b.id),
    goods: baseProduction.goods.map((g) => g.id),
    variant: 0,
  });

describe('graphics gallery layout', () => {
  it('shows every building type in every state, one item per tile', () => {
    const g = make();
    for (const b of baseProduction.buildings)
      for (let k = 0; k < STATES.length; k++) expect(g.item(`b:${b.id}:${k}`)).toBeDefined();
    const tiles = g.items.map((i) => `${i.col},${i.row}`);
    expect(new Set(tiles).size).toBe(tiles.length);
    expect(g.frame.buildings!.filter((b) => b.construction !== undefined).length).toBeGreaterThan(0);
  });

  it('reshapes the ground under an item and levels it like the game', () => {
    const g = make();
    const id = 'b:house:6';
    const item = g.item(id)!;
    expect(
      g.edit(id, { centre: 0, direction: 9, slope: 3, ring: Array(6).fill(null), flatten: false }),
    ).not.toEqual([]);
    const sloped = g.ringHeights(item);
    expect(Math.max(...sloped.ring) - Math.min(...sloped.ring)).toBeGreaterThan(0);
    g.edit(id, { centre: 0, direction: 9, slope: 3, ring: Array(6).fill(null), flatten: true });
    const level = g.ringHeights(item);
    expect(new Set([level.centre, ...level.ring]).size).toBe(1);
    g.resetAll();
    expect(g.ringHeights(item).centre).toBe(BASE_HEIGHT);
    expect(g.chunk(0).height![0]).toBe(BASE_HEIGHT);
  });
});
