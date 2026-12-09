/**
 * What trade needs from the rest of the game beyond the Network interface
 * (declared by production) and Workforce. Declared here by its one consumer,
 * and only as wide as trade needs today.
 */

/** One line of a network's Keep list. */
export interface KeepLine {
  good: string;
  /** Target stock for the whole network. */
  amount: number;
  /**
   * Reserved (false): the stock is for this network's own use and never
   * exported. Available (true): the network holds it, but others may take it.
   */
  available: boolean;
}

/** Provided by logistics, which owns the Keep lists. */
export interface KeepListService {
  /** The Keep lines the player set for a network (no default lines), in a fixed order. */
  lines(network: number): readonly KeepLine[];
}

/** Caravans walked these tiles (row * mapWidth + col) this tick; each step wears like `amount` footsteps. */
export interface TradeTraffic {
  tiles: number[];
  amount: number;
}

declare module '@game/sim' {
  interface Services {
    keepLists: KeepListService;
  }
  interface SimEvents {
    /** Trade → logistics: caravan footsteps, so trade routes wear in like porter paths. */
    'trade/traffic': TradeTraffic;
  }
}

export {};
