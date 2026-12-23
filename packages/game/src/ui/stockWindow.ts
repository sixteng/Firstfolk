import type { DepotSnapshot, RuleName } from '@game/logistics';
import type { ConsoleResult } from '../console/format';
import type { Catalog } from '../catalog';
import { capital, el } from './dom';
import { icon } from './icons';
import { depotName } from './kinds';
import type { TradeWait } from '@game/trade';
import {
  createLineEditor,
  LINE_HELP,
  lineCommand,
  lineIn,
  type NetworkLines,
  type StockLine,
} from './lineEditor';
import { madeText, waitText } from './waitText';

/**
 * The depot panel's Storage tab: it takes the panel's place, wider. It lists every good
 * the depot holds in a two-column ledger, and an inspector for one good: the
 * depot's store rule for it (allow, deny, clear out), the network's stock line (Keep / Make up to),
 * and where in the network the good sits. Like the rest of the player UI it
 * only reads snapshots and queries and sends console commands.
 */
export interface StockWindowHost {
  send(line: string): Promise<ConsoleResult>;
  query<T>(line: string): Promise<T | null>;
  /** Show another depot (the panel and this window follow). */
  selectDepot(id: number): void;
  close(): void;
  /** The building panel's tab strip, Storage chosen. */
  tabs(): Node;
  /** What a network is called. */
  networkName(network: number): string;
  /** Days a good keeps in store before it goes bad, or undefined if it never does. */
  keeps(good: string): number | undefined;
  /** What went bad in a network over the last season, by good. */
  spoiled(network: number): Promise<Record<string, number>>;
  /** Days `spoiled` looks back. */
  spoiledDays(): number;
}

export interface StockWindow {
  readonly element: HTMLElement;
  /** Draw for a depot and its network's depots; null hides the window. */
  render(depot: DepotSnapshot | null, depots: DepotSnapshot[]): void;
  /** Ask the simulation for the network's stock lines. */
  poll(): Promise<void>;
}

const BADGE: Record<RuleName, { text: string; title: string }> = {
  allow: { text: '✓', title: 'Allowed: porters may store it here' },
  deny: { text: '✕', title: 'Denied: nothing new comes in; what is here stays until used' },
  clear: { text: '⇥', title: 'Clearing out: porters carry it to depots that allow it' },
};
const badge = (rule: RuleName) =>
  el('span', { class: `ff-rule ${rule}`, title: BADGE[rule].title }, BADGE[rule].text);

