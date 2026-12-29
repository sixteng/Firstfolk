/**
 * The interfaces production needs from the rest of the game. Production only
 * talks to these: it never knows about porters, depots, paths or housing.
 *
 * They are declared here, by their one consumer, and are only as wide as
 * production needs today. Whoever provides one (logistics, housing, world)
 * implements the interface as written; move the declaration somewhere shared
 * once a second consumer needs it.
 */

/** Provided by logistics. Goods are identified by their data id. */
export interface NetworkService {
  /**
   * Register a building's doorstep. Returns a site id the network uses in every
   * other call and event. Which network the site belongs to is the network's call.
   * `rotation` (0..5) is the way the player turned the building; left out, World picks its door.
   */
  addSite(col: number, row: number, rotation?: number): number;
  /** Forget a site, with its open requests and offers. */
  removeSite(site: number): void;
  /**
   * Optional: the building at a site is gone, but goods offered there stay as a
   * pile until carried away; then the site goes. Open requests close at once.
   * Without it, the caller falls back to removeSite and the goods are lost.
   */
  abandon?(site: number): void;
  /** The network a site belongs to, or -1 if none. May change as the network grows. */
  networkOf(site: number): number;
  /** Units of a good in a network, including goods in transit. */
  stock(network: number, good: string): number;
  /**
   * Optional: units of a good that sites in a network asked for and nobody is
   * bringing yet. Lets a low-priority taker (the Charter) wait its turn.
   */
  open?(network: number, good: string): number;
  /** The network's Make up to (Max) for a good: production works until the stock reaches it. */
  target(network: number, good: string): number;
  /**
   * Ask for `amount` more units of a good to be brought to a site. Requests add up.
   * Each unit arrives as a 'network/delivered' event; the network never cancels one
   * on its own.
   */
  request(site: number, good: string, amount: number): void;
  /**
   * Optional: take back up to `amount` units of a site's requests for a good
   * that nobody is bringing yet, newest first. Units already on their way
   * still arrive. Returns how many it took back. Without it, everything asked
   * for arrives.
   */
  withdraw?(site: number, good: string, amount: number): number;
  /**
   * Optional: whether a site comes before the others. Units it waits for are
   * kept for it, down to the network's last: nobody but sites the player
   * marked First gets one of those goods until it has them.
   */
  ahead?(site: number, on: boolean): void;
  /** Did the player mark a site First? */
  isFirst?(site: number): boolean;
  /** Optional: units of a good a site asked for and nobody is bringing yet. */
  waiting?(site: number, good: string): number;
  /**
   * Optional: units of a good that other sites of the network asked for, nobody
   * is bringing yet, and that come before what this site asked for. All of
   * them (but those of sites it is served before) if it asked for none.
   * With `anyRank`: all that others asked for, whoever is served first.
   */
  before?(site: number, good: string, anyRank?: boolean): number;
  /**
   * `amount` new units are waiting on a site's doorstep. Offers add up. Each
   * unit taken away arrives as a 'network/pickedUp' event.
   */
  offer(site: number, good: string, amount: number): void;
  /**
   * Optional: take up to `amount` units of a good straight out of a network's
   * stores (what nobody is fetching yet), for people who eat there. Returns
   * the units taken.
   */
  take?(network: number, good: string, amount: number): number;
  /**
   * Optional: a new day began. Units of these goods that have lain in stores
   * and on doorsteps for as many days as given go bad: they are gone, and each
   * loss is a 'network/spoiled' event (and 'network/pickedUp' for a doorstep).
   * Until it is first called, nothing in the network goes bad.
   */
  spoil?(keeps: ReadonlyMap<string, number>, day: number): void;
  /**
   * Optional: a site's doorstep is full and its own worker offers to carry one
   * unit of a good into a store nearby (a warehouse a few tiles off). If the
   * network has one that takes it, the unit leaves the pile at once (a
   * 'network/pickedUp' event) and the answer is the ticks the worker needs
   * there and back; 0 = nowhere to take it.
   */
  dropIn?(site: number, good: string): number;
  /**
   * Optional: `count` settlers now work as porters for this site alone (a
   * porter station): they fetch its inputs and carry its output, and serve no
   * other site. 0 = none. Without it, a porter station does nothing.
   */
  stationPorters?(site: number, count: number): void;
}

