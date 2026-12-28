/**
 * The Charter's building panel: the tier being filled with each good's
 * progress, where each good comes from, how much of it the player lets go,
 * why it doesn't move, the priority, and what the tier opens. Pure: the player UI passes its row, good and button makers.
 */
import type { CharterGoodSnapshot, CharterSnapshot } from '@game/charter';
import { capital, el } from './dom';

export const CHARTER_CSS = `
.charter-total { display: flex; align-items: center; gap: 6px; margin: 2px 0 6px; }
.charter-total progress { flex: 1; height: 9px; }
.charter-goods { display: grid; gap: 6px; margin: 4px 0; }
.charter-good { display: grid; gap: 1px; font-size: 13px; }
.charter-good .line { display: flex; justify-content: space-between; align-items: center; gap: 6px; }
.charter-good progress { width: 100%; height: 6px; }
.charter-good .src { font-size: 12px; opacity: .8; }
.charter-good .hint { font-size: 12px; }
.charter-good .approve { display: flex; align-items: center; gap: 6px; font-size: 12px; margin: 2px 0; }
.charter-good .approve { white-space: nowrap; }
.charter-good .approve button { padding: 3px 9px 4px; font-size: 12px; }
.charter-good.done .line, .charter-good.done progress { opacity: .6; }
.charter-rewards { margin: 2px 0 4px 16px; padding: 0; font-size: 13px; }
`;

export interface CharterHelpers {
  row(label: string, ...value: (Node | string)[]): HTMLElement;
  /** A good's amount, picture and name: "3/40 [planks] Planks". */
  goodNamed(good: string, amount: number | string): HTMLElement;
  goodName(good: string): string;
  /** A button that sends a console line. */
  button(label: string, line: string, title?: string): HTMLButtonElement;
  /** Sends a console line (the priority select, an approved amount). */
  send(line: string): void;
  /** Where a good comes from in the Charter's network, in words ("Sawmill ×2, trade house"); "" if nowhere. */
  sources(good: string): string;
}

const PRIORITY_HELP: Record<string, string> = {
  low: 'Low: only what is left after workshops, construction, trade and the next day’s meals',
  normal: 'Normal: shares the stock with what others ask for',
  high: 'High: before homes and workshops, down to the last one',
};

/** What an approved delivery leaves in the network. */
const staysText = (c: CharterSnapshot): string =>
  c.priority === 'high'
    ? 'at high priority none has to stay'
    : `at least ${c.floor} of each good stay in the network`;

/** Why a good of the tier doesn't come, or null while it does or is all here. */
export function charterWait(c: CharterSnapshot, g: CharterGoodSnapshot): string | null {
  if (g.have >= g.need || g.coming > g.waiting) return null;
  if (g.approved === 0) return 'Not approved: none of it leaves the network';
  if (g.have >= g.approved) return `The approved ${g.approved} are here`;
  if (c.priority === 'high') return g.stock > 0 ? null : 'None in stock';
  if (g.coming > 0) return null;
  const above = g.stock - c.floor;
  if (above <= 0) return `Blocked: at least ${c.floor} stay, stock ${g.stock}`;
  const first = c.priority === 'low' ? g.others : Math.floor(g.others / 2);
  if (first >= above) return `Blocked: others ask for ${g.others} first, stock ${g.stock}`;
  return null;
}

