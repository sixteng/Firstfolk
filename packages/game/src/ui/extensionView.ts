/**
 * The Extensions part of a workshop's panel: the slots, what is built (with
 * Remove), what is being built (goods brought, Cancel), and what can be built
 * next with its cost, or why not yet. Extensions replace workshop upgrade
 * levels; houses and depots keep their upgrades (upgradeView.ts).
 */
import { el } from './dom';
import {
  materialsList,
  shortGoods,
  deliveredPercent,
  type Materials,
  type UpgradeHelpers,
} from './upgradeView';

/** One extension type, as the `extension-types` query gives it. */
export interface ExtensionTypeInfo {
  id: string;
  name: string;
  cost: { good: string; amount: number }[];
  workers: number;
  porters: number;
  inputSavePercent: number;
  doorstepBonus: number;
  bufferBonus: number;
  /** The milestone it waits for; "" = none. */
  milestone: string;
}

export interface ExtensionsInfo {
  /** Building id, for the console lines. */
  id: number;
  slots: number;
  /** Types this building can take, with its own name for each, in config order. */
  offered: { id: string; name: string }[];
  types: ExtensionTypeInfo[];
  /** Built, by type id. */
  built: string[];
  /** Type ids the player may build now (milestone reached). */
  open: string[];
  /** The one being built. */
  extending?: { extension: string; construction: number; builders: number; materials: Materials };
  /** Units of each good in the building's network; missing = unknown. */
  stock?: Record<string, number>;
  /** "Needs the Hamlet era", for a milestone. */
  waitText(milestone: string): string;
}

/** What an extension gives, in words: "+1 worker, 20% fewer inputs". */
export function givesText(t: ExtensionTypeInfo): string {
  const parts: string[] = [];
  if (t.workers > 0) parts.push(`+${t.workers} worker${t.workers > 1 ? 's' : ''}`);
  if (t.porters > 0)
    parts.push(`+${t.porters} porter${t.porters > 1 ? 's' : ''} carrying only for this building`);
  if (t.inputSavePercent > 0) parts.push(`${t.inputSavePercent}% fewer inputs`);
  if (t.doorstepBonus > 0) parts.push(`room for ${t.doorstepBonus} more on the doorstep`);
  if (t.bufferBonus > 0) parts.push('a bigger input store');
  return parts.join(', ') || 'nothing';
}

/**
 * "Needs the Hamlet era", "Needs the Town charter filled": what a milestone
 * means to the player. `era`: the era's own name, when the game knows it.
 */
export function milestoneText(era: string | undefined, milestone: string): string {
  const word = (id: string) => capitalFirst(id.replace(/-/g, ' '));
  if (milestone.startsWith('rank-')) return `Needs the ${era ?? word(milestone.slice(5))} era`;
  if (milestone.startsWith('charter-')) return `Needs the ${word(milestone.slice(8))} charter filled`;
  return `Needs ${milestone}`;
}

