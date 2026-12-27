/** What answers a click in the UI: buttons, fields, and the rows and lines that act as buttons. */
const CLICKABLE = [
  'button',
  'select',
  'input[type=checkbox]',
  'input[type=radio]',
  'input[type=range]',
  '#ui-alerts li.go',
  'th.sortable',
  'tr[tabindex]',
  '#ui-stock tbody tr',
  '.save-list.compact .save-row',
].join(',');

/** Whether a click on this element does something the player should hear. */
export function isClickable(target: Element): boolean {
  const hit = target.closest(CLICKABLE);
  return hit !== null && !hit.matches(':disabled');
}