/** Provided by housing and population. */
export interface WorkforceService {
  /**
   * Ask for up to `count` workers for a site. Returns how many were given.
   * With `first`, those it didn't get are kept for it: until it asks again or
   * releases, free settlers go to no other site of the network, except to one
   * marked First, or that began to wait like this earlier.
   */
  claim(site: number, count: number, first?: boolean): number;
  /**
   * Optional: this workplace feeds its workers, and says when they go without
   * ('workforce/hungry'). Everyone else eats from their network's depots. Say
   * so while it has workers; it is forgotten once the last one goes.
   */
  feedsWorkers?(site: number): void;
  /** Return workers from a site to the pool. */
  release(site: number, count: number): void;
  /**
   * Optional: ask for up to `count` builders for a construction site. The
   * network's own builders come first (builders' huts, then the HQ's), then
   * free settlers. Give them back with `releaseBuilders`. Without it, builders
   * are claimed like any worker.
   */
  claimBuilders?(site: number, count: number): number;
  /** Optional: builders from `claimBuilders` go home. */
  releaseBuilders?(site: number, count: number): void;
  /**
   * Optional: `count` of a site's workers are builders kept ready for its
   * network (a builders' hut). 0 = none, or the hut is gone.
   */
  keepBuilders?(site: number, count: number): void;
  /**
   * Optional: `count` of a site's workers leave its network for good with a
   * founding party. Until `settle` or `comeHome` they belong to no network.
   * Returns how many of them are clothed.
   */
  setOut?(site: number, count: number): number;
  /** Optional: a party moves in at a new outpost: `beds` homes on the depot at `site`, and the settlers. */
  settle?(home: {
    site: number;
    col: number;
    row: number;
    beds: number;
    count: number;
    clothed: number;
  }): void;
  /** Optional: a party is back: its settlers join the network of `site`, or the HQ's if that has none. */
  comeHome?(site: number, count: number, clothed: number): void;
  /**
   * Optional: one of a site's workers becomes a soldier. Soldiers belong to no
   * network and need no home, but count as the player's settlers and eat.
   * Returns 1 if they are clothed, 0 if not, null if nobody works there.
   */
  enlist?(site: number): number | null;
  /** Optional: a soldier is a settler again, in the network of `site`, or the HQ's if that has none. */
  dismiss?(site: number, clothed: number): void;
  /** Optional: a hungry soldier stationed at `site` leaves for good, which costs reputation like any settler lost. */
  desert?(site: number): void;
  /** Optional: a soldier fell in a fight. The town loses them, but nobody blames it: no reputation lost. */
  die?(): void;
  /**
   * How fast a site's workers work, in percent (100 = full speed). Long
   * commutes, cold, winter shortages and hunger lower it; 0 = they stopped.
   * `col`, `row`: the site's tile.
   */
  efficiency(site: number, col: number, row: number): number;
}

