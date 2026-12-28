import type { MerchantNews, VisitSnapshot } from '@game/merchant';
import { el } from './dom';
import { daysText } from './foundingPanel';

/**
 * The travelling merchant: the panel to trade with them, and what to say when
 * they come and go. It shows what they offer, what they want and the price,
 * and says nothing about whether a deal is a good one.
 */
export const MERCHANT_NAME = 'Travelling merchant';

export const MERCHANT_CSS = `
.merchant-sale { display: grid; gap: 3px; margin: 6px 0 8px; }
.merchant-sale .head, .merchant-deal { display: flex; justify-content: space-between; align-items: center; gap: 6px; }
.merchant-sale .head { font-weight: 700; }
.merchant-deal { font-size: 13px; white-space: nowrap; }
.merchant-deal .times { display: flex; align-items: center; gap: 4px; }
.merchant-deal .times input { width: 44px; }
.merchant-deal .times button { padding: 2px 8px 3px; font-size: 13px; }
.merchant-wants { display: grid; gap: 2px; font-size: 13px; margin: 2px 0 6px; }
.merchant-wants > div { display: flex; justify-content: space-between; align-items: center; gap: 6px; }
.merchant-wants .dim { text-align: right; }
`;

type Trade = NonNullable<VisitSnapshot['trade']>;
type Deal = Trade['deals'][number];
type Goods = readonly { good: string; amount: number }[];

/** The most often the player can have a deal, next to the others for the same good. */
export function mostTimes(trade: Trade, deal: Deal): number {
  const most = trade.sells.find((s) => s.good === deal.sell)?.most ?? 0;
  const beside = trade.deals.reduce(
    (n, d) => (d.sell === deal.sell && d.pay !== deal.pay ? n + d.want * d.get : n),
    0,
  );
  return Math.max(deal.done, Math.floor((most - beside) / deal.get));
}

/** The console line that sets how often to do a deal, without the number. */
export const dealLine = (d: Pick<Deal, 'sell' | 'pay'>): string => `merchant-trade ${d.sell} ${d.pay}`;

/** Pieces of a good the player has asked for, of all the merchant brought. */
export const askedFor = (trade: Trade, good: string): number =>
  trade.deals.reduce((n, d) => (d.sell === good ? n + d.want * d.get : n), 0);

export interface MerchantHelpers {
  row(label: string, ...value: (Node | string)[]): HTMLElement;
  goodAmount(good: string, amount: number | string): HTMLElement;
  goodNamed(good: string, amount: number | string): HTMLElement;
  goodLabel(good: string): HTMLElement;
  goodName(good: string): string;
  /** The player wants a deal this often, in all. */
  ask(deal: Deal, times: number): void;
  ticksPerDay: number;
  /** What the headquarters' network has of a good. */
  stock(good: string): number;
}

function dealRow(trade: Trade, d: Deal, h: MerchantHelpers): HTMLElement {
  const most = mostTimes(trade, d);
  const what = `${d.give} ${h.goodName(d.pay)} for ${d.get} ${h.goodName(d.sell)}`;
  const ask = (n: number) => {
    const times = Math.max(d.done, Math.min(most, n));
    if (times !== d.want) h.ask(d, times);
    return times;
  };
  const step = (label: string, by: number, title: string) => {
    const off = by < 0 ? d.want <= d.done : d.want >= most;
    const b = el(
      'button',
      { title, 'aria-label': `${title}: ${what}`, ...(off ? { disabled: true } : {}) },
      label,
    );
    b.onclick = () => void ask(d.want + by);
    return b;
  };
  const box = el('input', {
    type: 'number',
    min: d.done,
    max: most,
    value: d.want,
    class: 'line-amount',
    title: `How many times: ${what}`,
    'aria-label': `How many times: ${what}`,
  });
  box.onchange = () => {
    const n = box.value.trim() === '' ? NaN : Math.floor(Number(box.value));
    box.value = String(ask(Number.isFinite(n) ? n : d.want));
  };
  return el(
    'div',
    { class: 'merchant-deal', 'data-deal': `${d.sell}:${d.pay}` },
    el('span', {}, h.goodAmount(d.pay, d.give), ' for ', h.goodAmount(d.sell, d.get)),
    el(
      'span',
      { class: 'times' },
      ...(d.done > 0 ? [el('span', { class: 'dim' }, `${d.done} done`)] : []),
      step('−', -1, 'Once less'),
      box,
      step('+', 1, 'Once more'),
    ),
  );
}

/** The panel's body under its title. */
export function merchantBody(trade: Trade, h: MerchantHelpers): Node[] {
  return [
    h.row('Leaves in', daysText(trade.ticksLeft, h.ticksPerDay)),
    el('h3', {}, 'For sale'),
    ...trade.sells.map((s) =>
      el(
        'div',
        { class: 'merchant-sale' },
        el(
          'div',
          { class: 'head' },
          h.goodLabel(s.good),
          el('span', { class: 'dim' }, `${askedFor(trade, s.good)} of ${s.most}`),
        ),
        ...trade.deals.filter((d) => d.sell === s.good).map((d) => dealRow(trade, d, h)),
      ),
    ),
    el('h3', {}, 'Wanted'),
    el(
      'div',
      { class: 'merchant-wants' },
      ...trade.wants.map((w) =>
        el(
          'div',
          {},
          h.goodLabel(w.good),
          el(
            'span',
            { class: 'dim' },
            [
              `in stock ${h.stock(w.good)}`,
              ...(w.coming > 0 ? [`${w.coming} to bring`] : []),
              ...(w.here > 0 ? [`${w.here} brought`] : []),
            ].join(' · '),
          ),
        ),
      ),
    ),
    el(
      'div',
      { class: 'dim' },
      'Porters bring what you pay and fetch what you buy. What isn’t here when the merchant leaves isn’t traded.',
    ),
  ];
}

const list = (goods: Goods, name: (good: string) => string) =>
  goods.map((g) => `${g.amount} ${name(g.good)}`).join(', ');

/** What to say as the merchant comes or goes. */
export function merchantNewsText(
  news: MerchantNews,
  goodName: (good: string) => string,
): { text: string; detail?: string } {
  if (news.kind === 'arrived') return { text: 'A travelling merchant has arrived' };
  return {
    text: 'The travelling merchant has left',
    ...(news.got?.length
      ? { detail: `You got ${list(news.got, goodName)} for ${list(news.gave ?? [], goodName)}.` }
      : {}),
  };
}