export function createStockWindow(
  host: StockWindowHost,
  goodsSeen: () => string[],
  catalog: Catalog,
): StockWindow {
  const goodName = catalog.goodName;
  const element = el('div', { id: 'ui-stock', class: 'ui-panel ff-panel', hidden: true });

  // Parts that live as long as the window, so typing in the search box keeps its focus.
  const titleBar = el('div', { class: 'ff-title' });
  const tabBar = el('div', { class: 'tab-slot' });
  const storeBar = el('progress', { max: 1, value: 0 });
  const storeText = el('span', { class: 'num' });
  const onlyStock = el('input', { type: 'checkbox' });
  const search = el('input', { type: 'search', placeholder: 'Find a good…', 'aria-label': 'Find a good' });
  const top = el(
    'div',
    { class: 'stock-top' },
    el('span', { class: 'store' }, el('b', {}, 'Storage'), storeBar, storeText),
    el('label', {}, onlyStock, 'Only in stock'),
    search,
  );
  const list = el('div', { class: 'stock-list' });
  const inspector = el('div', { class: 'stock-insp' });
  const cols = el('div', { class: 'stock-cols' }, list, inspector);
  element.append(titleBar, tabBar, top, cols);

  let depot: DepotSnapshot | null = null;
  let members: DepotSnapshot[] = [];
  let lines: NetworkLines | null = null;
  let waits: TradeWait[] = [];
  let spoiled: Record<string, number> = {};
  let chosen: string | null = null;
  let sort: 'name' | 'here' = 'name';
  let last = '';
  let editing = false;
  let pressing = false;
  // Don't redraw under a Keep or Make up to being typed.
  inspector.addEventListener('focusin', (e) => (editing = e.target instanceof HTMLInputElement));
  inspector.addEventListener('focusout', () => (editing = false));
  element.addEventListener('pointerdown', () => (pressing = true));
  window.addEventListener('pointerup', () => (pressing = false));

  const redraw = () => {
    last = '';
    draw();
  };
  // The game ignores Esc while a text box has focus: let it leave the box first.
  element.addEventListener('keydown', (e) => {
    if (
      e.key === 'Escape' &&
      (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)
    ) {
      e.target.blur();
      e.preventDefault();
    }
  });
  onlyStock.onchange = redraw;
  search.oninput = redraw;

  const ruleOf = (d: DepotSnapshot, good: string): RuleName => d.rules[good] ?? 'allow';
  const held = (d: DepotSnapshot, good: string) => (d.stock[good] ?? 0) + (d.incoming[good] ?? 0);
  const lineOf = (good: string): StockLine =>
    lines ? lineIn(lines, good) : { min: 0, max: 0, importTo: 'nothing' };
  const range = (l: StockLine) => `${l.min} / ${l.max}`;
  const send = (line: string) => void host.send(line).then(() => poll());

  async function poll(): Promise<void> {
    if (!depot) return;
    const n = depot.network;
    const [all, waiting, bad] = await Promise.all([
      host.query<NetworkLines[]>('networks'),
      host.query<TradeWait[]>(`trade-waits ${n}`),
      host.spoiled(n),
    ]);
    if (depot?.network !== n) return;
    lines = all?.find((x) => x.network === n) ?? null;
    waits = waiting ?? [];
    spoiled = bad;
    draw();
  }

  function render(d: DepotSnapshot | null, depots: DepotSnapshot[]): void {
    const changed = d?.id !== depot?.id || d?.network !== depot?.network;
    depot = d;
    // Stores only: a porter lodge holds nothing.
    members = d
      ? depots
          .filter((x) => x.network === d.network && (x.storage > 0 || x.id === d.id))
          .sort((a, b) => a.id - b.id)
      : [];
    if (changed) {
      lines = null;
      waits = [];
      spoiled = {};
      chosen = null;
      void poll();
    }
    draw();
  }

  function draw(): void {
    const d = depot;
    element.hidden = !d;
    if (!d) return;
    const query = search.value.trim().toLowerCase();
    const signature = JSON.stringify([
      members,
      lines,
      waits,
      spoiled,
      chosen,
      sort,
      onlyStock.checked,
      query,
    ]);
    if (signature === last || editing || pressing) return;
    last = signature;

    // Title: step through the network's depots.
    const at = members.findIndex((x) => x.id === d.id);
    const step = (by: number, label: string, title: string) => {
      const b = el('button', { class: 'small quiet', title, hidden: members.length < 2 }, label);
      b.onclick = () => host.selectDepot(members[(at + by + members.length) % members.length]!.id);
      return b;
    };
    const close = el('button', { class: 'close', title: 'Close (Esc)' }, '✕');
    close.onclick = () => host.close();
    titleBar.replaceChildren(
      el(
        'span',
        { class: 'nav' },
        step(-1, '◀', 'Previous depot in this network'),
        depotName(d),
        el('span', { class: 'sub' }, `${at + 1} of ${members.length} in ${host.networkName(d.network)}`),
        step(1, '▶', 'Next depot in this network'),
      ),
      close,
    );
    tabBar.replaceChildren(host.tabs());
    const used = Object.keys({ ...d.stock, ...d.incoming }).reduce((n, g) => n + held(d, g), 0);
    storeBar.max = Math.max(1, d.storage);
    storeBar.value = used;
    storeText.textContent = `${used} / ${d.storage}`;

    const lately = `in the last ${host.spoiledDays()} days`;

    // The ledger: every good, in two columns.
    const goods = [...new Set([...catalog.goods.map((g) => g.id), ...goodsSeen()])];
    const net = (good: string) => members.reduce((n, x) => n + held(x, good), 0);
    const rows = goods.filter(
      (g) =>
        (!onlyStock.checked || held(d, g) > 0) &&
        (!query || goodName(g).toLowerCase().includes(query) || g.includes(query)),
    );
    rows.sort((a, b) =>
      sort === 'here'
        ? held(d, b) - held(d, a) || goodName(a).localeCompare(goodName(b))
        : goodName(a).localeCompare(goodName(b)),
    );
    if (!chosen || !rows.includes(chosen))
      chosen = rows.find((g) => held(d, g) > 0) ?? rows[0] ?? chosen ?? goods[0] ?? null;
    // Short lists (a search) use one column.
    const half = rows.length > 8 ? Math.ceil(rows.length / 2) : rows.length;
    const head = () => {
      const byName = el(
        'th',
        { class: `l sortable${sort === 'name' ? ' sorted' : ''}`, colspan: 2, title: 'Sort by name' },
        'Good',
      );
      byName.onclick = () => ((sort = 'name'), redraw());
      const byHere = el(
        'th',
        { class: `sortable${sort === 'here' ? ' sorted' : ''}`, title: 'In this depot. Sort by amount' },
        'Here',
      );
      byHere.onclick = () => ((sort = 'here'), redraw());
      return el(
        'tr',
        {},
        byName,
        byHere,
        el('th', { title: 'In the whole network' }, 'Net'),
        el('th', { title: `${LINE_HELP.min}. ${LINE_HELP.max}` }, 'Keep / Make'),
        el('th', { class: 'r', title: 'Store rule here' }, ''),
      );
    };
    const parts = half < rows.length ? [rows.slice(0, half), rows.slice(half)] : [rows];
    list.classList.toggle('one', parts.length === 1);
    const tables = parts.map((part) => {
      const cols = el(
        'colgroup',
        {},
        ...[26, 0, 52, 34, 82, 28].map((w) => el('col', w ? { style: `width: ${w}px` } : {})),
      );
      const t = el('table', {}, cols, el('thead', {}, head()));
      const body = el('tbody');
      for (const g of part) {
        const here = d.stock[g] ?? 0;
        const coming = d.incoming[g] ?? 0;
        const own = lines !== null && g in lines.lines;
        const line = lineOf(g);
        const total = net(g);
        const tr = el(
          'tr',
          {
            class: [g === chosen ? 'sel' : '', here + coming === 0 ? 'zero' : ''].join(' ').trim(),
            'data-good': g,
          },
          el('td', { class: 'i' }, icon(g, goodName(g))),
          el(
            'td',
            { class: 'n' },
            goodName(g),
            (spoiled[g] ?? 0) > 0
              ? el(
                  'small',
                  { class: 'bad', title: `${spoiled[g]} went bad ${lately} in this network` },
                  ` −${spoiled[g]} bad`,
                )
              : '',
          ),
          el(
            'td',
            { class: 'num' },
            coming > 0 ? el('small', { class: 'good', title: `${coming} on the way in` }, `+${coming} `) : '',
            el('b', {}, String(here)),
          ),
          el('td', { class: `num${own && total < line.min ? ' warn' : ''}` }, String(total)),
          el(
            'td',
            { class: `num${own ? '' : ' dim keepdef'}`, title: own ? '' : 'Default line' },
            lines ? range(line) : '…',
            line.importTo === 'make'
              ? el('span', { class: 'avail', title: 'Trading posts import up to Make up to' }, '↑')
              : '',
          ),
          el('td', { class: 'r' }, badge(ruleOf(d, g))),
        );
        tr.onclick = () => {
          chosen = g;
          redraw();
          // Folded layout: the inspector is under the list.
          if (getComputedStyle(cols).flexDirection === 'column')
            inspector.scrollIntoView({ block: 'nearest' });
        };
        body.append(tr);
      }
      t.append(body);
      return t;
    });
    list.replaceChildren(
      ...(rows.length > 0 ? tables : [el('div', { class: 'dim empty' }, 'No goods match')]),
    );

    // The inspector for the chosen good.
    if (!chosen) {
      inspector.replaceChildren();
      return;
    }
    const g = chosen;
    const rule = ruleOf(d, g);
    const seg = el('span', { class: 'ff-seg', role: 'group', 'aria-label': 'Store rule' });
    for (const [r, label] of [
      ['allow', 'Allow'],
      ['deny', 'Deny'],
    ] as const) {
      const on = r === 'allow' ? rule === 'allow' : rule !== 'allow';
      const b = el(
        'button',
        { class: `${r}${on ? ' on' : ''}`, 'aria-pressed': on ? 'true' : 'false' },
        label,
      );
      // Sent even when it looks chosen: a quick Deny then Allow must not lose the Allow.
      b.onclick = () => send(`store ${d.id} ${g} ${r === 'deny' && rule === 'clear' ? 'clear' : r}`);
      seg.append(b);
    }
    // Always there (greyed out while allowed), so the panel doesn't change height.
    const what = el(
      'select',
      {
        title: 'When denied: what happens to what is here already',
        'aria-label': 'What happens to what is here already',
        disabled: rule === 'allow',
      },
      el('option', { value: 'deny' }, 'Keep it'),
      el('option', { value: 'clear' }, 'Clear it out'),
    );
    what.value = rule === 'clear' ? 'clear' : 'deny';
    what.onchange = () => send(`store ${d.id} ${g} ${what.value}`);
    const ctl: Node[] = [seg, what];
    const takers = members.filter((x) => x.id !== d.id && ruleOf(x, g) === 'allow').length;
    const everywhere = el(
      'button',
      { class: 'small quiet', title: 'Give every depot in this network the same rule for this good' },
      `${rule === 'allow' ? 'Allow' : rule === 'deny' ? 'Deny' : 'Clear out'} at all depots in network`,
    );
    everywhere.onclick = () => send(`store ${d.id} ${g} ${rule} network`);

    const keeps = host.keeps(g);
    const lost = spoiled[g] ?? 0;
    const own = lines !== null && g in lines.lines;
    const line = lineOf(g);
    const made = lines ? madeText(line.max, net(g)) : null;
    const stops = [
      ...(made ? [`Workshops stopped: ${made}`] : []),
      ...waits.filter((w) => w.good === g).map((w) => waitText(w, host.networkName)),
    ];
    const edit = createLineEditor({
      line,
      label: `${goodName(g)}, ${host.networkName(d.network)}`,
      longChoices: true,
      onSet: (next) => send(lineCommand(g, d.network, next)),
    });

    const where = members.map((x) => {
      const name = el(
        'button',
        { class: 'link', title: 'Show this depot' },
        `${x.id === d.id ? '▸ ' : ''}${depotName(x)}`,
      );
      name.onclick = () => host.selectDepot(x.id);
      return el(
        'div',
        { class: `dep${x.id === d.id ? ' me' : ''}` },
        name,
        el(
          'span',
          { class: 'num' },
          (x.incoming[g] ?? 0) > 0
            ? el('small', { class: 'good', title: 'On the way in' }, `+${x.incoming[g]} `)
            : '',
          String(x.stock[g] ?? 0),
        ),
        badge(ruleOf(x, g)),
      );
    });
    inspector.replaceChildren(
      el(
        'div',
        { class: 'head' },
        icon(g, goodName(g), 'ff-insp-pic'),
        el(
          'div',
          {},
          el('h2', {}, goodName(g)),
          el('small', {}, `${capital(catalog.goodGroup(g))} · ${d.stock[g] ?? 0} here`),
        ),
      ),
      ...(keeps !== undefined || lost > 0
        ? [
            el(
              'div',
              { class: 'note' },
              keeps !== undefined ? `Goes bad after ${keeps} days in store. ` : '',
              lost > 0
                ? el('span', { class: 'warn' }, `${lost} went bad ${lately} in this network.`)
                : `None went bad ${lately}.`,
            ),
          ]
        : []),
      el('h3', {}, 'This depot'),
      el('div', { class: 'ctl' }, ...ctl),
      el(
        'div',
        { class: 'note' },
        rule === 'allow'
          ? 'Porters may bring it here to store.'
          : rule === 'deny'
            ? 'Nothing new is stored here; what is here stays until used.'
            : 'Porters carry what is here to depots that allow it.',
        rule !== 'allow' && takers === 0
          ? el('span', { class: 'warn' }, ' No other depot in the network takes it.')
          : '',
      ),
      el('div', { class: 'ctl' }, everywhere),
      el('h3', {}, `${host.networkName(d.network)} stock line`),
      el('div', { class: 'ctl' }, el('span', {}, 'Keep'), edit.min, el('span', {}, 'Make up to'), edit.max),
      el('div', { class: 'ctl' }, edit.to),
      el('div', { class: 'note' }, own ? '' : 'Default line. ', 'Shared by every depot in the network.'),
      ...stops.map((text) => el('div', { class: 'note warn' }, text)),
      el('h3', {}, `Where it is · ${net(g)} in network`),
      ...where,
    );
  }

  return { element, render, poll };
}

