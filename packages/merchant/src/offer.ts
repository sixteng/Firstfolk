import { Rng } from '@game/sim';
import type { MerchantConfig, MerchantGood } from './config';

/** One way to trade on a visit: `give` pieces of `pay` for `get` pieces of `sell`, any number of times. */
export interface Deal {
  sell: string;
  pay: string;
  get: number;
  give: number;
}

/** What a visit is about. */
export interface Offer {
  sells: { good: string; most: number }[];
  wants: string[];
  /** Every good for sale against every good wanted, the goods for sale in order. */
  deals: Deal[];
}

function gcd(a: number, b: number): number {
  while (b > 0) [a, b] = [b, a % b];
  return a;
}

/** Up to `count` different goods, drawn by weight. */
function draw(
  rng: Rng,
  goods: readonly MerchantGood[],
  weight: 'sells' | 'wants',
  count: number,
): MerchantGood[] {
  const left = goods.filter((g) => g[weight] > 0);
  const out: MerchantGood[] = [];
  while (out.length < count && left.length > 0) {
    let roll = rng.nextInt(left.reduce((n, g) => n + g[weight], 0));
    const i = left.findIndex((g) => (roll -= g[weight]) < 0);
    out.push(...left.splice(i, 1));
  }
  return out;
}

/**
 * What the merchant brings and wants on a visit. Only the seed decides: it says nothing about the town or the year.
 */
export function offerOf(salt: number, visit: number, config: MerchantConfig): Offer {
  // A generator of its own for each visit, so nothing that happens before changes it.
  const rng = new Rng((salt + Math.imul(visit + 1, 0x9e3779b1)) | 0);
  const sells = draw(rng, config.goods, 'sells', config.offers);
  const wants = draw(
    rng,
    config.goods.filter((g) => !sells.includes(g)),
    'wants',
    config.wanted,
  );
  return {
    sells: sells.map(({ good, most }) => ({ good, most })),
    wants: wants.map((g) => g.good),
    deals: sells.flatMap((s) =>
      wants.map((w) => {
        const cost = s.value * config.pricePercent;
        const worth = w.value * 100;
        const by = gcd(cost, worth);
        return { sell: s.good, pay: w.good, get: worth / by, give: cost / by };
      }),
    ),
  };
}
