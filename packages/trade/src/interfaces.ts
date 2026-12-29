/**
 * What trade needs from the rest of the game beyond the Network interface
 * (declared by production) and Workforce. Declared here by its one consumer,
 * and only as wide as trade needs today.
 */

export type ImportTo = 'nothing' | 'keep' | 'make';

/**
 * One stock line of a network, for the whole network. Its two numbers don't
 * limit each other, and either may be the higher one:
 * - `min` is Keep on screen: only stock above it is free for other networks.
 * - `max` is Make up to: workshops stop there (production reads it through Network).
 */
export interface StockLine {
  good: string;
  min: number;
  max: number;
  /**
   * How far trade houses import: nothing at all, up to `min` (keep), what the
   * network needs for itself, or up to `max` (make), to stock up for others (a hub).
   */
  importTo: ImportTo;
}

/** Provided by logistics, which owns the stock lines. */
export interface StockLineService {
  /** The stock lines the player set for a network (no default lines), in a fixed order. */
  lines(network: number): readonly StockLine[];
  /** A good's line in a network: the player's, or the default one. */
  line(network: number, good: string): StockLine;
}

/** Provided by logistics: depots that start a network of their own. */
export interface OutpostService {
  /** Would a depot of this type on a tile touch another depot's area, standing or being built? */
  connected(type: string, col: number, row: number): boolean;
  /**
   * Put up a finished depot with goods in store and stock lines set. Returns
   * its site and a doorstep of its own on the same tile for the trade house in
   * it, so neither takes the other's goods. Null if the ground doesn't take it.
   */
  found(order: {
    type: string;
    col: number;
    row: number;
    rotation?: number;
    goods: readonly { good: string; amount: number }[];
    lines: readonly { good: string; min: number; max: number }[];
  }): { site: number; doorstep: number } | null;
}

/** What a partner has for sale and is short of now. Never one good on both sides. */
export interface Market {
  /** `value`: what a piece is worth against the others. `amount`: units beyond their own needs. */
  sells: { good: string; value: number; amount: number }[];
  /** `amount`: units they are short of. `percent`: they take goods worth this much of what they give. */
  wants: { good: string; value: number; amount: number; percent: number }[];
}

/** Other people caravans can trade with. */
export interface TradePartner {
  id: string;
  /** The tile caravans come to, or null while there is nobody. */
  door(): { col: number; row: number } | null;
  market(): Market;
  /** They want nothing to do with the player for now: no trade, and caravans on their way there turn home at the door. */
  closed(): boolean;
  /**
   * A caravan is at the door with `give` of `pay` for `get` of `sell`. Returns
   * how much of `sell` they hand over, and keeps the same share of the payment,
   * rounded up. `promised`: by agreement, so they go short themselves to keep it.
   */
  trade(load: { sell: string; get: number; pay: string; give: number; promised: boolean }): number;
}

/** Provided by trade. */
export interface PartnerService {
  /** Called once per game, while the partner's module is set up. */
  add(partner: TradePartner): void;
}

/** Caravans walked these tiles (row * mapWidth + col) this tick; each step wears like `amount` footsteps. */
export interface TradeTraffic {
  tiles: number[];
  amount: number;
}

declare module '@game/sim' {
  interface Services {
    stockLines: StockLineService;
    outposts: OutpostService;
    partners: PartnerService;
  }
  interface SimEvents {
    /** Trade → logistics: caravan footsteps, so trade routes wear in like porter paths. */
    'trade/traffic': TradeTraffic;
    /** A founding party set up a trading post: the depot at `site` starts a network. */
    'trade/founded': { site: number; col: number; row: number };
    /** A caravan unloaded an order at the buyer's trade house (sites of both houses), or the
     * travelling merchant took or gave goods at `fromSite` or `toSite` (the other is -1), or a caravan
     * paid other people (`toSite` -1) or came home with their goods (`fromSite` -1). For statistics. */
    'trade/arrived': { fromSite: number; toSite: number; good: string; amount: number };
  }
}

export {};
