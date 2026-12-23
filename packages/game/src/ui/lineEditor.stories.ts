/** The shared stock-line editor on its own, for the UI gallery. */
import { stories, type Story } from '../uidebug/stories';
import { el, UI_CSS } from './dom';
import { createLineEditor, LINE_CSS, lineCommand, type StockLine } from './lineEditor';

function editor(name: string, notes: string, line: StockLine, longChoices = false): Story {
  return {
    name,
    notes,
    width: 420,
    height: 140,
    render({ root, action }) {
      const e = createLineEditor({
        line,
        label: 'Planks',
        longChoices,
        onSet: (next) => action(lineCommand('planks', 0, next)),
      });
      root.append(
        el('style', {}, UI_CSS + LINE_CSS),
        el(
          'div',
          { class: 'ff' },
          el('div', { class: 'ff-panel' }, 'Keep ', e.min, ' Make up to ', e.max, ' ', e.to),
        ),
      );
    },
  };
}

export default stories(
  'Stock line editor',
  ['ui/lineEditor.ts'],
  [
    editor('Compact', 'As in the network panel. Keep above Make up to: neither moves the other.', {
      min: 40,
      max: 20,
      importTo: 'keep',
    }),
    editor('Imports nothing', 'What a line nobody has set does, too.', {
      min: 20,
      max: 20,
      importTo: 'nothing',
    }),
    editor('Roomy, a hub', 'As in the Storage tab.', { min: 0, max: 40, importTo: 'make' }, true),
  ],
);
