/** What the raiders module needs from the rest of the game, declared by its one consumer. */

/** Provided by territory. */
export interface LandService {
  /** Where the player holds land: every tile within `radius` steps of a tile. Empty in a game without borders. */
  claims(): { col: number; row: number; radius: number }[];
  /** Finished guard towers. */
  towers(): { col: number; row: number }[];
}

/** A depot or warehouse as someone outside sees it. */
export interface Storeroom {
  site: number;
  col: number;
  row: number;
  /** Units on its shelves by good, sorted by good. Goods on their way in are not there yet. */
  held: { good: string; amount: number }[];
}

/** Provided by logistics. */
export interface StoreroomService {
  /** Every standing store, the HQ's first. */
  storerooms(): Storeroom[];
  /** Take up to `amount` units of a good off one store's shelves, for good. Returns how many there were. */
  rob(site: number, good: string, amount: number): number;
}

/** Provided by production. */
export interface WorkplaceService {
  /** Finished workplaces. */
  standing(): { type: string; col: number; row: number }[];
}

declare module '@game/sim' {
  interface Services {
    land: LandService;
    storerooms: StoreroomService;
    workplaces: WorkplaceService;
  }
}
