/**
 * The Charter's building panel: the tier being filled with each good's
 * progress, where each good comes from, a one-click "raise Max" where the
 * network keeps nothing above Min for it, the priority, and what the tier
 * opens. Pure: the player UI passes its row, good and button makers.
 */
import type { CharterGoodSnapshot, CharterSnapshot } from '@game/charter';
import { capital, el } from './dom';
import { createLineEditor, lineCommand } from './lineEditor';

export const CHARTER_CSS = `
.charter-total { display: flex; align-items: center; gap: 6px; margin: 2px 0 6px; }
.charter-total progress { flex: 1; height: 9px; }
.charter-goods { display: grid; gap: 6px; margin: 4px 0; }
.charter-good { display: grid; gap: 1px; font-size: 13px; }
.charter-good .line { display: flex; justify-content: space-between; align-items: center; gap: 6px; }
.charter-good progress { width: 100%; height: 6px; }
.charter-good .src { font-size: 12px; opacity: .8; }
.charter-good .hint { font-size: 12px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.charter-good .stock-line { display: flex; align-items: center; gap: 6px; font-size: 12px; margin: 2px 0; }
.charter-good.done { opacity: .6; }
.charter-rewards { margin: 2px 0 4px 16px; padding: 0; font-size: 13px; }
`;

export interface CharterHelpers {
  row(label: string, ...value: (Node | string)[]): HTMLElement;
  /** A good's amount, picture and name: "3/40 [planks] Planks". */
  goodNamed(good: string, amount: number | string): HTMLElement;
  goodName(good: string): string;
  /** A button that sends a console line. */
  button(label: string, line: string, title?: string): HTMLButtonElement;
  /** Sends a console line (the priority select, a stock line). */
  send(line: string): void;
  /** Where a good comes from in the Charter's network, in words ("Sawmill ×2, trade house"); "" if nowhere. */
  sources(good: string): string;
  /** Building names that make a good anywhere, for "build a … first". */
  makers(good: string): string[];
}

const PRIORITY_HELP: Record<string, string> = {
  low: 'Low: only what is left above Min after workshops, construction and trade have asked',
  normal: 'Normal: shares stock above Min with what others ask for',
  high: 'High: any stock above Min, before others',
};

/** Whether the network keeps nothing above Min for a good, so the Charter can't take any. */
const starved = (g: CharterGoodSnapshot) => g.have < g.need && g.stock - g.min <= 0;

function goodRow(c: CharterSnapshot, g: CharterGoodSnapshot, h: CharterHelpers): HTMLElement {
  const done = g.have >= g.need;
  const line = el(
    'div',
    { class: 'line' },
    h.goodNamed(g.good, `${g.have}/${g.need}`),
    el('span', { class: 'dim' }, g.coming > 0 ? `${g.coming} coming` : ''),
  );
  const parts: Node[] = [line, el('progress', { max: g.need, value: Math.min(g.have, g.need) })];
  if (!done && c.network >= 0) {
    const from = h.sources(g.good);
    const makers = h.makers(g.good);
    parts.push(
      el(
        'div',
        { class: 'src' },
        `In stock ${g.stock} · `,
        from
          ? `from ${from}`
          : makers.length > 0
            ? `nobody makes it here yet: build a ${makers.join(' or a ')}`
            : 'nobody makes it here yet',
      ),
    );
    // The network's line for the good, editable here as in the network panel.
    const edit = createLineEditor({
      line: { min: g.min, max: g.max },
      label: h.goodName(g.good),
      onSet: (line) => h.send(lineCommand(g.good, c.network, line)),
    });
    parts.push(el('div', { class: 'stock-line' }, 'Min ', edit.min, ' Max ', edit.max));
    // Workshops stop at Max, and only stock above Min comes here: with Max at
    // Min there is never any to spare. One click opens a band above Min.
    const raised = g.min + c.raiseMaxBy;
    if (starved(g) && g.max < raised) {
      parts.push(
        el(
          'div',
          { class: 'hint warn' },
          g.max <= g.min ? 'Max is at Min: nothing is made to spare.' : 'Nothing above Min to spare.',
          h.button(
            `Raise Max to ${raised}`,
            lineCommand(g.good, c.network, { min: g.min, max: raised }),
            `Workshops keep making ${h.goodName(g.good).toLowerCase()} up to Max; the Charter takes what is above Min`,
          ),
        ),
      );
    } else if (starved(g)) {
      parts.push(el('div', { class: 'hint dim' }, 'Nothing above Min to spare yet.'));
    }
  }
  return el('div', { class: `charter-good${done ? ' done' : ''}` }, ...parts);
}

/** The panel body under its title. */
export function charterBody(c: CharterSnapshot, h: CharterHelpers): Node[] {
  const body: Node[] = [];
  const tier = c.tiers[c.tier];
  if (c.built && !c.feeding)
    body.push(
      el('div', { class: 'warn' }, "Outside the HQ's network: it orders nothing until a depot links it."),
    );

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
      'Takes only stock above Min. Goods here no longer count as stock; if the network falls below Min, the unfinished charter gives them back.',
    ),
  );
  if (c.released > 0) body.push(h.row('Given back', `${c.released} in shortages`));
  const finished = c.finished.map((f) => c.tiers[f.tier]?.name).filter((n): n is string => !!n);
  if (finished.length > 0) body.push(h.row('Filled', finished.join(', ')));
  return body;
}
