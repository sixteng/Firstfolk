/** The HUD's alert list on the right, with made-up warnings, for the UI gallery. */
import { stories, type Story, type StoryContext } from '../uidebug/stories';
import { createAlertList, ALERTS_CSS, type AlertItem } from './alertList';
import { el } from './dom';

const TOOLS: AlertItem = {
  id: 'supply:tools',
  text: 'No tools left',
  severity: 'danger',
  actionLabel: 'Open the network panel: stock and stock lines',
};
const HOMES: AlertItem = {
  id: 'homes-wanting',
  text: '3 homes without cloth',
  severity: 'warn',
  actionLabel: 'Show a home that goes without',
};
const HQ: AlertItem = {
  id: 'hq-empty',
  text: 'HQ empty 3 days',
  detail: 'Nobody lives around the headquarters. In 5 more days the settlement falls.',
  severity: 'danger',
  actionLabel: 'Show the headquarters',
};
const COLD: AlertItem = {
  id: 'cold-homes',
  text: '3 cold homes',
  severity: 'warn',
  actionLabel: 'Show a cold home',
};

function list(name: string, notes: string, steps: AlertItem[][], after?: (root: HTMLElement) => void): Story {
  return {
    name,
    notes,
    width: 420,
    height: 560,
    render(ctx: StoryContext) {
      const wrap = el('div', { class: 'ff' }, el('style', {}, ALERTS_CSS));
      ctx.root.append(wrap);
      const alerts = createAlertList();
      wrap.append(alerts.element);
      for (const items of steps)
        alerts.render(items.map((a) => ({ ...a, action: () => ctx.action(`clicked ${a.id}`) })));
      after?.(wrap);
    },
  };
}

export default stories(
  'Alert list',
  ['ui/alertList.ts'],
  [
    list(
      'Two warnings',
      'Most urgent first. Red edge: trouble now; gold edge: a heads-up. Click one to go to it.',
      [[TOOLS, HOMES]],
    ),
    list('Many warnings', 'Every kind at once; the head counts them.', [[TOOLS, HQ, HOMES, COLD]]),
    list('Only heads-ups', 'No red: the head dot is gold.', [[HOMES, COLD]]),
    list(
      'A new warning',
      'The homes were there before; Tools just came: it slides in and glows a few times.',
      [[HOMES], [TOOLS, HOMES]],
    ),
    list('Folded', 'Clicking the head folds the list to one chip.', [[TOOLS, HOMES, COLD]], (root) =>
      root.querySelector<HTMLButtonElement>('#ui-alerts .head')?.click(),
    ),
    list('None', 'No warnings: nothing shows.', [[]]),
  ],
);
