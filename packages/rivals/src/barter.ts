import type { Market } from '@game/trade';
import { add, held, spare, stock, targetOf, wantOf, type Ctx, type Rules, type Town } from './town';

/** What they sell and what they are short of, at what price. */
export function marketOf(r: Rules, t: Town): Market {
  const { price, fairPrice, wares } = r.config;
  const market: Market = { sells: [], wants: [] };
  for (const { good, value, sells, buys } of wares) {
    const amount = sells ? spare(r, t, good) : 0;
    if (amount > 0) market.sells.push({ good, value, amount });
    if (!buys || wantOf(r, t, good) === 0) continue;
    const goal = r.goalOf.get(good)!;
    const target = targetOf(r, t, goal);
    const short = target - held(r, t, goal);
    // The more of it is missing, the better they pay.
    const percent = price - Math.floor(((price - fairPrice) * short) / target);
    market.wants.push({ good, value, amount: short, percent });
  }
  return market;
}

/**
 * A caravan at their door: they give what they can do without (for a promise,
 * down to half of what they want in store themselves) and take that share of
 * the payment. Returns what they gave.
 */
export function trade(
  r: Rules,
  t: Town,
  ctx: Ctx,
  load: { sell: string; get: number; pay: string; give: number; promised: boolean },
): number {
  const goal = r.goalOf.get(load.sell);
  if (!goal || !r.index.has(load.pay)) return 0;
  const free = load.promised
    ? Math.min(stock(r, t, load.sell), held(r, t, goal) - Math.floor(targetOf(r, t, goal) / 2))
    : spare(r, t, load.sell);
  const gave = Math.max(0, Math.min(load.get, free));
  if (gave === 0) return 0;
  const got = Math.ceil((load.give * gave) / load.get);
  add(r, t, load.sell, -gave);
  add(r, t, load.pay, got);
  note(t, ctx, load.sell, 0, gave);
  note(t, ctx, load.pay, got, 0);
  return gave;
}

/** They remember what came and went. */
function note(t: Town, ctx: Ctx, good: string, got: number, gave: number): void {
  const { year, season } = ctx.service('time').date();
  const list = (t.traded ??= []);
  let row = list.findLast((x) => x.year === year && x.season === season && x.good === good);
  if (!row) list.push((row = { year, season, good, got: 0, gave: 0, last: 0 }));
  row.got += got;
  row.gave += gave;
  row.last = Math.floor(ctx.tick / ctx.service('time').ticksPerDay);
}
