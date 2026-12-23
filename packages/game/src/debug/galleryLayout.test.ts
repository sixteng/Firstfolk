import baseProduction from '@game/mod-base/production.json';
import { describe, expect, it } from 'vitest';
import { typeOfArt } from '@game/renderer';
import { MANIFEST } from '../art';
import { SPECIAL_KINDS } from '../ui/kinds';
import { BASE_HEIGHT, Gallery, galleryBuildingTypes, STATES, withStandInLife } from './galleryLayout';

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

  it('shows every building the data and the art know, the HQ included, without a list to keep', () => {
    const g = make();
    const ids = [
      ...baseProduction.buildings.map((b) => b.id),
      ...Object.keys(MANIFEST.buildings)
        .filter((id) => id !== '*')
        .map(typeOfArt),
      ...Object.values(SPECIAL_KINDS).map((k) => k.art),
    ];
    for (const id of ids) {
      for (let k = 0; k < STATES.length; k++)
        expect(g.item(`b:${id}:${k}`), `${id} state ${k}`).toBeDefined();
      expect(g.item(`v:${id}:0`), `${id} variant 0`).toBeDefined();
    }
    // The HQ in every construction stage, and every variant of it.
    const hq = g.frame.buildings!.filter((b) => b.type === 'hq');
    expect(new Set(hq.map((b) => b.construction)).size).toBeGreaterThan(2);
    const hqVariants = MANIFEST.buildings['hq']?.variants?.length ?? 1;
    expect(new Set(hq.map((b) => b.variant)).size).toBe(Math.min(hqVariants, 6));
    // And as the game draws a founded one: a depot flagged HQ with its quarters.
    const item = g.item('hq')!;
    expect(g.frame.depots!.some((d) => d.hq && d.col === item.col && d.row === item.row)).toBe(true);
    expect(g.frame.houses!.some((h) => h.quarters && h.col === item.col && h.row === item.row)).toBe(true);
  });

  it('picks up a building that only the art knows', () => {
    const g = new Gallery({
      manifest: { ...MANIFEST, buildings: { ...MANIFEST.buildings, 'new-hall': { model: 'x.glb' } } },
      buildingTypes: [],
      goods: [],
      variant: 0,
    });
    expect(g.item('b:new-hall:0')).toBeDefined();
    expect(galleryBuildingTypes([], MANIFEST)).toContain('hq');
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

  it('adds a stress town of working buildings and lived-in houses on free tiles', () => {
    const plain = make();
    const g = new Gallery({
      manifest: MANIFEST,
      buildingTypes: baseProduction.buildings.map((b) => b.id),
      goods: baseProduction.goods.map((g) => g.id),
      variant: 0,
      stress: 100,
    });
    expect(g.frame.buildings!.length - plain.frame.buildings!.length).toBe(100);
    expect(g.frame.houses!.length - plain.frame.houses!.length).toBe(50);
    const tiles = [...g.frame.buildings!, ...g.frame.houses!.filter((h) => !h.quarters)].map(
      (b) => `${b.col},${b.row}`,
    );
    expect(new Set(tiles).size).toBe(tiles.length);
    for (const b of g.frame.buildings!) expect(b.row).toBeLessThan(g.heightChunks * 64);
  });

  it('adds porters walking between the stress town buildings', () => {
    const plain = make();
    const g = new Gallery({
      manifest: MANIFEST,
      buildingTypes: baseProduction.buildings.map((b) => b.id),
      goods: baseProduction.goods.map((g) => g.id),
      variant: 0,
      stress: 100,
      walkers: 500,
    });
    const frame = g.stepWalkers();
    expect((frame.porters!.length - plain.stepWalkers().porters!.length) / 4).toBe(500);
    const footprint = new Set(
      g.frame
        .buildings!.map((b) => `${b.col},${b.row}`)
        .concat(g.frame.houses!.map((h) => `${h.col},${h.row}`)),
    );
    for (let i = 0; i + 3 < frame.porters!.length; i += 4) {
      expect(footprint.has(`${frame.porters![i]},${frame.porters![i + 1]}`)).toBe(false);
      expect(frame.porters![i + 1]).toBeLessThan(g.heightChunks * 64);
    }
  });

  it('mans the towers and the barracks only while they are held', () => {
    const { frame } = make();
    for (const type of ['guard-tower', 'watchtower', 'barracks']) {
      const all = frame.buildings!.filter((b) => b.type === type && b.construction === undefined);
      expect(all.length, type).toBeGreaterThan(1);
      for (const b of all) expect(b.garrison !== undefined, type).toBe(b.working);
    }
  });

  it('gives stand-in life effects only to buildings whose art has none', () => {
    const m = withStandInLife(MANIFEST);
    for (const [id, spec] of Object.entries(m.buildings)) {
      if (!spec.sockets) continue;
      const own = MANIFEST.buildings[id]!.effects;
      if (own) expect(spec.effects).toBe(own);
      else {
        expect(spec.effects?.['smoke_0']).toBeDefined();
        for (const s of spec.sockets) expect(s['smoke_0']).toBeDefined();
      }
    }
  });
});
