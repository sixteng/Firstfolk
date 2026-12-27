import { LOGISTICS_DEFAULTS } from '@game/logistics';
import { MILITARY_DEFAULTS } from '@game/military';
import { TERRITORY_DEFAULTS } from '@game/territory';

/**
 * The things the player builds that are not production buildings, as data:
 * every view (build menu, placement, map index, panels, the graphics gallery,
 * the UI stories) reads this table instead of switching over kinds. A
 * production building type is a kind too, described by the catalog; `kindOf`
 * answers for both.
 */
export interface BuildKind {
  /** Id the build menu and names use: headquarters, house, depot, trade-house, or a building type. */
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
  /**
   * A depot type (the logistics module's `depotTypes`): named to the build
   * rules and sized by that type's levels. Left out for a plain depot.
   */
  depotType?: string;
  /**
   * A depot add-on (warehouse, porter lodge): no area of its own. It goes
   * inside a depot's area and joins that depot.
   */
  addOn?: boolean;
  /** The console line that places it on a tile. */
  place(col: number, row: number): string;
  /** Its area radius in tiles, for a depot or the HQ; shown while placing. */
  radius?: number;
  /** Radius of the land it claims, in tiles (the base game's number); shown while placing. */
  claims?: number;
  /** The picture it shares, where it has none of its own. */
  picture?: string;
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
    hint: 'Porters and storage. Its area must touch another depot’s: together they form a network',
    siteNote: 'Its area, porters and storage start once it is built. Until then it is no part of a network.',
    rule: 'depot',
    place: (c, r) => `depot ${c} ${r}`,
    radius: NEW_DEPOT_RADIUS,
    reach: 0,
  },
  'mountain-depot': {
    id: 'mountain-depot',
    art: 'mountain-depot',
    name: 'Mountain depot',
    hint: 'A small depot that stands only on mountains: porters and storage for mines and quarries deep in a range',
    siteNote: 'Its area, porters and storage start once it is built. Until then it is no part of a network.',
    rule: 'depot',
    depotType: 'mountain-depot',
    place: (c, r) => `depot mountain-depot ${c} ${r}`,
    // Until the game says how big this type is (see `blueprintRadius`).
    radius: NEW_DEPOT_RADIUS,
    reach: 0,
  },
  warehouse: {
    id: 'warehouse',
    art: 'warehouse',
    name: 'Warehouse',
    hint: "Storage without workers. Place it inside a depot's area, near the buildings that fill it",
    siteNote: 'Once built it stores goods for the depot whose area it stands in.',
    rule: 'depot',
    depotType: 'warehouse',
    addOn: true,
    place: (c, r) => `depot warehouse ${c} ${r}`,
    reach: 0,
  },
  'porter-lodge': {
    id: 'porter-lodge',
    art: 'porter-lodge',
    name: 'Porter lodge',
    hint: "Bunks for more porters. Place it inside a depot's area, where the walks are long",
    siteNote: 'Once built its porters join the depot whose area it stands in, setting out from here.',
    rule: 'depot',
    depotType: 'porter-lodge',
    addOn: true,
    place: (c, r) => `depot porter-lodge ${c} ${r}`,
    reach: 0,
  },
  'trade-house': {
    id: 'trade-house',
    art: 'trade-house',
    name: 'Trading post',
    hint: 'Sends parties that found trading posts far away, each with a network of its own. Its caravans bring what this network lacks below Keep (or Make up to, for hubs) from other networks',
    siteNote: 'Caravans and founding parties can leave once it is built.',
    // A trade house follows the same rules as a production building.
    rule: 'building',
    place: (c, r) => `trade-house ${c} ${r}`,
    reach: 0,
  },
  // Not in the build menu: a party from a trade house builds it (see `Blueprint.house`).
  'trading-post': {
    id: 'trading-post',
    art: 'trade-house',
    name: 'Trading post',
    hint: 'A small depot, homes and trade in one, founded by a party from another trading post',
    siteNote: '',
    rule: 'depot',
    depotType: 'trading-post',
    place: () => '',
    radius: NEW_DEPOT_RADIUS,
    claims: TERRITORY_DEFAULTS.outpostRadius,
    picture: 'trade-house',
    reach: 0,
    once: true,
  },
  'guard-tower': {
    id: 'guard-tower',
    art: 'guard-tower',
    name: 'Guard tower',
    hint: 'Claims the land around it once a guard stands there. Place it on your own land, near the border',
    siteNote: 'It claims the land around it once it is built and a settler stands guard.',
    rule: 'building',
    place: (c, r) => `guard-tower ${c} ${r}`,
    claims: TERRITORY_DEFAULTS.towerRadius,
    reach: 0,
  },
  watchtower: {
    id: 'watchtower',
    art: 'watchtower',
    name: 'Watchtower',
    hint: `Claims far more land than a guard tower, once ${MILITARY_DEFAULTS.towerHold} soldiers stand in it. They come from a barracks`,
    siteNote: 'It claims the land around it once it is built and its soldiers have come from a barracks.',
    rule: 'building',
    place: (c, r) => `watchtower ${c} ${r}`,
    claims: MILITARY_DEFAULTS.towerRadius,
    reach: 0,
  },
  barracks: {
    id: 'barracks',
    art: 'barracks',
    name: 'Barracks',
    hint: 'Turns free settlers into soldiers, one weapon each. It trains for empty places in watchtowers, and for the soldiers you tell it to keep ready',
    siteNote: 'It trains soldiers once it is built and porters bring weapons.',
    rule: 'building',
    place: (c, r) => `barracks ${c} ${r}`,
    reach: 0,
  },
  charter: {
    id: 'charter',
    art: 'charter',
    name: 'Charter',
    hint: "The settlement's standing order to the crown: big deliveries, tier by tier, open new upgrades and eras. One, in the HQ's network",
    siteNote: 'Porters start bringing the first tier once it is built.',
    rule: 'building',
    place: (c, r) => `place-charter ${c} ${r}`,
    reach: 0,
    once: true,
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

/** A depot's kind id: headquarters, depot, or its depot type (mountain-depot). */
export const depotKind = (d: { hq: boolean; type?: string }): string =>
  d.hq ? 'headquarters' : (d.type ?? 'depot');

/** A network's depots, each followed by its porter lodges. Add-ons without porters (warehouses) are left out. */
export function depotsWithPorters<
  D extends { id: number; network: number; parent?: number; staff: number; wanted: number; type?: string },
>(depots: readonly D[], network: number): D[] {
  return depots
    .filter((d) => d.network === network && d.parent === undefined)
    .flatMap((d) => [
      d,
      ...depots.filter(
        (a) => a.parent === d.id && (a.staff > 0 || a.wanted > 0 || a.type === 'porter-lodge'),
      ),
    ]);
}

/** A depot's name in panels and lists: "Headquarters", "Depot 3" or "Mountain depot 5". */
export const depotName = (d: { hq: boolean; id: number; type?: string }): string =>
  d.hq ? SPECIAL_KINDS['headquarters']!.name : `${kindOf(depotKind(d)).name} ${d.id}`;
