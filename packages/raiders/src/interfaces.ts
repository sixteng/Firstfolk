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
  /** Finished workplaces. */
  standing(): { type: string; col: number; row: number }[];
}

/** Provided by population. */
export interface VictimsService {
  /** Everyone at work on this tile dies, and word of it gets round. Returns how many there were. */
  kill(col: number, row: number): number;
}

/** The way raiders are walking: its tiles (row * map width + col), the next one, and the cost they cover per tick. */
export interface RaidersWay {
  path: Int32Array;
  step: number;
  speed: number;
}

/** Provided by military. */
export interface SoldiersService {
  /**
   * Where the raiders to go after are now (row * map width + col), -1 for
   * nowhere, and their camp while someone defends it, else -1. Soldiers leave
   * their posts by themselves only for `raiding` ones. `way`: the way those
   * are walking, to head them off. Left out while they stand still.
   */
  enemyAt(tile: number, raiding: boolean, camp: number, way?: RaidersWay): void;
  /**
   * Soldiers near enough to come to a fight on this tile. Everyone inside a
   * building counts, also those kept in: else the player could steer a band by
   * hiding them.
   */
  guards(col: number, row: number): number;
  /** Soldiers beside this tile and ready to fight, in id order, with their strength in percent. */
  fighters(col: number, row: number): { id: number; strength: number }[];
  /** Wound a soldier. Null if they live; if they die of it, the goods they wore besides their weapon. */
  hit(id: number): string[] | null;
  /** Give won goods to these soldiers to carry home, the first ones first. Returns what they had hands for. */
  take(
    ids: readonly number[],
    goods: readonly { good: string; amount: number }[],
  ): { good: string; amount: number }[];
}

declare module '@game/sim' {
  interface Services {
    soldiers: SoldiersService;
    storerooms: StoreroomService;
    victims: VictimsService;
    workplaces: WorkplaceService;
  }
  interface SimEvents {
    /** A soldier turned their back on raiders beside them. `strength` in percent. */
    'soldiers/left': { id: number; col: number; row: number; strength: number };
  }
}
