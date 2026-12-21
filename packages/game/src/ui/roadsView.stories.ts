/** The network window's Roads tab on its own, for the UI gallery. */
import type { LinkSnapshot, RoadDetail } from '@game/roads';
import { stories, type Story } from '../uidebug/stories';
import { el, UI_CSS } from './dom';
import { icon } from './icons';
import { pairKey, ROADS_CSS, roadsTab, type RoadsTabData } from './roadsView';

const link = (
  from: number,
  to: number,
  tripsPerDay: number,
  tiles: number,
  why: string | null = null,
): LinkSnapshot => ({
  from,
  to,
  tripsPerDay,
  tiles,
  ticks: tiles * 6,
  ticksPaved: tiles * 3,
  way: [],
  toPave: why === null ? tiles : 0,
  cost: why === null ? [{ good: 'stone', amount: tiles }] : [],
  why,
});

const road = (id: number, from: number, to: number, tiles: number, todo: number, have = 0): RoadDetail => ({
  id,
  from,
  to,
  surface: 'stone',
  tiles,
  todo,
  goods: [{ good: 'stone', have, coming: 0 }],
  builders: have > 0 ? 1 : 0,
  way: [],
  paved: tiles - todo,
  ticks: tiles * 3,
});

const NOTHING: RoadsTabData = {
  links: [],
  roads: [],
  locked: null,
  ticksPerDay: 600,
  picked: null,
  confirmLift: null,
};

function tab(name: string, notes: string, data: Partial<RoadsTabData>, height = 420): Story {
  return {
    name,
    notes,
    width: 760,
    height,
    render({ root, action }) {
      root.append(
        el('style', {}, UI_CSS + ROADS_CSS),
        el(
          'div',
          { class: 'ff' },
          el(
            'div',
            { id: 'ui-network', class: 'ui-panel ff-panel wide', style: 'top: 10px' },
            ...roadsTab(
              { ...NOTHING, ...data },
              {
                depot: (id) => (id === 0 ? 'Headquarters' : `Depot ${id}`),
                goodAmount: (good, n) => el('span', { class: 'ff-good' }, String(n), icon(good, good)),
                stock: () => 14,
                onPick: (key) => action(`show way ${key}`),
                onPave: (a, b) => action(`pave ${a} ${b}`),
                onCancel: (r) => action(`cancel-road ${r}`),
                onLift: (r) => action(`lift-road ${r}`),
              },
            ),
          ),
        ),
      );
    },
  };
}

const LINKS = [
  link(0, 3, 14.2, 12),
  link(0, 5, 9.6, 21),
  link(3, 7, 2.1, 9),
  link(5, 8, 1.4, 17, 'not-worn'),
  link(7, 8, 0.6, 14, 'paved'),
];

export default stories(
  'Roads tab',
  ['ui/roadsView.ts'],
  [
    tab('Ways to pave', 'The way that saves porters most comes first. The picked one shows on the map.', {
      links: LINKS,
      picked: pairKey(0, 5),
    }),
    tab(
      'Being paved and done',
      'One road with a builder on it, one waiting for stone, one finished, one stopped half way with Take up pressed once.',
      {
        links: [link(0, 3, 14.2, 12, 'being-paved'), link(0, 5, 9.6, 21, 'being-paved'), ...LINKS.slice(2)],
        roads: [
          road(0, 0, 3, 12, 4, 2),
          road(1, 0, 5, 21, 21),
          road(2, 0, 9, 11, 0),
          { ...road(3, 3, 9, 15, 0), paved: 6 },
        ],
        confirmLift: 3,
      },
      640,
    ),
    tab('Before the Hamlet era', 'Ways and what paving would save show, without Pave buttons.', {
      links: LINKS.map((l) => ({ ...l, why: 'locked', toPave: 0, cost: [] })),
      locked: 'Needs the Hamlet era (see Goals)',
    }),
    tab('Nothing relayed yet', 'A town with one depot.', {}, 200),
  ],
);
