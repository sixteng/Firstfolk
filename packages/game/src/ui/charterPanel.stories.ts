/** The Charter's building panel with made-up progress, for the UI gallery. */
import type { CharterGoodSnapshot, CharterSnapshot } from '@game/charter';
import { stories, type Story } from '../uidebug/stories';
import { gameCatalog } from '../catalog';
import { CHARTER_CSS, charterBody } from './charterPanel';
import { el, UI_CSS } from './dom';
import { icon } from './icons';
import { LINE_CSS } from './lineEditor';

const TIERS = [
  {
    id: 'founding',
    name: 'Founding charter',
    rewards: ['Depots can grow to level 2 (a bigger area)', 'Counts toward the Hamlet era'],
  },
  {
    id: 'market',
    name: 'Market charter',
    rewards: ['Depots can grow to level 3', 'Counts toward the Village era'],
  },
  { id: 'town', name: 'Town charter', rewards: ["Counts toward the Village era's end goal"] },
];

const good = (good: string, need: number, have: number, coming: number, stock: number, min = 20, max = 20) =>
  ({ good, need, have, coming, stock, min, max }) satisfies CharterGoodSnapshot;

const base: CharterSnapshot = {
  placed: true,
  built: true,
  col: 40,
  row: 40,
  network: 0,
  feeding: true,
  priority: 'low',
  tiers: TIERS,
  tier: 0,
  goods: [],
  finished: [],
  released: 0,
  raiseMaxBy: 40,
};

function panel(name: string, notes: string, snap: CharterSnapshot): Story {
  return {
    name,
    notes,
    width: 340,
    height: 620,
    render({ root, action }) {
      const catalog = gameCatalog();
      const goodName = catalog.goodName;
      const row = (label: string, ...value: (Node | string)[]) =>
        el('div', { class: 'row' }, el('span', { class: 'label' }, label), el('span', {}, ...value));
      const button = (label: string, line: string, title = '') => {
        const b = el('button', { title }, label);
        b.onclick = () => action(line);
        return b;
      };
      const body = charterBody(snap, {
        row,
        goodName,
        button,
        goodNamed: (g, amount) =>
          el('span', { class: 'ff-good named amount' }, String(amount), icon(g, goodName(g)), goodName(g)),
        send: action,
        sources: (g) => ({ planks: 'Sawmill ×2', stone: 'Quarry', bread: 'Bakery, trade houses' })[g] ?? '',
        makers: (g) =>
          catalog.buildings.filter((b) => catalog.makes(b.id).includes(g)).map((b) => b.name.toLowerCase()),
      });
      root.append(
        el('style', {}, UI_CSS + LINE_CSS + CHARTER_CSS),
        el(
          'div',
          { class: 'ff' },
          el(
            'div',
            { id: 'ui-info', class: 'ff-panel' },
            el('div', { class: 'ff-title' }, 'Charter'),
            ...body,
            el('div', { class: 'actions' }, el('button', { class: 'danger' }, 'Remove')),
          ),
        ),
      );
    },
  };
}

export default stories(
  'Building panel · Charter',
  ['ui/charterPanel.ts'],
  [
    panel(
      'Founding charter, under way',
      'Planks flow (a band above Min); stone and firewood have Max at Min: the red hint offers one click to raise Max. Bread has no bakery yet.',
      {
        ...base,
        goods: [
          good('planks', 40, 22, 4, 31, 20, 60),
          good('stone', 30, 0, 0, 12),
          good('firewood', 30, 0, 0, 20),
          good('bread', 15, 3, 0, 9, 8, 30),
        ],
      },
    ),
    panel(
      'Market charter, priority high, goods given back',
      'One tier filled; a shortage took 6 units back (the row "Given back"). Done goods are dimmed.',
      {
        ...base,
        priority: 'high',
        tier: 1,
        finished: [{ seq: 1, tick: 30000, tier: 0 }],
        released: 6,
        goods: [
          good('planks', 120, 120, 0, 40),
          good('stone', 90, 61, 4, 52, 20, 80),
          good('bread', 50, 12, 0, 18),
          good('fish', 40, 40, 0, 25),
          good('cloth', 20, 4, 0, 4, 4, 12),
          good('tools', 10, 0, 0, 14),
        ],
      },
    ),
    panel(
      'Outside the HQ network',
      'A depot that linked it was torn down: it orders nothing until the HQ network reaches it again.',
      {
        ...base,
        feeding: false,
        network: 2,
        goods: [good('planks', 40, 10, 0, 0), good('stone', 30, 0, 0, 0)],
      },
    ),
    panel('Every charter filled', 'Nothing left to fill for now.', {
      ...base,
      tier: 3,
      finished: [
        { seq: 1, tick: 30000, tier: 0 },
        { seq: 2, tick: 90000, tier: 1 },
        { seq: 3, tick: 200000, tier: 2 },
      ],
    }),
  ],
);
