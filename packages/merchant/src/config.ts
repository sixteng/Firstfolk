/** A good the merchant may deal in. */
export interface MerchantGood {
  good: string;
  /** What one piece is worth, against the others. */
  value: number;
  /** Most pieces for sale on one visit. */
  most: number;
  /** Weights for being offered and being wanted on a visit, against the other goods. 0 = never. */
  sells: number;
  wants: number;
}

export interface MerchantConfig {
  /** The first year (1 = the game's first) the merchant comes. 0 = never. */
  firstYear: number;
  /** The day of each season (0 = its first) at whose dawn they set out for the headquarters. */
  day: number;
  /** Days they stay. */
  stayDays: number;
  /** How far away, in tiles, they come into view and leave it again. */
  distance: number;
  /** The merchant takes goods worth this many percent of what they give. */
  pricePercent: number;
  /** Goods for sale and goods wanted on each visit. */
  offers: number;
  wanted: number;
  /** A list, so mods replace it whole. */
  goods: MerchantGood[];
  /** Travel profile (see the pathfinding config) and walking progress per tick, as for porters. */
  profile: string;
  speed: number;
}

export const MERCHANT_DEFAULTS: MerchantConfig = {
  firstYear: 0,
  day: 1,
  stayDays: 2,
  distance: 40,
  pricePercent: 200,
  offers: 2,
  wanted: 2,
  goods: [],
  profile: 'porter',
  speed: 10,
};

export function checkConfig(c: MerchantConfig): void {
  const whole = (v: number, least: number) => Number.isInteger(v) && v >= least;
  for (const key of ['firstYear', 'day'] as const)
    if (!whole(c[key], 0)) throw new Error(`merchant.${key} must be a whole number of at least 0`);
  for (const key of ['stayDays', 'distance', 'pricePercent', 'offers', 'wanted', 'speed'] as const)
    if (!whole(c[key], 1)) throw new Error(`merchant.${key} must be a whole number of at least 1`);
  const seen = new Set<string>();
  for (const g of c.goods) {
    if (g.good === '' || seen.has(g.good)) throw new Error(`merchant.goods: "${g.good}" is empty or twice`);
    seen.add(g.good);
    if (!whole(g.value, 1) || !whole(g.most, 1) || !whole(g.sells, 0) || !whole(g.wants, 0))
      throw new Error(
        `merchant.goods: ${g.good} needs a whole value and most of at least 1, and whole weights of at least 0`,
      );
  }
}
