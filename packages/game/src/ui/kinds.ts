import { LOGISTICS_DEFAULTS } from '@game/logistics';

/**
 * The things the player builds that are not production buildings, as data:
 * every view (build menu, placement, map index, panels, the graphics gallery,
 * the UI stories) reads this table instead of switching over kinds. A
 * production building type is a kind too, described by the catalog; `kindOf`
 * answers for both.
 */
export interface BuildKind {
  /** Id the build menu, names and pictures use: headquarters, house, depot, trade-house, or a building type. */
  id: string;
  /** The building type the renderer and the art know it by (hq for the headquarters). */
  art: string;
  name: string;
  /** What it is for, on its build card. */
  hint: string;
  /** What it does once built, on its construction site's panel. */
  siteNote: string;
  /** The build rules it is checked against (the `can-build` query's kind). */
  rule: 'hq' | 'house' | 'depot' | 'building';
  /** The console line that places it on a tile. */
  place(col: number, row: number): string;
  /** Its area radius in tiles, for a depot or the HQ; shown while placing. */
  radius?: number;
  /** Tiles around its own that its model covers: a click there selects it. */
  reach: number;
  /** Placed once, and the tool closes after it. */
  once?: boolean;
}

/** Area radius of a new depot, and of the HQ, in tiles (the base game's numbers). */
export const NEW_DEPOT_RADIUS = LOGISTICS_DEFAULTS.depotLevels[0]!.radius;
export const HQ_RADIUS = LOGISTICS_DEFAULTS.hq.radius;

export const SPECIAL_KINDS: Readonly<Record<string, BuildKind>> = {
  headquarters: {
    id: 'headquarters',
    art: 'hq',
    name: 'Headquarters',
    hint: 'Place your headquarters: the first settlers live here',
    siteNote: '',
    rule: 'hq',
    place: (c, r) => `found ${c} ${r}`,
    radius: HQ_RADIUS,
    reach: 1,
    once: true,
  },
  house: {
    id: 'house',
    art: 'house',
    name: 'House',
    hint: 'Homes for settlers. Houses belong to the depot network that reaches them',
    siteNote: 'Settlers move in once it is built.',
    rule: 'house',
    place: (c, r) => `house ${c} ${r}`,
    reach: 0,
  },
  depot: {
    id: 'depot',
    art: 'depot',
    name: 'Depot',
    hint: 'Porters and storage. Depots whose areas touch form a network',
    siteNote: 'Its area, porters and storage start once it is built. Until then it is no part of a network.',
    rule: 'depot',
    place: (c, r) => `depot ${c} ${r}`,
    radius: NEW_DEPOT_RADIUS,
    reach: 0,
  },
  'trade-house': {
    id: 'trade-house',
    art: 'trade-house',
    name: 'Trade house',
    hint: 'Caravans bring what this network lacks below Min (or Max, for hubs) from other networks',
    siteNote: 'Caravans start once it is built.',
    // A trade house follows the same rules as a production building.
    rule: 'building',
    place: (c, r) => `trade-house ${c} ${r}`,
    reach: 0,
  },
};

/** The kind for an id: one of the special kinds, else a production building type named `name`. */
export function kindOf(id: string, name: (id: string) => string = (x) => x): BuildKind {
  return (
    SPECIAL_KINDS[id] ?? {
      id,
      art: id,
      name: name(id),
      hint: '',
      siteNote: 'It starts working once it is built.',
      rule: 'building',
      place: (c, r) => `place ${id} ${c} ${r}`,
      reach: 0,
    }
  );
}

/** A depot's name in panels and lists: "Headquarters" or "Depot 3". */
export const depotName = (d: { hq: boolean; id: number }): string =>
  d.hq ? SPECIAL_KINDS['headquarters']!.name : `Depot ${d.id}`;
