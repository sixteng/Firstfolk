import type { AbroadNews, LoadWait, PartnerSnapshot } from '@game/trade';
import type { AlertItem } from './alertList';
import { el } from './dom';

/**
 * Trade with the neighbours: the panel, and what to say of caravans and
 * agreements. It shows what they sell, what they want and the price, and
 * nothing about their stores, their plans or whether a deal is a good one.
 */
export const NEIGHBOURS_NAME = 'The neighbours';

export const NEIGHBOURS_CSS = `
.barter-goods { display: flex; flex-wrap: wrap; gap: 4px; margin: 4px 0 8px; }
.barter-goods button, .barter-wants button { padding: 2px 8px 3px; font-size: 13px; }
.barter-goods button[aria-pressed="true"], .barter-wants button[aria-pressed="true"] { outline: 2px solid currentColor; }
.barter-wants { display: grid; gap: 3px; margin: 4px 0 8px; }
.barter-wants button { display: flex; justify-content: space-between; align-items: center; gap: 8px; width: 100%; }
.barter-wants .have { font-size: 12px; opacity: 0.85; text-align: right; }
.barter-wants button > :first-child { flex: none; white-space: nowrap; }
.barter-order { display: flex; justify-content: space-between; align-items: center; gap: 6px; font-size: 13px; margin: 3px 0; }
.barter-order .set { display: flex; align-items: center; gap: 4px; white-space: nowrap; }
`;

/** What the player picked in the panel. */
export interface BarterPick {
  house: number;
  sell: string;
  pay: string;
  /** Loads a season for a new agreement. */
  loads: number;
}

type Price = { get: number; give: number };

/** The pick as far as it still stands, else the first of each. -1 / '' = there is none. */
export function pickFrom(p: PartnerSnapshot, houses: readonly number[], old: BarterPick): BarterPick {
  const keep = <T>(list: readonly T[], x: T, none: T) => (list.includes(x) ? x : (list[0] ?? none));
  const sell = keep(p.sells, old.sell, '');
  const pays = p.rates.filter((r) => r.sell === sell).map((r) => r.pay);
  const pay = keep(pays, old.pay, '');
  const most = p.terms.find((t) => t.sell === sell && t.pay === pay)?.most ?? 1;
  return {
    house: keep(houses, old.house, -1),
    sell,
    pay,
    loads: Math.max(1, Math.min(most, old.loads)),
  };
}

/** The console line that sets how many loads to order, without the number. */
export const barterLine = (d: { house: number; sell: string; pay: string }): string =>
  `barter ${d.house} ${d.sell} ${d.pay}`;

export const loadsText = (n: number): string => (n < 0 ? 'until stopped' : n === 1 ? '1 load' : `${n} loads`);

/** What the next load waits for. That there is a shortage, not how to end it. */
export function loadWaitText(w: LoadWait, pay: string): string {
  switch (w.why) {
    case 'keep':
      return `Waiting for ${w.short} ${pay} above Keep`;
    case 'carrier':
      return 'Waiting for a porter or caravan';
    case 'unwanted':
      return 'They don’t want this now';
    case 'unsold':
      return 'They don’t sell this now';
  }
}

export interface NeighboursHelpers {
  row(label: string, ...value: (Node | string)[]): HTMLElement;
  goodAmount(good: string, amount: number | string): HTMLElement;
  goodLabel(good: string): HTMLElement;
  goodName(good: string): string;
  /** The player's trading posts, and what to call them. */
  houses: readonly { id: number; name: string }[];
  /** What the picked trading post's network has of a good. */
  stock(good: string): number;
  pick: BarterPick;
  repick(change: Partial<BarterPick>): void;
  /** − and + around a number set by a console line. */
  stepper(line: string, now: number, min: number, max: number): HTMLElement;
  /** The number the player last set with a line, else the game's. */
  wished(line: string, now: number): number;
  order(line: string, loads: number): void;
  send(line: string): void;
  /** What they ask for and wait for an answer to: the words, the days left and the answers. */
  demand?: { text: string; daysLeft: number; buttons: NonNullable<AlertItem['buttons']> };
}

