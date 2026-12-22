import { SPECIAL_KINDS } from './kinds';

/** One tab of the build menu as data (mods/base/ui.json). */
export interface MenuCategory {
  id: string;
  name: string;
  /** Production building ids, or kind ids (headquarters, house, depot, trade-house…: see SPECIAL_KINDS). */
  items: string[];
}

/** One card: a kind id or building type id, which is also what it places (a Blueprint). */
export interface MenuItem {
  id: string;
}

export interface MenuTab {
  id: string;
  name: string;
  items: MenuItem[];
}

/** The headquarters: the only thing to build before the settlement is founded, and gone after. */
const isHq = (id: string) => SPECIAL_KINDS[id]?.rule === 'hq';

/**
 * The build menu's tabs: the categories with the building types the loaded
 * data defines. Listed ids the data lacks are left out; types no category
 * lists go under "Other", so a mod's buildings always show. Before the
 * settlement is founded the headquarters is the only thing to build, so it is
 * all the menu shows; after that it is gone. `without` are ids this game has
 * no use for (guard towers with borders off). Empty tabs are dropped.
 */
export function buildMenu(
  categories: readonly MenuCategory[],
  types: readonly string[],
  founded: boolean,
  without: readonly string[] = [],
): MenuTab[] {
  const known = new Set(types);
  const listed = new Set<string>();
  const tabs: MenuTab[] = [];
  const item = (id: string): MenuItem | null => {
    if (listed.has(id) || without.includes(id)) return null;
    if (SPECIAL_KINDS[id] ? isHq(id) && founded : !known.has(id)) return null;
    listed.add(id);
    return { id };
  };
  for (const c of categories) {
    tabs.push({ id: c.id, name: c.name, items: c.items.map(item).filter((i): i is MenuItem => i !== null) });
  }
  const rest = [...types].filter((t) => !listed.has(t)).sort();
  tabs.push({ id: 'other', name: 'Other', items: rest.map(item).filter((i): i is MenuItem => i !== null) });
  if (!founded) {
    for (const t of tabs) t.items = t.items.filter((i) => isHq(i.id));
  }
  return tabs.filter((t) => t.items.length > 0);
}
