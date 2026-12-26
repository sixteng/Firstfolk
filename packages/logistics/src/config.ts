/** One depot size. A depot starts at level 0 and upgrades through the list. */
export interface DepotLevel {
  /** Area radius in tiles: porters serve buildings this far from the depot. */
  radius: number;
  /** Goods the depot can hold, counting goods on their way in. */
  storage: number;
  porterSlots: number;
  /**
   * What upgrading to this level costs (not used on level 0). Porters bring
   * it to the depot; the level goes up once all of it has come. Empty or
   * missing = the upgrade is free and instant.
   */
  upgradeCost?: { good: string; amount: number }[];
}

/**
 * A depot type besides the plain depot (e.g. the mountain depot): its own
 * sizes. It is placed with the depot command naming the type, its site's
 * construction kind is the type, and the build rules are asked with it.
 * Otherwise it is a depot like any other: area, porters, storage, networks.
 */
export interface DepotType {
  type: string;
  /** Sizes from level 0 up, as `depotLevels`. */
  levels: DepotLevel[];
  /**
   * An add-on (a warehouse, a porter lodge): no area of its own (radius 0).
   * It must stand inside a depot's area and joins the network of the nearest
   * depot whose area holds it: its storage and porters add to that depot's.
   * Its porters serve that depot's area but start and end every trip at the
   * add-on. Outside every area it stands idle: stock stays, porters leave.
   */
  addOn?: boolean;
  /**
   * It starts a network of its own (the trading post): it may not touch
   * another depot's area, and only a founding party builds it (see trade).
   */
  founds?: boolean;
}

export interface WearConfig {
  /** Wear added each time a porter steps onto a tile. */
  perStep: number;
  /** Wear never goes above this. */
  cap: number;
  /**
   * Every `decayEvery` ticks each worn tile loses `decayPercent` of its wear
   * (at least 1): unused paths grow back, and steady traffic settles at a wear
   * level that grows with it. 0 = no regrowth.
   */
  decayEvery: number;
  decayPercent: number;
  /** Wear at which a tile reaches band 1, 2, 3...: trodden, path, worn path. */
  bands: number[];
  /** A tile only drops a band once its wear is this far under the band's threshold. */
  hysteresis: number;
  /** Band changes are written to the map (and cost tables rebuilt) every this many ticks. */
  batchTicks: number;
}

export interface MudConfig {
  /** Seasons in which worn dirt is mud. */
  seasons: string[];
  /** Bands from this one up turn to mud. */
  fromBand: number;
}

