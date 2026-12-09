/**
 * The upgrade part of a building panel, shared by workshops, houses and
 * depots: the level, what the next level gives and costs (or why it can't
 * start), and, while porters bring the goods, how far they got with a way to
 * cancel. Construction sites show their goods with the same list.
 */
import { el } from './dom';

/** Goods a site or an upgrade waits for: delivered and needed, per good. */
export type Materials = Record<string, { have: number; need: number }>;

export interface UpgradeInfo {
  /** The current level, from 0. */
  level: number;
  /** How many levels there are in all (level 0 included). */
  levels: number;
  /** What reaching the next level costs; empty = free. */
  cost: { good: string; amount: number }[];
  /** What the next level gives, in words: "Workers 2 → 3". */
  gives: string;
  /** Why the upgrade can't start now ("Needs the Hamlet era"); missing = it can. */
  waits?: string;
  /** Set while the upgrade waits for its goods. */
  progress?: Materials;
  /** Units of each good in the building's network (stored and on the way); missing = unknown. */
  stock?: Record<string, number>;
  /** Console lines for the buttons. */
  upgrade: string;
  cancel: string;
}

export interface UpgradeHelpers {
  row(label: string, ...value: (Node | string)[]): HTMLElement;
  /** A good's picture with an amount. */
  goodAmount(good: string, amount: number | string): HTMLElement;
  /** A good's amount, picture and name: "3 [planks] Planks". */
  goodNamed(good: string, amount: number | string): HTMLElement;
  goodName(good: string): string;
  /** A button that sends a console line. */
  button(label: string, line: string, title?: string): HTMLButtonElement;
}

/** Goods with have/need counts, as icons; a good that has all it needs is marked done. */
export function materialsList(
  materials: Materials | undefined,
  h: Pick<UpgradeHelpers, 'goodAmount'> & Partial<Pick<UpgradeHelpers, 'goodNamed'>>,
  short: readonly string[] = [],
): Node {
  const list = Object.entries(materials ?? {});
  if (list.length === 0) return document.createTextNode('none needed');
  const show = h.goodNamed ?? h.goodAmount;
  return el(
    'span',
    { class: 'goods' },
    ...list.map(([good, m]) => {
      const item = show(good, `${m.have}/${m.need}`);
      if (m.have >= m.need) item.classList.add('done');
      else if (short.includes(good)) item.classList.add('short');
      return item;
    }),
  );
}

/**
 * Goods the network can't supply now: of `want` (units still to come, per
 * good), those with less in stock. Empty when the stock is unknown.
 */
export function shortGoods(
  want: Record<string, number>,
  stock: Record<string, number> | undefined,
): string[] {
  if (!stock) return [];
  return Object.entries(want)
    .filter(([good, n]) => n > 0 && (stock[good] ?? 0) < n)
    .map(([good]) => good);
}

/** "Not enough bricks in stock (0 of 3)…" for goods the network lacks. */
function shortNote(
  short: string[],
  want: Record<string, number>,
  stock: Record<string, number>,
  h: Pick<UpgradeHelpers, 'goodName'>,
): HTMLElement {
  const list = short.map((g) => `${h.goodName(g).toLowerCase()} (${stock[g] ?? 0} of ${want[g]})`).join(', ');
  return el(
    'div',
    { class: 'warn upgrade-note' },
    `Not enough in stock: ${list}. The upgrade waits until they are made or traded in.`,
  );
}

/** The share of the goods delivered, 0-100. */
export function deliveredPercent(materials: Materials | undefined): number {
  const list = Object.values(materials ?? {});
  const need = list.reduce((a, m) => a + m.need, 0);
  const have = list.reduce((a, m) => a + Math.min(m.have, m.need), 0);
  return need === 0 ? 100 : Math.floor((100 * have) / need);
}

/** "Level 2 of 3", for the top of a panel. */
export function levelRow(level: number, levels: number, h: Pick<UpgradeHelpers, 'row'>): HTMLElement {
  if (levels <= 1) return h.row('Level', '1', el('span', { class: 'dim' }, ' (no upgrades)'));
  const top = level + 1 >= levels;
  return h.row(
    'Level',
    `${level + 1} of ${levels}`,
    ...(top ? [el('span', { class: 'dim' }, ' (highest)')] : []),
  );
}

/**
 * The rows above a panel's buttons: what the next level gives and costs, or
 * how far the goods for it got; and the Upgrade or Cancel upgrade button.
 * Nothing at the highest level.
 */
export function upgradeSection(u: UpgradeInfo, h: UpgradeHelpers): { rows: Node[]; actions: Node[] } {
  const top = u.level + 1 >= u.levels;
  const rows: Node[] = [];
  const next = `Level ${u.level + 2}: ${u.gives}.`;
  if (u.progress) {
    const percent = deliveredPercent(u.progress);
    const want = Object.fromEntries(
      Object.entries(u.progress).map(([g, m]) => [g, Math.max(0, m.need - m.have)]),
    );
    const short = shortGoods(want, u.stock);
    rows.push(
      h.row('Upgrading', el('progress', { max: 100, value: percent }), ` ${percent}%`),
      h.row('Goods brought', materialsList(u.progress, h, short)),
      el('div', { class: 'dim upgrade-note' }, `${next} Porters bring the goods, then it upgrades.`),
    );
    if (short.length > 0) rows.push(shortNote(short, want, u.stock!, h));
    const cancel = h.button('Cancel upgrade', u.cancel, 'Goods that have come go back out as a pile');
    return { rows, actions: [cancel] };
  }
  if (top) return { rows, actions: [] };
  const want: Record<string, number> = {};
  for (const c of u.cost) want[c.good] = (want[c.good] ?? 0) + c.amount;
  const short = shortGoods(want, u.stock);
  const cost =
    u.cost.length > 0
      ? el(
          'span',
          { class: 'goods' },
          ...Object.entries(want).map(([good, n]) => {
            const item = h.goodNamed(good, n);
            if (short.includes(good)) item.classList.add('short');
            return item;
          }),
        )
      : 'free';
  rows.push(h.row('Upgrade cost', cost), el('div', { class: 'dim upgrade-note' }, next));
  if (short.length > 0 && !u.waits) rows.push(shortNote(short, want, u.stock!, h));
  if (u.waits) rows.push(el('div', { class: 'warn upgrade-note' }, u.waits));
  const words = u.cost.length > 0 ? 'Porters bring the goods first' : 'Upgrades at once';
  const upgrade = h.button('Upgrade', u.upgrade, u.waits ?? `${next} ${words}`);
  if (u.waits) upgrade.disabled = true;
  return { rows, actions: [upgrade] };
}
