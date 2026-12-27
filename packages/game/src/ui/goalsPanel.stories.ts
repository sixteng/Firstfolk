/** The goals panel (eras) with made-up progress, for the UI gallery. */
import type { ErasSnapshot } from '@game/eras';
import { stories, type Story } from '../uidebug/stories';
import { el } from './dom';
import { createGoalsPanel, GOALS_CSS, type Opens } from './goalsPanel';

const ERAS = [
  { id: 'camp', name: 'Camp' },
  { id: 'hamlet', name: 'Hamlet' },
  { id: 'village', name: 'Village' },
];

function panel(name: string, notes: string, snap: ErasSnapshot, opens?: Opens): Story {
  return {
    name,
    notes,
    width: 320,
    height: 260,
    render({ root }) {
      const wrap = el('div', { class: 'ff' }, el('style', {}, GOALS_CSS));
      root.append(wrap);
      const g = createGoalsPanel();
      wrap.append(g.element);
      g.update(snap, opens);
    },
  };
}

export default stories(
  'Goals (eras)',
  ['ui/goalsPanel.ts'],
  [
    panel(
      'Camp, under way',
      'Progress bars; the done goal is ticked and dimmed. What the next era opens stands above.',
      {
        eras: ERAS,
        era: 0,
        milestones: [
          { id: 'camp-people', name: '40 settlers', done: false, have: 31, need: 40 },
          { id: 'camp-winter', name: 'Live through a winter', done: true, have: 1, need: 1 },
          { id: 'camp-bread', name: 'Bake the first bread', done: false, have: 0, need: 1 },
          { id: 'camp-charter', name: 'Fill the Founding charter', done: false, have: 0, need: 1 },
        ],
        ranks: [],
      },
      (m) => (m === 'rank-hamlet' ? ['room for 65 settlers in level 1 homes'] : []),
    ),
    panel('Village', 'The last era for now.', {
      eras: ERAS,
      era: 2,
      milestones: [
        { id: 'village-homes', name: 'Half the homes at level 2', done: false, have: 3, need: 6 },
        {
          id: 'village-food',
          name: 'Good food at every workplace of one network (3 or more)',
          done: false,
          have: 2,
          need: 5,
        },
      ],
      ranks: [
        { seq: 1, tick: 19250, era: 1 },
        { seq: 2, tick: 40000, era: 2 },
      ],
    }),
  ],
);
