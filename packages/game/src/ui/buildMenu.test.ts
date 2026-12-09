import baseProduction from '@game/mod-base/production.json';
import baseUi from '@game/mod-base/ui.json';
import { describe, expect, it } from 'vitest';
import { buildMenu } from './buildMenu';
import { kindOf, SPECIAL_KINDS } from './kinds';
import { iconUrl } from './icons';

const types = baseProduction.buildings.map((b) => b.id);

describe('build menu', () => {
  it('lists every building type once, plus houses, depots and trade houses', () => {
    const tabs = buildMenu(baseUi.buildMenu, types, true);
    const ids = tabs.flatMap((t) => t.items.map((i) => i.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of types) expect(ids).toContain(t);
    expect(ids).toEqual(expect.arrayContaining(['house', 'depot', 'trade-house']));
    // The base game's data puts everything in a named tab.
    expect(tabs.map((t) => t.id)).not.toContain('other');
  });

  it('shows only the headquarters before the settlement is founded, and never after', () => {
    const ids = (founded: boolean) =>
      buildMenu(baseUi.buildMenu, types, founded).flatMap((t) => t.items.map((i) => i.id));
    expect(ids(false)).toEqual(['headquarters']);
    expect(ids(true)).not.toContain('headquarters');
  });

  it("puts a mod's unlisted buildings under Other and skips ids the data lacks", () => {
    const tabs = buildMenu(
      [{ id: 'a', name: 'A', items: ['missing', 'well'] }],
      ['well', 'zoo', 'aviary'],
      true,
    );
    expect(tabs.map((t) => [t.id, t.items.map((i) => i.id)])).toEqual([
      ['a', ['well']],
      ['other', ['aviary', 'zoo']],
    ]);
  });

  it('knows how to place everything in the menu', () => {
    for (const tab of [
      ...buildMenu(baseUi.buildMenu, types, false),
      ...buildMenu(baseUi.buildMenu, types, true),
    ])
      for (const item of tab.items) {
        const kind = kindOf(item.id);
        expect(kind.place(3, 4)).toMatch(/ 3 4$/);
        expect(Boolean(SPECIAL_KINDS[item.id])).toBe(!types.includes(item.id));
      }
  });

  it('has a picture for everything in the menu and every good', () => {
    for (const tab of [
      ...buildMenu(baseUi.buildMenu, types, false),
      ...buildMenu(baseUi.buildMenu, types, true),
    ])
      for (const item of tab.items) expect(iconUrl(item.id), item.id).toBeTruthy();
    for (const g of baseProduction.goods) expect(iconUrl(g.id), g.id).toBeTruthy();
  });
});