export interface LogisticsConfig {
  /** Travel profile porters walk with (see the pathfinding config). */
  profile: string;
  depotLevels: DepotLevel[];
  /** Other depot types and their sizes. A list, so mods replace it whole. */
  depotTypes: DepotType[];
  /**
   * The headquarters: the settlement's first depot, founded by
   * 'logistics/found' (the player's first action). One per game, never
   * removed or upgraded. It holds the start stock, and its founding
   * ('settlement/founded') brings the first settlers' quarters.
   */
  hq: DepotLevel;
  /** Found the HQ on the map's first start position when the game begins, instead of waiting for the player. */
  foundAtStart: boolean;
  /**
   * A placed depot is a construction site first ('construction/start', kind
   * "depot"): no porters, storage or area until it is finished. The start
   * HQ is always finished.
   */
  constructDepots: boolean;
  /**
   * A new depot must touch the area of one that stands, so it joins that
   * network: only types that found networks stand apart.
   */
  connectDepots: boolean;
  /** Goods the HQ holds when it is founded. */
  startStock: { good: string; amount: number }[];
  /** Food it holds on top of that. A list of its own, so difficulty can set it alone. */
  startFood: { good: string; amount: number }[];
  /** Goods porters carry before all others: food, so nobody starves beside a full store. */
  firstGoods: string[];
  /**
   * Stock line for every good until the player sets one: trade never takes
   * stock below Min (Keep on screen), workshops stop at Max (Make up to).
   * Neither limits the other. Default lines import nothing.
   */
  defaultMin: number;
  defaultMax: number;
  /**
   * Stock lines for single goods until the player sets one, over the default:
   * e.g. wheat, which farms only grow in summer and must last the year. A list, so mods replace it whole.
   */
  lineDefaults: { good: string; min: number; max: number }[];
  /** Walking progress per tick. A step costs the tile's move cost, so grass at 60 and speed 10 is 6 ticks a tile. */
  porterSpeed: number;
  /** Crowding: a step costs this many percent more per (porters already on the tile)². */
  crowdPercent: number;
  /** After a delivery a porter picks up waiting goods this many tiles away instead of walking home empty. */
  backhaulRadius: number;
  /** Depot cost fields recomputed per tick, round robin, as wear changes the paths. */
  fieldsPerTick: number;
  /**
   * After this many jobs for its own area, an area's next porter goes to
   * another area of the network that lacks something this one has, even if its
   * own sites want it too. 0 = other areas only get what this one can spare.
   */
  relayTurn: number;
  /**
   * When nobody is in at the depot that holds a unit wanted further on, an idle
   * porter of the next depot on the way walks over and fetches it to its own
   * depot. Off: goods between depots only go with the porters of the one that
   * has them.
   */
  relayFetch: boolean;
  /** Buildings and sites the player may have marked First at once ('logistics/setFirst'). 0 = never any. */
  firstMax: number;
  /**
   * Drop-in: a building whose doorstep is full may have its own worker carry a
   * unit into a store this many tiles away or nearer, of one of these depot
   * types (the warehouse), in its own network, that takes the good and has
   * room. No types: never.
   */
  dropIn: { radius: number; types: string[] };
  /**
   * Overflow: a store that is `atPercent` full or more (goods on their way in
   * counted) has porters carry its surplus, what its area asks for left out,
   * to the nearest store of its network that takes it: one of these depot
   * types, or the HQ when `hq` is on, and less than `atPercent` full itself.
   * It goes on until the store is down to `toPercent`. One porter of the area
   * goes before any other work, so a busy depot gets emptied too; more go
   * only when nothing in the area waits for them. Stores of these types never
   * push themselves. No types and no `hq`: never.
   */
  overflow: { atPercent: number; toPercent: number; types: string[]; hq: boolean };
  wear: WearConfig;
  mud: MudConfig;
  /**
   * Per depot level (index = level reached, entry 0 unused): a milestone
   * ('unlocks/milestone', e.g. "charter-founding") the upgrade waits for.
   * Empty or "": no wait. Applies to every depot type.
   */
  upgradeMilestones: string[];
}

export const LOGISTICS_DEFAULTS: LogisticsConfig = {
  profile: 'porter',
  depotLevels: [
    { radius: 6, storage: 80, porterSlots: 4 },
    { radius: 8, storage: 200, porterSlots: 8 },
    { radius: 10, storage: 400, porterSlots: 14 },
  ],
  depotTypes: [],
  hq: { radius: 6, storage: 400, porterSlots: 8 },
  foundAtStart: false,
  constructDepots: false,
  connectDepots: false,
  startStock: [],
  startFood: [],
  firstGoods: [],
  defaultMin: 0,
  defaultMax: 0,
  lineDefaults: [],
  porterSpeed: 10,
  crowdPercent: 25,
  backhaulRadius: 4,
  fieldsPerTick: 1,
  relayTurn: 5,
  relayFetch: false,
  firstMax: 3,
  dropIn: { radius: 3, types: [] },
  overflow: { atPercent: 90, toPercent: 75, types: [], hq: false },
  wear: {
    perStep: 4,
    cap: 1000,
    decayEvery: 100,
    decayPercent: 1,
    bands: [30, 150, 500],
    hysteresis: 10,
    batchTicks: 20,
  },
  mud: { seasons: [], fromBand: 2 },
  upgradeMilestones: [],
};

