/**
 * What trade needs from the rest of the game beyond the Network interface
 * (declared by production) and Workforce. Declared here by its one consumer,
 * and only as wide as trade needs today.
 */

/**
 * One stock line of a network, for the whole network:
 * - below `min` the stock is the network's own; trade never takes it.
 * - between `min` and `max` it is free for other networks to order.
 * - at `max` workshops stop (production reads that through Network).
 */
export interface StockLine {
  good: string;
  min: number;
  max: number;
  /**
   * How far trade houses import: false (the default) up to `min`, what the
   * network needs for itself; true up to `max`, to stock up for others (a hub).
   */
  toMax: boolean;
}

/** Provided by logistics, which owns the stock lines. */
export interface StockLineService {
  /** The stock lines the player set for a network (no default lines), in a fixed order. */
  lines(network: number): readonly StockLine[];
  /** A good's line in a network: the player's, or the default one. */
  line(network: number, good: string): StockLine;
}

/** Caravans walked these tiles (row * mapWidth + col) this tick; each step wears like `amount` footsteps. */
export interface TradeTraffic {
  tiles: number[];
  amount: number;
}

declare module '@game/sim' {
  interface Services {
    stockLines: StockLineService;
  }
  interface SimEvents {
    /** Trade → logistics: caravan footsteps, so trade routes wear in like porter paths. */
    'trade/traffic': TradeTraffic;
    /** A caravan unloaded an order at the buyer's trade house (sites of both houses). For statistics. */
    'trade/arrived': { fromSite: number; toSite: number; good: string; amount: number };
  }
}

export {};
