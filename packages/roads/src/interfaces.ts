/** What the roads module needs from the rest of the game, declared by its one consumer. */

/** Two depots that goods are relayed between, straight from one to the other. */
export interface RelayLink {
  /** Depot ids. The busier direction comes first. */
  from: number;
  to: number;
  /** Relay trips a day, both directions: a running average, in hundredths. */
  tripsPerDay100: number;
}

/** Provided by logistics. */
export interface RelayService {
  /** Values of the 'path-band' layer below this are dry; muddy tiles hold their band plus this. */
  readonly bands: number;
  /** Links porters relay goods over these days, busiest first. */
  links(): RelayLink[];
  /**
   * The way porters walk now from one depot to another of its network, as tile
   * indices (row * map width + col) without the depots' own tiles, and the
   * ticks one trip takes on empty paths. Null if there is no way, or if the
   * two are not depots of one network. With `as`, the ticks are those the same
   * way would take if its tiles in `tiles` held `value` on a map layer.
   */
  route(
    from: number,
    to: number,
    as?: { layer: string; value: number; tiles: ReadonlySet<number> },
  ): { tiles: number[]; ticks: number } | null;
  /**
   * A site on open ground: goods can be asked for and offered there like at a
   * building's doorstep, but nothing stands on the tile and nobody walks round it.
   */
  openSite(col: number, row: number): number;
}

/** Provided by unlocks. */
export interface MilestoneService {
  /** Whether a milestone was reached. Always true when unlocks are switched off. */
  reached(name: string): boolean;
}

declare module '@game/sim' {
  interface Services {
    relays: RelayService;
    milestones: MilestoneService;
  }
  interface SimEvents {
    /** What some tiles cost to walk changed, in these map chunks (sorted): routes over them are stale. */
    'paths/changed': { chunks: number[] };
  }
}