/** The panel's body under its title. */
export function neighboursBody(p: PartnerSnapshot, h: NeighboursHelpers): Node[] {
  const { pick } = h;
  const price = (sell: string, pay: string, { get, give }: Price) =>
    el('span', {}, h.goodAmount(pay, give), ' for ', h.goodAmount(sell, get));
  const small = (label: string, title: string, act: () => void) => {
    const b = el('button', { class: 'small', title }, label);
    b.onclick = act;
    return b;
  };
  const from = (house: number) =>
    h.houses.length > 1 ? `, from ${h.houses.find((x) => x.id === house)?.name ?? 'a trading post'}` : '';
  const state = (d: { onTheWay: number; noWay: boolean }): Node[] => [
    ...(d.onTheWay > 0 ? [el('span', { class: 'dim' }, `${d.onTheWay} on the way`)] : []),
    ...(d.noWay ? [el('span', { class: 'warn' }, 'No way there')] : []),
  ];
  const waits = (d: { pay: string; wait?: LoadWait }): Node[] =>
    d.wait ? [el('div', { class: 'dim' }, loadWaitText(d.wait, h.goodName(d.pay)))] : [];

  const out: Node[] = [];
  if (h.demand) {
    const { text, daysLeft, buttons } = h.demand;
    out.push(
      el('h3', {}, 'Their messenger waits'),
      el('div', {}, text),
      h.row('Days left', `${daysLeft}`),
      el(
        'div',
        { class: 'actions' },
        ...buttons.map(({ label, title, off, act }) => {
          const b = el('button', { title, ...(off ? { disabled: true } : {}) }, label);
          b.onclick = act;
          return b;
        }),
      ),
    );
  }
  /** Every order until the player stops it, while they don't trade too. */
  const orders = (): Node[] => {
    const shown = p.orders.filter((o) => h.wished(barterLine(o), o.left) !== 0);
    return [
      ...(shown.length > 0 ? [el('h3', {}, 'Your orders')] : []),
      ...shown.map((o) => {
        const line = barterLine(o);
        return el(
          'div',
          { class: 'barter-order' },
          el(
            'span',
            {},
            `${h.goodName(o.sell)} for ${h.goodName(o.pay)}: ${loadsText(h.wished(line, o.left))}${from(o.house)}`,
            ...waits(o),
          ),
          el(
            'span',
            { class: 'set' },
            ...state(o),
            small('Stop', 'No more loads', () => h.order(line, 0)),
          ),
        );
      }),
    ];
  };
  if (p.closed) return [...out, el('div', { class: 'dim' }, 'They don’t trade with you.'), ...orders()];
  out.push(el('h3', {}, 'They sell'));
  const nothing = () => el('div', { class: 'dim' }, 'Nothing now');
  if (p.sells.length === 0 || p.wants.length === 0)
    out.push(
      ...(p.sells.length === 0 ? [nothing()] : p.sells.map(h.goodLabel)),
      el('h3', {}, 'They want'),
      ...(p.wants.length === 0 ? [nothing()] : p.wants.map(h.goodLabel)),
    );
  else
    out.push(
      el(
        'div',
        { class: 'barter-goods' },
        ...p.sells.map((good) => {
          const b = el(
            'button',
            { 'aria-pressed': good === pick.sell ? 'true' : 'false', 'data-sell': good },
            h.goodLabel(good),
          );
          b.onclick = () => h.repick({ sell: good });
          return b;
        }),
      ),
      el('h3', {}, 'They want, for a load'),
      el(
        'div',
        { class: 'barter-wants' },
        ...p.rates
          .filter((r) => r.sell === pick.sell)
          .map((r) => {
            const b = el(
              'button',
              { 'aria-pressed': r.pay === pick.pay ? 'true' : 'false', 'data-pay': r.pay },
              price(r.sell, r.pay, r),
              el('span', { class: 'have' }, `${h.goodName(r.pay)}, ${h.stock(r.pay)} in stock`),
            );
            b.onclick = () => h.repick({ pay: r.pay });
            return b;
          }),
      ),
    );

  if (pick.house < 0) out.push(el('div', { class: 'dim' }, 'You have no trading post.'));
  else if (pick.pay !== '') {
    if (h.houses.length > 1) {
      const select = el(
        'select',
        { 'aria-label': 'Trading post' },
        ...h.houses.map((x) =>
          el('option', { value: x.id, ...(x.id === pick.house ? { selected: true } : {}) }, x.name),
        ),
      );
      select.onchange = () => h.repick({ house: Number(select.value) });
      out.push(h.row('Caravans from', select));
    }
    const line = barterLine(pick);
    const had = p.orders.find((o) => barterLine(o) === line)?.left ?? 0;
    const wished = h.wished(line, had);
    out.push(
      el(
        'div',
        { class: 'barter-order' },
        'Loads',
        el(
          'span',
          { class: 'set' },
          wished < 0 ? el('b', {}, loadsText(-1)) : h.stepper(line, had, 0, p.mostLoads),
          ' ',
          wished < 0
            ? small('Stop', 'No more loads', () => h.order(line, 0))
            : small('Until stopped', 'Load after load, while they sell and want it', () => h.order(line, -1)),
        ),
      ),
    );
    const terms = p.terms.find((t) => t.sell === pick.sell && t.pay === pick.pay);
    if (terms) {
      const count = (label: string, by: number) => {
        const to = pick.loads + by;
        const b = el('button', to < 1 || to > terms.most ? { disabled: true } : {}, label);
        b.onclick = () => h.repick({ loads: to });
        return b;
      };
      const n = pick.loads;
      out.push(
        el('h3', {}, 'Agreement'),
        el(
          'div',
          { class: 'barter-order' },
          el(
            'span',
            {},
            price(pick.sell, pick.pay, { get: terms.get * n, give: terms.give * n }),
            ' each season',
          ),
          el(
            'span',
            { class: 'set' },
            el('span', { class: 'stepper' }, count('−', -1), el('b', {}, loadsText(n)), count('+', 1)),
            small('Agree', 'You promise to bring this every season', () =>
              h.send(`agree ${pick.house} ${pick.sell} ${pick.pay} ${n}`),
            ),
          ),
        ),
      );
    }
  }
  if (p.sour) out.push(el('div', { class: 'dim' }, 'They make no new agreements with you for now.'));

  out.push(...orders());
  if (p.agreements.length > 0) out.push(el('h3', {}, 'Agreements'));
  for (const a of p.agreements)
    out.push(
      el(
        'div',
        { class: 'barter-order' },
        el(
          'span',
          {},
          price(a.sell, a.pay, { get: a.get * a.loads, give: a.give * a.loads }),
          ` each season: ${a.done} of ${loadsText(a.loads)} brought${from(a.house)}`,
          ...(a.missed > 0
            ? [el('span', { class: 'warn' }, ` ${a.missed} ${a.missed === 1 ? 'season' : 'seasons'} missed`)]
            : []),
          ...waits(a),
        ),
        el(
          'span',
          { class: 'set' },
          ...state(a),
          small('Break', 'You go back on your word', () => h.send(`break-agreement ${a.id}`)),
        ),
      ),
    );
  return out;
}

const ENDED = {
  broken: 'You did not keep it.',
  lacked: 'They could not keep it.',
  gone: 'They are gone.',
  closed: 'They no longer trade with you.',
} as const;

/** What to say of a caravan's return or an agreement. `quiet`: only in the messages. */
export function abroadNewsText(
  n: AbroadNews,
  goodName: (good: string) => string,
): { text: string; detail: string; quiet: boolean } {
  const what = `${goodName(n.sell)} for ${goodName(n.pay)}.`;
  if (n.kind === 'ended')
    return {
      text: 'An agreement with the neighbours has ended',
      detail: `${what}${n.why ? ` ${ENDED[n.why]}` : ''}`,
      quiet: false,
    };
  if (n.kind === 'missed') return { text: 'You missed a season of an agreement', detail: what, quiet: false };
  if (n.got === 0)
    return {
      text: 'A caravan came back with its load',
      detail: `The neighbours gave no ${goodName(n.sell)} for the ${goodName(n.pay)}.`,
      quiet: false,
    };
  return {
    text: 'A caravan is back from the neighbours',
    detail: `${n.got} ${goodName(n.sell)} for ${n.gave} ${goodName(n.pay)}.`,
    quiet: true,
  };
}
