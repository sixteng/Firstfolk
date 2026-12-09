/** The "village workshop" style's parts (ui/theme.css), each in its states, for the UI gallery. */
import baseProduction from '@game/mod-base/production.json';
import { stories, type Story } from '../uidebug/stories';
import { el, UI_CSS } from './dom';
import { icon } from './icons';

/** A sheet of labelled examples on a plain backdrop. */
const sheet = (name: string, sections: [string, () => Node[]][], notes?: string): Story => ({
  name,
  ...(notes ? { notes } : {}),
  render({ root }) {
    root.append(
      // The player UI's own rules (icon sizes, rows, warn and good text) sit beside the theme.
      el('style', {}, UI_CSS),
      el(
        'style',
        {},
        `
.sheet { position: absolute; inset: 0; overflow: auto; padding: 18px 22px; display: flex; flex-direction: column; gap: 16px; }
.sheet section { display: flex; flex-direction: column; gap: 6px; }
.sheet .label { color: #fff6e0; font: 600 12px system-ui; text-shadow: 0 1px 2px #000; }
.sheet .line { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.sheet .ff-tip, .sheet .ff-toast { position: static; }
.sheet .ff-panel { width: 280px; }`,
      ),
      el(
        'div',
        { class: 'sheet ff' },
        ...sections.map(([label, make]) =>
          el('section', {}, el('div', { class: 'label' }, label), el('div', { class: 'line' }, ...make())),
        ),
      ),
    );
  },
});

const btn = (label: string, cls = '', extra: Record<string, string | boolean> = {}) =>
  el('button', { class: cls, ...extra }, label);
const variants = ['', 'primary', 'good', 'danger', 'quiet', 'active'];

const buttons = sheet('Buttons', [
  ['Variants: plain, primary, good, danger, quiet, active', () => variants.map((v) => btn(v || 'plain', v))],
  ['Disabled', () => variants.map((v) => btn(v || 'plain', v, { disabled: true }))],
  [
    'Sizes: big, normal, small',
    () => [btn('Big', 'big'), btn('Normal'), btn('Small', 'small'), btn('Big primary', 'big primary')],
  ],
  ['Icon and close', () => [btn('☰', 'icon'), btn('✕', 'close'), btn('+', 'icon', { disabled: true })]],
  [
    'Pressed (aria-pressed)',
    () => [btn('Off', '', { 'aria-pressed': 'false' }), btn('On', '', { 'aria-pressed': 'true' })],
  ],
  [
    'Outside .ff: the .ff-btn class',
    () => [
      el('button', { class: 'ff-btn' }, 'ff-btn'),
      el('button', { class: 'ff-btn primary' }, 'ff-btn primary'),
    ],
  ],
]);

const inputs = sheet('Inputs', [
  [
    'Text, number, search, placeholder',
    () => [
      el('input', { type: 'text', value: 'Riverbend' }),
      el('input', { type: 'number', value: 20 }),
      el('input', { type: 'search', placeholder: 'Find a good…' }),
    ],
  ],
  [
    'Disabled',
    () => [
      el('input', { type: 'text', value: 'Locked', disabled: true }),
      el('select', { disabled: true }, el('option', {}, 'Locked')),
    ],
  ],
  ['Select', () => [el('select', {}, el('option', {}, 'Reserved'), el('option', {}, 'Available'))]],
  [
    'Checkbox and radio',
    () => [
      el('label', {}, el('input', { type: 'checkbox', checked: true }), ' On'),
      el('label', {}, el('input', { type: 'checkbox' }), ' Off'),
      el('label', {}, el('input', { type: 'radio', name: 'r', checked: true }), ' One'),
      el('label', {}, el('input', { type: 'radio', name: 'r' }), ' Two'),
    ],
  ],
  [
    'Slider',
    () => [
      el('input', { type: 'range', min: 0, max: 100, value: 30 }),
      el('input', { type: 'range', min: 0, max: 100, value: 90 }),
    ],
  ],
  ['Text area', () => [el('textarea', { rows: 3 }, 'Notes for this save')]],
]);

