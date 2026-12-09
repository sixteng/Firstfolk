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
}

export const TRADE_DEFAULTS: TradeConfig = {
  caravan: { profile: 'porter', speed: 10, capacity: 6, wearSteps: 3 },
  caravansPerHouse: 2,
  maxCaravans: 6,
  planEvery: 50,
  constructHouses: false,
};

export function checkConfig(c: TradeConfig): void {
  const posInt = (v: number) => Number.isInteger(v) && v >= 1;
  const natural = (v: number) => Number.isInteger(v) && v >= 0;
  if (!posInt(c.caravan.speed) || !posInt(c.caravan.capacity) || !natural(c.caravan.wearSteps)) {
    throw new Error('trade: caravan speed and capacity must be positive integers, wearSteps non-negative');
  }
  if (!natural(c.caravansPerHouse) || !natural(c.maxCaravans) || c.caravansPerHouse > c.maxCaravans) {
    throw new Error('trade: caravansPerHouse must be a non-negative integer, at most maxCaravans');
  }
  if (!posInt(c.planEvery)) throw new Error('trade: planEvery must be a positive integer');
}