function goodRow(c: CharterSnapshot, g: CharterGoodSnapshot, h: CharterHelpers): HTMLElement {
  const done = g.have >= g.need;
  const line = el(
    'div',
    { class: 'line' },
    h.goodNamed(g.good, `${g.have}/${g.need}`),
    el('span', { class: 'dim' }, g.coming > g.waiting ? `${g.coming - g.waiting} coming` : ''),
  );
  const parts: Node[] = [line, el('progress', { max: g.need, value: Math.min(g.have, g.need) })];
  if (!done && c.network >= 0) {
    const from = h.sources(g.good);
    parts.push(
      el(
        'div',
        { class: 'src' },
        `In stock ${g.stock} · `,
        from ? `from ${from}` : 'nobody makes it here yet',
      ),
    );
    const name = h.goodName(g.good);
    const box = el('input', {
      type: 'number',
      min: 0,
      max: g.need,
      value: g.approved,
      class: 'line-amount',
      title: `How many ${name.toLowerCase()} may go to this charter in all, those here included. They may take the network below its Keep; ${staysText(c)}`,
      'aria-label': `Approved ${name}`,
    });
    box.onchange = () => {
      const n = box.value.trim() === '' ? NaN : Math.floor(Number(box.value));
      const next = Number.isFinite(n) ? Math.min(g.need, Math.max(0, n)) : g.approved;
      box.value = String(next);
      if (next !== g.approved) h.send(`charter-approve ${g.good} ${next}`);
    };
    parts.push(
      el(
        'div',
        { class: 'approve' },
        'Approved ',
        box,
        ` of ${g.need} `,
        ...(g.approved < g.need
          ? [h.button('All', `charter-approve ${g.good} all`, `Approve all ${g.need}`)]
          : []),
      ),
    );
    const wait = c.feeding ? charterWait(c, g) : null;
    if (wait) parts.push(el('div', { class: `hint ${wait.startsWith('Blocked') ? 'warn' : 'dim'}` }, wait));
  }
  // A good that is all here can be taken back too, until the whole charter is filled.
  if (g.have > 0 && c.network >= 0)
    parts.push(
      el(
        'div',
        { class: 'approve' },
        h.button(
          `Take back ${g.back}, lose ${g.have - g.back}`,
          `charter-give-back ${g.good} all`,
          `Of the ${g.have} here, ${g.back} go back to the network and ${g.have - g.back} are lost. None stay approved`,
        ),
      ),
    );
  return el('div', { class: `charter-good${done ? ' done' : ''}` }, ...parts);
}

/** What removing the Charter costs, for its Remove button. */
export function charterRemoveText(c: CharterSnapshot): string {
  const have = c.goods.reduce((n, g) => n + g.have, 0);
  const back = c.goods.reduce((n, g) => n + g.back, 0);
  return have === 0
    ? 'Filled charters stay filled'
    : `Of the ${have} goods in the unfinished charter, ${back} come back and ${have - back} are lost. Filled ones stay filled`;
}

/** The panel body under its title. */
export function charterBody(c: CharterSnapshot, h: CharterHelpers): Node[] {
  const body: Node[] = [];
  const tier = c.tiers[c.tier];
  if (c.built && !c.feeding)
    body.push(el('div', { class: 'warn' }, "Outside the HQ's network: it orders nothing."));

  if (!tier) {
    body.push(el('div', {}, `Every charter is filled (${c.tiers.length} of ${c.tiers.length}).`));
  } else {
    const need = c.goods.reduce((a, g) => a + g.need, 0);
    const have = c.goods.reduce((a, g) => a + Math.min(g.have, g.need), 0);
    body.push(
      h.row('Filling', `${tier.name}`, el('span', { class: 'dim' }, ` (${c.tier + 1} of ${c.tiers.length})`)),
      el(
        'div',
        { class: 'charter-total' },
        el('progress', { max: Math.max(1, need), value: have }),
        el('b', {}, `${need > 0 ? Math.floor((have * 100) / need) : 0}%`),
      ),
    );
    if (tier.rewards.length > 0)
      body.push(
        el('div', { class: 'dim' }, 'Filling it opens:'),
        el('ul', { class: 'charter-rewards' }, ...tier.rewards.map((r) => el('li', {}, r))),
      );
    body.push(el('div', { class: 'charter-goods' }, ...c.goods.map((g) => goodRow(c, g, h))));
  }

  const select = el('select', { title: PRIORITY_HELP[c.priority] ?? '' });
  for (const p of ['low', 'normal', 'high'])
    select.append(el('option', { value: p, title: PRIORITY_HELP[p] ?? '' }, capital(p)));
  select.value = c.priority;
  select.onchange = () => h.send(`charter-priority ${select.value}`);
  body.push(h.row('Priority', select));

  body.push(
    el(
      'div',
      { class: 'dim' },
      `Only what you approve comes here, even below Keep; ${staysText(c)}. Goods here no longer count as stock.`,
    ),
  );
  if (c.released > 0) body.push(h.row('Taken back', String(c.released)));
  const finished = c.finished.map((f) => c.tiers[f.tier]?.name).filter((n): n is string => !!n);
  if (finished.length > 0) body.push(h.row('Filled', finished.join(', ')));
  return body;
}