export function checkConfig(c: LogisticsConfig): void {
  const posInt = (v: number) => Number.isInteger(v) && v >= 1;
  const natural = (v: number) => Number.isInteger(v) && v >= 0;
  if (c.depotLevels.length === 0) throw new Error('logistics: at least one depot level');
  const types = new Set<string>(['depot']);
  for (const t of c.depotTypes) {
    if (typeof t.type !== 'string' || t.type === '' || types.has(t.type))
      throw new Error(`logistics: depot type "${String(t.type)}" must be a new, non-empty name`);
    if (t.levels.length === 0) throw new Error(`logistics: depot type "${t.type}" needs at least one level`);
    if (t.addOn !== undefined && typeof t.addOn !== 'boolean')
      throw new Error(`logistics: depot type "${t.type}": addOn must be true or false`);
    if (t.founds !== undefined && (typeof t.founds !== 'boolean' || (t.founds && t.addOn)))
      throw new Error(
        `logistics: depot type "${t.type}": founds must be true or false, and not for an add-on`,
      );
    if (t.addOn && t.levels.some((l) => l.radius !== 0))
      throw new Error(`logistics: add-on "${t.type}" has no area: its radius must be 0`);
    types.add(t.type);
  }
  for (const l of [...c.depotLevels, ...c.depotTypes.flatMap((t) => t.levels), c.hq]) {
    if (!natural(l.radius) || !natural(l.storage) || !natural(l.porterSlots)) {
      throw new Error('logistics: depot level values must be non-negative integers');
    }
    for (const c of l.upgradeCost ?? []) {
      if (typeof c.good !== 'string' || c.good === '' || !natural(c.amount))
        throw new Error('logistics: an upgradeCost entry needs a good and a non-negative whole amount');
    }
  }
  if (
    !posInt(c.porterSpeed) ||
    !natural(c.crowdPercent) ||
    !natural(c.backhaulRadius) ||
    !posInt(c.fieldsPerTick) ||
    !natural(c.relayTurn)
  ) {
    throw new Error(
      'logistics: porterSpeed and fieldsPerTick must be positive, crowdPercent, backhaulRadius and relayTurn non-negative',
    );
  }
  if (!natural(c.firstMax)) throw new Error('logistics: firstMax must be a non-negative whole number');
  if (typeof c.relayFetch !== 'boolean') throw new Error('logistics: relayFetch must be true or false');
  const w = c.wear;
  if (
    ![w.perStep, w.decayPercent, w.hysteresis].every(natural) ||
    ![w.cap, w.decayEvery, w.batchTicks].every(posInt)
  ) {
    throw new Error('logistics: bad wear config');
  }
  if (w.cap > 0xffff) throw new Error('logistics: wear.cap must fit in 16 bits');
  for (let i = 0; i < w.bands.length; i++) {
    if (!posInt(w.bands[i]!) || (i > 0 && w.bands[i]! <= w.bands[i - 1]!)) {
      throw new Error('logistics: wear.bands must be rising positive integers');
    }
  }
  if (!natural(c.dropIn.radius) || !c.dropIn.types.every((t) => typeof t === 'string'))
    throw new Error('logistics: dropIn needs a non-negative radius and a list of depot types');
  const o = c.overflow;
  if (
    !posInt(o.atPercent) ||
    o.atPercent > 100 ||
    !natural(o.toPercent) ||
    o.toPercent >= o.atPercent ||
    !o.types.every((t) => typeof t === 'string')
  )
    throw new Error(
      'logistics: overflow needs whole percents, 0 <= toPercent < atPercent <= 100, and a list of depot types',
    );
  if (!natural(c.mud.fromBand)) throw new Error('logistics: mud.fromBand must be a non-negative integer');
  const line = (min: number, max: number) => natural(min) && natural(max);
  if (!line(c.defaultMin, c.defaultMax))
    throw new Error('logistics: defaultMin and defaultMax must be integers from 0');
  for (const k of c.lineDefaults) {
    if (typeof k.good !== 'string' || !line(k.min, k.max)) {
      throw new Error('logistics: lineDefaults entries need a good, and min and max as integers from 0');
    }
  }
}