/** How the stock window sits and looks; added to the player UI's styles. */
export const STOCK_CSS = `
#ui-stock {
  right: 10px; top: max(60px, var(--ui-top-space, 60px)); width: min(1120px, calc(100vw - 20px)); padding-bottom: 12px;
}
/* the building panel's tabs, under its title beam */
.ui-panel .panel-tabs {
  margin: -12px -16px 12px; padding: 6px 12px 0; gap: 4px;
  border-bottom: 3px solid var(--ff-timber); background: rgb(90 59 36 / .12);
}
.ui-panel .panel-tabs > button { font-size: 13px; padding: 6px 14px; margin-bottom: 0; }
.ui-panel .panel-tabs > button[aria-selected='true'] { margin-bottom: -3px; padding-bottom: 9px; }
#ui-stock .ff-title .nav { display: flex; align-items: center; gap: 8px; }
#ui-stock .ff-title .nav button { padding: 3px 8px 4px; }
#ui-stock .ff-title .sub { opacity: .7; font-size: 13px; }
#ui-stock .stock-top { display: flex; gap: 12px; align-items: center; margin-bottom: 10px; }
#ui-stock .stock-top .store { flex: 1; display: flex; align-items: center; gap: 10px; }
#ui-stock .stock-top progress { flex: 1; }
#ui-stock .stock-top progress::-moz-progress-bar { background: linear-gradient(var(--ff-gold), var(--ff-thatch)); }
#ui-stock .stock-top progress::-webkit-progress-value { background: linear-gradient(var(--ff-gold), var(--ff-thatch)); }
#ui-stock .stock-top label { font-size: 13px; white-space: nowrap; }
#ui-stock .stock-top input[type=search] { width: 150px; padding: 6px 10px; }
#ui-stock .num { font-variant-numeric: tabular-nums; text-align: right; }
#ui-stock .stock-cols { display: flex; gap: 12px; align-items: stretch; }
#ui-stock .stock-list {
  flex: 1; display: flex; min-width: 0; border: 2px solid var(--ff-plank-dark); border-radius: 8px;
  background: rgb(255 250 235 / .55); overflow: hidden;
}
#ui-stock .stock-list .empty { padding: 12px; }
#ui-stock .stock-list.one table { width: 100%; }
#ui-stock td .avail { margin-left: 2px; color: var(--ff-grass-dark); font-weight: 800; font-style: normal; }
#ui-stock table { width: 50%; table-layout: fixed; border-collapse: collapse; font-size: 13px; align-self: flex-start; }
#ui-stock table + table { border-left: 2px solid var(--ff-plank-dark); }
#ui-stock th {
  background: linear-gradient(#e6d6b2, #d9c9a6); font: 800 10.5px/1 var(--ff-font); text-transform: uppercase;
  letter-spacing: .05em; color: var(--ff-ink-soft); padding: 7px 4px; text-align: right;
  border-bottom: 2px solid var(--ff-plank-dark); white-space: nowrap;
}
#ui-stock th.l { text-align: left; }
#ui-stock th.sortable { cursor: pointer; } #ui-stock th.sorted { color: var(--ff-timber); }
#ui-stock th.sorted::after { content: ' ▲'; font-size: 9px; }
#ui-stock th:nth-child(2).sorted::after { content: ' ▼'; }
#ui-stock td { padding: 1px 4px; height: 28px; border-bottom: 1px dashed rgb(148 104 61 / .25); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#ui-stock td.i { width: 24px; padding-right: 0; }
#ui-stock td.n { font-weight: 700; }
#ui-stock td.r { text-align: center; }
#ui-stock td small { font-size: 11px; }
#ui-stock td small.bad { color: var(--ff-tile-dark); }
#ui-stock td.keepdef { font-style: italic; }
#ui-stock tbody tr { cursor: pointer; }
#ui-stock tbody tr:hover td { background: rgb(227 195 90 / .14); }
#ui-stock tr.sel td { background: rgb(227 195 90 / .35); box-shadow: inset 0 1px 0 var(--ff-thatch), inset 0 -1px 0 var(--ff-thatch); }
#ui-stock tr.zero td { color: rgb(122 95 68 / .7); }
#ui-stock tr.zero td.i img { opacity: .55; }
.ff .ff-rule {
  display: inline-grid; place-items: center; width: 20px; height: 20px; border-radius: 5px; box-sizing: border-box;
  font: 900 12px/1 var(--ff-font); border: 2px solid var(--ff-timber); color: #fff;
}
.ff .ff-rule.allow { background: linear-gradient(var(--ff-grass), var(--ff-grass-dark)); }
.ff .ff-rule.deny { background: linear-gradient(var(--ff-tile), var(--ff-tile-dark)); }
.ff .ff-rule.clear { background: linear-gradient(var(--ff-gold), var(--ff-thatch)); color: var(--ff-ink); }
#ui-stock .stock-insp {
  width: 262px; flex: none; box-sizing: border-box; border: 2px solid var(--ff-plank-dark); border-radius: 8px;
  background: rgb(255 250 235 / .7); padding: 10px 12px;
}
#ui-stock .stock-insp .head { display: flex; gap: 10px; align-items: center; }
#ui-stock .stock-insp .ff-insp-pic { width: 52px; height: 52px; object-fit: contain; }
#ui-stock .stock-insp h2 { margin: 0; font: 700 20px/1 var(--ff-font-title); }
#ui-stock .stock-insp .head small { color: var(--ff-ink-soft); font-weight: 700; }
#ui-stock .stock-insp h3 { margin: 10px 0 4px; }
#ui-stock .stock-insp .ctl { display: flex; gap: 6px; align-items: center; margin: 5px 0; }
#ui-stock .stock-insp .ctl select { min-width: 0; flex: 1; }
#ui-stock .stock-insp select { padding: 5px 28px 5px 8px; font-size: 13px; }
#ui-stock .stock-insp .line-amount { width: 54px; padding: 5px 6px; }
#ui-stock .stock-insp .ctl > span { white-space: nowrap; }
#ui-stock .stock-insp .line-to { max-width: none; }
#ui-stock .stock-insp .note { font-size: 12px; color: var(--ff-ink-soft); line-height: 1.35; margin-top: 4px; }
#ui-stock .stock-insp .dep {
  display: grid; grid-template-columns: 1fr 56px 22px; gap: 6px; align-items: center; padding: 2px 0;
  font-size: 13px; border-bottom: 1px dashed rgb(148 104 61 / .3);
}
#ui-stock .stock-insp .dep.me { font-weight: 800; }
#ui-stock button.link {
  all: unset; cursor: pointer; color: var(--ff-ink); font: inherit;
}
#ui-stock button.link:hover { text-decoration: underline; }
.ff .ff-seg { display: inline-flex; border: 2px solid var(--ff-timber); border-radius: 7px; overflow: hidden; box-shadow: 0 2px 0 var(--ff-timber-dark); }
.ff .ff-seg > button {
  border: 0; border-radius: 0; box-shadow: none; padding: 6px 12px 7px; font-size: 12px;
  color: var(--ff-ink-soft); text-shadow: none; background: linear-gradient(#fbf3df, var(--ff-parchment-shade));
}
.ff .ff-seg > button + button { border-left: 1px solid var(--ff-plank-dark); }
.ff .ff-seg > button.on.allow { background: linear-gradient(var(--ff-grass), var(--ff-grass-dark)); color: var(--ff-cream); }
.ff .ff-seg > button.on.deny { background: linear-gradient(var(--ff-tile), var(--ff-tile-dark)); color: var(--ff-cream); }
/* narrower screens: the inspector folds under the list, then the columns stack */
@media (max-width: 900px) {
  #ui-stock { max-height: calc(100% - var(--ui-top-space, 60px) - 90px); }
  #ui-stock .stock-cols { flex-direction: column; align-items: stretch; }
  #ui-stock .stock-insp { width: auto; min-height: 0; }
}
@media (max-width: 680px) {
  #ui-stock .stock-list { flex-direction: column; }
  #ui-stock table { width: 100%; }
  #ui-stock table + table { border-left: 0; }
}
`;