const capitalFirst = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** The rows of the Extensions section. Empty when the building takes none. */
export function extensionSection(x: ExtensionsInfo, h: UpgradeHelpers): Node[] {
  if (x.slots <= 0 || x.offered.length === 0) return [];
  const typeOf = (id: string) => x.types.find((t) => t.id === id);
  const nameOf = (id: string) => x.offered.find((o) => o.id === id)?.name ?? typeOf(id)?.name ?? id;
  const used = x.built.length + (x.extending ? 1 : 0);
  const rows: Node[] = [
    el(
      'div',
      { class: 'ext-head' },
      el('span', { class: 'ext-title' }, 'Extensions'),
      el('span', { class: 'dim' }, ` ${used} of ${x.slots} slot${x.slots > 1 ? 's' : ''} used`),
    ),
  ];

  for (const id of x.built) {
    const t = typeOf(id);
    const remove = h.button('Remove', `remove-extension ${x.id} ${id}`, 'Tear it down: nothing comes back');
    remove.classList.add('small');
    rows.push(
      el('div', { class: 'ext-row built' }, el('span', { class: 'ext-name' }, '✓ ', nameOf(id)), remove),
      el('div', { class: 'dim ext-gives' }, t ? capitalFirst(givesText(t)) : ''),
    );
  }

  if (x.extending) {
    const e = x.extending;
    const delivered = deliveredPercent(e.materials);
    const want = Object.fromEntries(
      Object.entries(e.materials).map(([g, m]) => [g, Math.max(0, m.need - m.have)]),
    );
    const short = shortGoods(want, x.stock);
    const cancel = h.button(
      'Cancel',
      `cancel-extension ${x.id}`,
      'Goods that have come go back out as a pile',
    );
    cancel.classList.add('small');
    rows.push(
      el(
        'div',
        { class: 'ext-row building' },
        el('span', { class: 'ext-name' }, nameOf(e.extension)),
        cancel,
      ),
      el(
        'div',
        { class: 'dim ext-gives' },
        delivered < 100
          ? 'Porters bring the goods, then a builder puts it up.'
          : e.builders > 0
            ? 'A builder is putting it up.'
            : 'Waiting for a builder: everyone is busy. A Builders’ hut keeps some ready.',
      ),
      h.row(
        'Building',
        el('progress', { max: 100, value: delivered < 100 ? 0 : e.construction }),
        ` ${delivered < 100 ? 0 : e.construction}%`,
      ),
      h.row('Goods brought', materialsList(e.materials, h, short)),
    );
    if (short.length > 0) {
      const list = short.map((g) => `${h.goodName(g).toLowerCase()} (${x.stock?.[g] ?? 0})`).join(', ');
      rows.push(el('div', { class: 'warn upgrade-note' }, `Not enough in stock: ${list}.`));
    }
  }

  const free = x.slots - used;
  const replaceable = x.slots === 1 && x.built.length === 1 && !x.extending ? x.built[0]! : null;
  for (const o of x.offered) {
    if (x.built.includes(o.id) || x.extending?.extension === o.id) continue;
    const t = typeOf(o.id);
    if (!t) continue;
    const want: Record<string, number> = {};
    for (const c of t.cost) want[c.good] = (want[c.good] ?? 0) + c.amount;
    const short = shortGoods(want, x.stock);
    const cost = el(
      'span',
      { class: 'goods ext-cost' },
      ...Object.entries(want).map(([good, n]) => {
        const item = h.goodAmount(good, n);
        if (short.includes(good)) item.classList.add('short');
        return item;
      }),
    );
    let why: string | null = null;
    if (!x.open.includes(o.id)) why = x.waitText(t.milestone);
    else if (x.extending) why = 'Another extension is being built';
    else if (free <= 0 && !replaceable) why = 'No free slot: remove one first';
    const label = free <= 0 && replaceable ? 'Replace' : 'Build';
    const line = label === 'Replace' ? `extend ${x.id} ${o.id} ${replaceable}` : `extend ${x.id} ${o.id}`;
    const title =
      why ??
      (label === 'Replace'
        ? `${nameOf(replaceable!)} goes at once (nothing comes back); porters bring the goods for this one`
        : 'Porters bring the goods, then a builder puts it up');
    const build = h.button(label, line, title);
    build.classList.add('small');
    if (why) build.disabled = true;
    rows.push(
      el(
        'div',
        { class: `ext-row ${why ? 'locked' : 'offer'}` },
        el('span', { class: 'ext-name' }, o.name),
        cost,
        build,
      ),
      el('div', { class: 'dim ext-gives' }, capitalFirst(givesText(t))),
      ...(why && !x.open.includes(o.id) ? [el('div', { class: 'warn ext-why' }, why)] : []),
    );
  }
  return rows;
}

export const EXTENSION_CSS = `
.ui-panel .ext-head { margin-top: 10px; padding-top: 6px; border-top: 1px solid var(--ff-parchment-shade); display: flex; align-items: baseline; gap: 4px; }
.ui-panel .ext-head .ext-title { font-weight: 700; }
.ui-panel .ext-row { display: grid; grid-template-columns: 1fr auto auto; align-items: center; gap: 6px; margin-top: 7px; }
.ui-panel .ext-row .ext-name { font-weight: 600; }
.ui-panel .ext-row .goods.ext-cost { padding-right: 0; flex-wrap: nowrap; gap: 4px; }
.ui-panel .ext-row.built .ext-name { color: var(--ff-grass-dark); }
.ui-panel .ext-row.locked .ext-name { color: var(--ff-ink-soft); }
.ui-panel .ext-gives, .ui-panel .ext-why { font-size: 12px; line-height: 1.25; }
.ui-panel .ext-row button.small { padding: 2px 8px 3px; font-size: 12px; }
.ui-panel .ext-row button:disabled { cursor: help; opacity: 0.55; }
`;