const progress = sheet('Progress and chips', [
  [
    'Progress: 0, 35, 100, unknown',
    () => [
      el('progress', { max: 100, value: 0 }),
      el('progress', { max: 100, value: 35 }),
      el('progress', { max: 100, value: 100 }),
      el('progress', {}),
    ],
  ],
  [
    'Chips (top bar figures)',
    () =>
      ['var(--ff-grass)', 'var(--ff-plank)', 'var(--ff-thatch)', 'var(--ff-tile)'].map((c, i) =>
        el(
          'span',
          { class: 'ff-chip' },
          el('i', { style: `--good: ${c}` }),
          ['Settlers 37 / 58', 'Idle 1', 'Porters 14', '3 cold homes'][i]!,
        ),
      ),
  ],
  [
    'Trade flag chips',
    () => [
      el('span', { class: 'ff-chip flag reserved' }, icon('fish', 'Fish'), 'Fish'),
      el('span', { class: 'ff-chip flag available' }, icon('tools', 'Tools'), 'Tools'),
    ],
  ],
]);

const overlays = sheet('Tabs, tips and toasts', [
  [
    'Tabs',
    () => [
      el(
        'div',
        { class: 'ff-tabs', role: 'tablist' },
        ...['General', 'Storage', 'Statistics'].map((t, i) =>
          el('button', { role: 'tab', 'aria-selected': i === 1 ? 'true' : 'false' }, t),
        ),
      ),
    ],
  ],
  [
    'Tip: plain, ok, bad',
    () => [
      el('div', { class: 'ff-tip' }, 'Hint'),
      el('div', { class: 'ff-tip ok' }, 'Woodcutter: click to place'),
      el('div', { class: 'ff-tip bad' }, 'Woodcutter: the tile is taken'),
    ],
  ],
  [
    'Toast: plain, good, bad',
    () => [
      el('div', { class: 'ff-toast' }, 'Note'),
      el('div', { class: 'ff-toast good' }, 'Game saved'),
      el('div', { class: 'ff-toast bad' }, 'Not built at 12, 30: the tile is taken'),
    ],
  ],
]);

const panels = sheet('Panels', [
  [
    'Panel with title, rows, actions',
    () => [
      el(
        'div',
        { class: 'ff-panel' },
        el('div', { class: 'ff-title' }, 'Sawmill', el('button', { class: 'close' }, '✕')),
        el(
          'div',
          { class: 'row' },
          el('span', { class: 'label' }, 'Status'),
          el('span', { class: 'good' }, 'Working'),
        ),
        el('div', { class: 'row' }, el('span', { class: 'label' }, 'Workers'), el('span', {}, '2 / 2')),
        el(
          'div',
          { class: 'row' },
          el('span', { class: 'label' }, 'Making'),
          el('progress', { max: 100, value: 60 }),
        ),
        el('h3', {}, 'Section'),
        el('div', { class: 'actions' }, btn('Upgrade'), btn('Remove', 'danger')),
      ),
      el(
        'div',
        { class: 'ff-panel' },
        el('div', { class: 'ff-title' }, 'Empty panel'),
        el('div', { class: 'dim' }, 'Nothing here yet.'),
      ),
      el(
        'div',
        { class: 'ff-panel' },
        el(
          'div',
          { class: 'ff-title' },
          'A very long title that has to fit somehow in the beam',
          el('button', { class: 'close' }, '✕'),
        ),
        el('div', { class: 'warn' }, 'Warning text'),
        el('div', { class: 'good' }, 'Good text'),
      ),
    ],
  ],
]);

const icons = sheet(
  'Icons',
  [
    [
      'Goods',
      () =>
        baseProduction.goods.map((g) =>
          el('span', { class: 'ff-chip', title: g.id }, icon(g.id, g.name), g.name),
        ),
    ],
    [
      'Buildings',
      () =>
        [
          ...['headquarters', 'house', 'depot', 'trade-house'],
          ...baseProduction.buildings.map((b) => b.id),
        ].map((id) => el('span', { class: 'ff-chip', title: id }, icon(id, id), id)),
    ],
    [
      'Missing picture (an id with no icon)',
      () => [el('span', { class: 'ff-chip' }, icon('no-such-good', 'Unknown'), 'no-such-good')],
    ],
  ],
  'Every good and building with its picture; a missing one shows here first.',
);

export default stories(
  'Style: village workshop',
  ['ui/theme.css', 'ui/dom.ts', 'ui/icons.ts'],
  [buttons, inputs, progress, overlays, panels, icons],
);
