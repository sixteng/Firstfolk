/** What the raiders module needs from the rest of the game, declared by its one consumer. */

/** A depot or warehouse as someone outside sees it. */
export interface Storeroom {
  site: number;
  col: number;
  row: number;
  /** Units on its shelves by good, sorted by good. Goods on their way in are not there yet. */
  held: { good: string; amount: number }[];
}

/** Units of a good that came into store on the same day. */
export interface Batch {
  good: string;
  amount: number;
  /** Since when they have been in store, for goods that go bad: only logistics reads it. */
  day?: number;
}

/** Provided by logistics. */
export interface StoreroomService {
  /** Every standing store, the HQ's first. */
  storerooms(): Storeroom[];
  /** Take up to `amount` units of a good off one store's shelves, for good. Returns what there was, oldest first. */
  rob(site: number, good: string, amount: number): Batch[];
  /**
   * Goods are left on the ground. Inside a depot's area porters bring them in,
   * like the pile of a torn-down building. Outside every area nobody does, and
   * after `days` dawns there they are gone. Food goes on getting older. True if
   * a depot's area covers the tile now.
   */
  leave(col: number, row: number, goods: readonly Batch[], days: number): boolean;
}

/** Provided by production. */
export interface WorkplaceService {
  /**
   * Finished workplaces. `works`: the map resources each works now, and the
   * middle of its work area; left out for one that works none or is switched off.
   */
  standing(): {
    type: string;
    col: number;
    row: number;
    works?: { resource: string; col: number; row: number }[];
  }[];
}

/** Provided by population. */
export interface VictimsService {
  /** Everyone at work on this tile dies, and word of it gets round. Returns how many there were. */
  kill(col: number, row: number): number;
}

declare module '@game/sim' {
  interface Services {
    storerooms: StoreroomService;
    victims: VictimsService;
    workplaces: WorkplaceService;
  }
  interface SimEvents {
    /** The player ended the neighbours' town, whose home stood here: so many of its people live by robbing now. */
    'rivals/scattered': { col: number; row: number; people: number };
  }
}
