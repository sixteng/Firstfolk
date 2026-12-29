/**
 * How a caravan travels. This is the transport type data: boats and ox carts
 * become more entries like this one (with a travel profile that allows water,
 * or needs paved road) once they exist.
 */
export interface CaravanConfig {
  /** Travel profile caravans walk with (see the pathfinding config). */
  profile: string;
  /** Walking progress per tick; a step costs the tile's move cost, as for porters. */
  speed: number;
  /** Units of one good a caravan carries. */
  capacity: number;
  /** Each caravan step wears the tile like this many porter footsteps. */
  wearSteps: number;
  /**
   * An order grows up to a caravan's load while it waits. It leaves once full,
   * or this many ticks after its first unit lay ready, with what is there.
   */
  waitTicks: number;
}

/**
 * A founding party: what a trade house gathers and sends off to start a
 * trading post, with a network of its own, far from every other.
 */
export interface FoundingConfig {
  /** The depot type it builds (logistics' depotTypes, with `founds`). "" = no parties are sent. */
  type: string;
  /** What the building costs. */
  cost: { good: string; amount: number }[];
  /** What the party puts into the new store. */
  supplies: { good: string; amount: number }[];
  /** Settlers who go and stay. */
  settlers: number;
  /** Homes in the post itself. */
  beds: number;
  /** Building time once they are there, in ticks. */
  buildTicks: number;
  /** Caravans the new trade house asks for. */
  caravans: number;
  /** Stock lines the new network starts with, so trade brings what it lives on. */
  lines: { good: string; min: number; max: number }[];
}

/** Trade with other people (see abroad.ts). */
export interface AbroadConfig {
  /** Most loads one order can ask for, and most a season in one agreement. */
  mostLoads: number;
  /** Percent points an agreement takes off the price, though never under what the goods are worth. */
  betterBy: number;
  /** Seasons an agreement may fall short before it ends. */
  misses: number;
}

export interface TradeConfig {
  caravan: CaravanConfig;
  /** Caravans a new trade house asks for. Each needs a driver from the workforce. */
  caravansPerHouse: number;
  /** Most caravans one trade house can run. */
  maxCaravans: number;
  /** Importers look for suppliers every this many ticks. */
  planEvery: number;
  /**
   * A placed trade house is a construction site first ('construction/start',
   * kind "trade-house"): no caravans or links until it is finished.
   */
  constructHouses: boolean;
  founding: FoundingConfig;
  abroad: AbroadConfig;
}

export const TRADE_DEFAULTS: TradeConfig = {
  caravan: { profile: 'porter', speed: 10, capacity: 6, wearSteps: 3, waitTicks: 600 },
  caravansPerHouse: 2,
  maxCaravans: 6,
  planEvery: 50,
  constructHouses: false,
  founding: {
    type: '',
    cost: [],
    supplies: [],
    settlers: 8,
    beds: 8,
    buildTicks: 600,
    caravans: 1,
    lines: [],
  },
  abroad: { mostLoads: 20, betterBy: 25, misses: 2 },
};

export function checkConfig(c: TradeConfig): void {
  const posInt = (v: number) => Number.isInteger(v) && v >= 1;
  const natural = (v: number) => Number.isInteger(v) && v >= 0;
  if (!posInt(c.caravan.speed) || !posInt(c.caravan.capacity) || !natural(c.caravan.wearSteps)) {
    throw new Error('trade: caravan speed and capacity must be positive integers, wearSteps non-negative');
  }
  if (!natural(c.caravan.waitTicks)) {
    throw new Error('trade: caravan waitTicks must be a non-negative integer');
  }
  if (!natural(c.caravansPerHouse) || !natural(c.maxCaravans) || c.caravansPerHouse > c.maxCaravans) {
    throw new Error('trade: caravansPerHouse must be a non-negative integer, at most maxCaravans');
  }
  const f = c.founding;
  if (![f.settlers, f.beds, f.buildTicks].every(posInt) || !natural(f.caravans))
    throw new Error(
      'trade: founding needs whole settlers, beds and buildTicks of 1 or more, and caravans of 0 or more',
    );
  if (![...f.cost, ...f.supplies].every((g) => g.good !== '' && posInt(g.amount)))
    throw new Error('trade: founding cost and supplies need a good and a whole amount of 1 or more');
  if (!f.lines.every((l) => l.good !== '' && natural(l.min) && natural(l.max)))
    throw new Error('trade: founding lines need a good, and min and max as whole numbers from 0');
  if (!posInt(c.abroad.mostLoads) || !natural(c.abroad.betterBy) || !posInt(c.abroad.misses))
    throw new Error('trade: abroad needs whole mostLoads and misses of 1 or more, and betterBy of 0 or more');
  if (!posInt(c.planEvery)) throw new Error('trade: planEvery must be a positive integer');
}
