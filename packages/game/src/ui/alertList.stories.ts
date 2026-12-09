/** The HUD's alert list on the right, with made-up warnings, for the UI gallery. */
import { stories, type Story, type StoryContext } from '../uidebug/stories';
import { createAlertList, ALERTS_CSS, type AlertItem } from './alertList';
import { el } from './dom';

const TOOLS: AlertItem = {
  id: 'supply:tools',
  text: 'Tools: 2 days left',
  detail: "4 in stock. At the last few days' rate it lasts 2 days.",
  severity: 'danger',
  actionLabel: 'Open the network panel: stock and Keep lines',
};
const FOOD: AlertItem = {
  id: 'supply:food',
  text: 'Food: 6 days left',
  detail: "31 in stock. At the last few days' rate it lasts 6 days.",
  severity: 'warn',
  actionLabel: 'Open the network panel: stock and Keep lines',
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
  detail: 'Short of firewood. Cold homes slow work and drive settlers away.',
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
      'Most urgent first. Red edge: days from trouble; gold edge: a heads-up. Click one to go to it.',
      [[TOOLS, FOOD]],
    ),
    list('Many warnings', 'Every kind at once; the head counts them.', [[TOOLS, HQ, FOOD, COLD]]),
    list('Only heads-ups', 'No red: the head dot is gold.', [[FOOD, COLD]]),
    list('A new warning', 'Food was there before; Tools just came: it slides in and glows a few times.', [
      [FOOD],
      [TOOLS, FOOD],
    ]),
    list('Folded', 'Clicking the head folds the list to one chip.', [[TOOLS, FOOD, COLD]], (root) =>
      root.querySelector<HTMLButtonElement>('#ui-alerts .head')?.click(),
    ),
    list('None', 'No warnings: nothing shows.', [[]]),
  ],
);
