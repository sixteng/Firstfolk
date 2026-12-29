/** What those who fight the player's soldiers and the soldiers ask of each other, declared here for all of them. */

/** The way some people are walking: its tiles (row * map width + col), the next one, and the cost they cover per tick. */
export interface Way {
  path: Int32Array;
  step: number;
  speed: number;
}

/** Other people who fight the player's soldiers, all on one tile (row * map width + col). */
export interface EnemyGroup {
  tile: number;
  /**
   * They are out on the player's account: soldiers leave their posts by
   * themselves for them, as for raiders on a raid. The others are only fought
   * by soldiers beside them.
   */
  raiding: boolean;
  /** The way they are walking, to head them off. Left out while they stand still. */
  way?: Way;
  /** The building (its tile) they are trying to take: everyone in it comes out to them, also those kept in. */
  besieges?: number;
}

/** Provided by military. */
export interface SoldiersService {
  /**
   * Where the raiders to go after are now (row * map width + col), -1 for
   * nowhere, and their camp while someone defends it, else -1. Soldiers leave
   * their posts by themselves only for `raiding` ones. `way`: the way those
   * are walking, to head them off. Left out while they stand still.
   */
  enemyAt(tile: number, raiding: boolean, camp: number, way?: Way): void;
  /** Everyone else the soldiers are at war with, all groups at once. Each soldier turns to the nearest, raiders included. */
  othersAt(groups: readonly EnemyGroup[]): void;
  /**
   * Soldiers near enough to come to a fight on this tile. Everyone inside a
   * building counts, also those kept in: else the player could steer a band by
   * hiding them.
   */
  guards(col: number, row: number): number;
  /**
   * Soldiers beside this tile and ready to fight, in id order, with their
   * strength in percent. Whoever has another group nearer fights that one
   * instead; on the same tile raiders come first (`others`: it is not raiders who ask).
   */
  fighters(col: number, row: number, others?: boolean): { id: number; strength: number }[];
  /** Wound a soldier. Null if they live; if they die of it, the goods they wore besides their weapon. */
  hit(id: number): string[] | null;
  /** Give won goods to these soldiers to carry home, the first ones first. Returns what they had hands for. */
  take(
    ids: readonly number[],
    goods: readonly { good: string; amount: number }[],
  ): { good: string; amount: number }[];
  /** Send these soldiers to a tile, to stand there and fight whoever is beside them. Returns how many can get there. */
  order(ids: readonly number[], col: number, row: number): number;
  /** Soldiers sent to this tile, those already there included. */
  sentTo(col: number, row: number): number;
  /** These soldiers took what stood on a free tile: it is a watchtower of the player's now, with as many of them in it as it has room for. */
  seize(ids: readonly number[], col: number, row: number): void;
}

declare module '@game/sim' {
  interface Services {
    soldiers: SoldiersService;
  }
  interface SimEvents {
    /** A soldier turned their back on enemies beside them. `strength` in percent. */
    'soldiers/left': { id: number; col: number; row: number; strength: number };
  }
}