/** Provided by the world. A resource is named by the recipe data, e.g. "forest". */
export interface ResourceService {
  /**
   * Whether a building at (col, row) can work the resource right now: there is
   * some left in reach, and it is not frozen, out of season or exhausted.
   */
  canWork(resource: string, col: number, row: number): boolean;
  /** Take one unit of work from the resource. Finite deposits shrink; renewable ones may recover. */
  take(resource: string, col: number, row: number): void;
  /**
   * Why a building that works this resource may not be placed at (col, row), as
   * a reason code, or null if it may: a mine needs a known find in its reach.
   */
  placeCheck(resource: string, col: number, row: number): string | null;
  /**
   * A building that works the resource was placed at (col, row) (held) or
   * removed. Lets the resource keep other work off its ground, e.g. foresters
   * off a farm's fields. Optional: stand-ins may ignore it.
   */
  claim?(resource: string, col: number, row: number, held: boolean): void;
  /**
   * Optional: how many tiles from the building the middle of its work area may
   * be moved for this resource. 0, or no answer at all: it works around itself.
   */
  areaRange?(resource: string): number;
  /**
   * Optional: cycles of work left in reach of (col, row) for a resource that
   * runs out for good (a deposit). Null for one that never does.
   */
  left?(resource: string, col: number, row: number): number | null;
  /** Optional: how many tiles in reach of (col, row) could be worked right now, to compare places by. */
  tiles?(resource: string, col: number, row: number): number;
  /** Optional: whether a building at (col, row) could work a tile now that passes a test, one on somebody's land for example. */
  reaches?(resource: string, col: number, row: number, test: (col: number, row: number) => boolean): boolean;
  /**
   * Optional: the tile a building at (col, row) working this resource should
   * face: the nearest deposit or water in its reach, whatever the season. Null
   * when there is none, or for resources spread all around (trees, fields).
   */
  facing?(resource: string, col: number, row: number): { col: number; row: number } | null;
}

export interface SiteGoods {
  site: number;
  good: string;
  amount: number;
}

declare module '@game/sim' {
  interface Services {
    network: NetworkService;
    workforce: WorkforceService;
    resources: ResourceService;
  }
  interface SimEvents {
    /** Goods arrived at a site that requested them. */
    'network/delivered': SiteGoods;
    /** Logistics: the depot that stood at a site is gone, for whoever shares its building. */
    'network/depotRemoved': { site: number };
    /** Goods were taken from a site's doorstep. */
    'network/pickedUp': SiteGoods;
    /** Goods went bad in a network's stores, on its doorsteps or in its workplaces (-1 = in no network). */
    'network/spoiled': { network: number; good: string; amount: number };
    /**
     * Another module put up a site that must be built first (a house, depot or
     * trade house). `kind` picks its cost in `production.siteCosts`. Production
     * asks the network for the goods and a builder from the workforce, and
     * answers with 'construction/finished'.
     */
    'construction/start': { site: number; kind: string; col: number; row: number };
    /**
     * The player removed that site before it was finished ('construction/remove').
     * Production has sent its builder home and freed its tile; the owner forgets it.
     */
    'construction/cancel': { site: number };
    /** The site is built: its owner may start using it. */
    'construction/finished': { site: number };
    /**
     * Another module's finished building came down (fell to ruin, or the player
     * tore it down). Its owner has offered the goods stored in it and forgotten
     * it, but kept its site: production, which knows what a `kind` costs,
     * leaves refundPercent of that there too and gives the site up.
     */
    'construction/demolished': { site: number; kind: string };
    /**
     * The land under the building on this tile no longer belongs to its owner.
     * Whichever module the building is stops it: its people leave and nothing
     * is brought or fetched until 'territory/regained'.
     */
    'territory/lost': { col: number; row: number };
    /** The land under a stopped building is its owner's again: it goes on. */
    'territory/regained': { col: number; row: number };
    /**
     * A building stood too long on lost land: it goes, leaving part of its
     * cost and what it held as a pile on the ground.
     */
    'territory/ruined': { col: number; row: number };
    /**
     * Raiders wrecked the finished guard tower or workplace on this tile: it
     * goes and leaves nothing, and a tower's land goes with it.
     */
    'raiders/wrecked': { col: number; row: number };
    /**
     * Other people took the player's guard tower, watchtower or trading post on
     * this tile: it is no longer the player's, with all that is still in it, and
     * the land it held is nobody's.
     */
    'land/taken': { col: number; row: number };
  }
}
