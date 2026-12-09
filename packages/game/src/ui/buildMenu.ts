import type { Blueprint } from './placement';

/** One tab of the build menu as data (mods/base/ui.json). */
export interface MenuCategory {
  id: string;
  name: string;
  /** Production building ids, or one of the special ids in SPECIAL. */
  items: string[];
}

export interface MenuItem {
  /** The id its name and picture go by. */
  id: string;
  blueprint: Blueprint;
}

export interface MenuTab {
  id: string;
  name: string;
  items: MenuItem[];
}

/** Things the build menu places that are not production buildings. */
const SPECIAL: Record<string, Blueprint> = {
  headquarters: { kind: 'found' },
  house: { kind: 'house' },
  depot: { kind: 'depot' },
  'trade-house': { kind: 'tradeHouse' },
};

/** The menu id a blueprint goes by (for its name and picture). */
export function blueprintId(b: Blueprint): string {
  switch (b.kind) {
    case 'found':
      return 'headquarters';
    case 'house':
      return 'house';
    case 'depot':
      return 'depot';
    case 'tradeHouse':
      return 'trade-house';
    case 'building':
      return b.building;
  }
}

/**
 * The build menu's tabs: the categories with the building types the loaded
 * data defines. Listed ids the data lacks are left out; types no category
 * lists go under "Other", so a mod's buildings always show. Before the
 * settlement is founded the headquarters is the only thing to build, so it is
 * all the menu shows; after that it is gone. Empty tabs are dropped.
 */
export function buildMenu(
  categories: readonly MenuCategory[],
  types: readonly string[],
  founded: boolean,
): MenuTab[] {
  const known = new Set(types);
  const listed = new Set<string>();
  const tabs: MenuTab[] = [];
  const item = (id: string): MenuItem | null => {
    if (listed.has(id)) return null;
    const special = SPECIAL[id];
    if (special) {
      if (special.kind === 'found' && founded) return null;
      listed.add(id);
      return { id, blueprint: special };
    }
    if (!known.has(id)) return null;
    listed.add(id);
    return { id, blueprint: { kind: 'building', building: id } };
  };
  for (const c of categories) {
    tabs.push({ id: c.id, name: c.name, items: c.items.map(item).filter((i): i is MenuItem => i !== null) });
  }
  const rest = [...types].filter((t) => !listed.has(t)).sort();
  tabs.push({ id: 'other', name: 'Other', items: rest.map(item).filter((i): i is MenuItem => i !== null) });
  if (!founded) {
    for (const t of tabs) t.items = t.items.filter((i) => i.blueprint.kind === 'found');
  }
  return tabs.filter((t) => t.items.length > 0);
}
