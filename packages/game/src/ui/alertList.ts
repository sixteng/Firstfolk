import { el } from './dom';
import type { AlertSeverity } from './outcomeText';

/** One line of the alert list. */
export interface AlertItem {
  /** Stable while the alert lasts: a new id is shown as new. */
  id: string;
  text: string;
  /** The why, shown under the text. */
  detail?: string;
  severity: AlertSeverity;
  /** What a click shows, e.g. "Show the HQ". No action: the alert isn't clickable. */
  actionLabel?: string;
  action?: () => void;
  /** What the player can answer it with, under the text. */
  buttons?: readonly { label: string; title: string; off?: boolean; act: () => void }[];
  /** Other alerts the player hears of separately under this one line, e.g. each full depot. Default: its id. */
  keys?: readonly string[];
  /** Each time it comes up is news of its own, however soon after the last: a fight, a band setting out. */
  everyTime?: true;
}

export const ALERTS_CSS = `
#ui-alerts {
  position: fixed; z-index: 3;
  top: max(60px, var(--ui-top-space, 60px)); right: var(--ui-right-space, 10px);
  width: 240px; max-height: calc(100% - var(--ui-top-space, 60px) - 90px);
  display: flex; flex-direction: column; align-items: stretch; gap: 6px;
  pointer-events: none; transition: right .15s ease-out;
}
#ui-alerts[hidden], #ui-alerts.covered { display: none; }
#ui-alerts > * { pointer-events: auto; }
#ui-alerts .head {
  align-self: flex-end; cursor: pointer; padding: 3px 10px 3px 4px; border-radius: 999px;
  background: rgb(58 42 28 / 0.88); border: 2px solid var(--ff-timber-dark); color: var(--ff-cream);
  font: 700 13px/1 var(--ff-font); box-shadow: none;
}
#ui-alerts .head:hover { background: rgb(78 56 36 / 0.95); }
#ui-alerts .head.is-danger { border-color: var(--ff-tile); }
#ui-alerts .head.is-danger > i { --good: var(--ff-tile); }
#ui-alerts .head.is-warn > i { --good: var(--ff-gold); }
#ui-alerts ul { list-style: none; margin: 0; padding: 0 0 4px; min-height: 0; display: flex; flex-direction: column; gap: 6px; overflow: auto; }
#ui-alerts.folded ul { display: none; }
#ui-alerts li {
  display: block; width: 100%; box-sizing: border-box; text-align: left;
  padding: 6px 10px 7px; border-radius: var(--ff-radius-sm);
  background: var(--ff-grain), var(--ff-parchment);
  border: 2px solid var(--ff-timber); border-left-width: 8px;
  color: var(--ff-ink); font: 13px/1.3 var(--ff-font);
  box-shadow: 0 2px 0 rgb(0 0 0 / 0.2), 0 5px 12px rgb(40 22 8 / 0.3);
}
#ui-alerts li.danger { border-left-color: var(--ff-tile); }
#ui-alerts li.warn { border-left-color: var(--ff-gold); }
#ui-alerts li .text { font-weight: 800; display: flex; justify-content: space-between; gap: 6px; }
#ui-alerts li.danger .text { color: var(--ff-tile-dark); }
#ui-alerts li .detail { margin-top: 2px; font-size: 12px; color: var(--ff-ink-soft); }
#ui-alerts li .answers { display: flex; gap: 6px; margin-top: 5px; }
#ui-alerts li .answers button { padding: 2px 10px 3px; font-size: 13px; }
#ui-alerts li.go { cursor: pointer; }
#ui-alerts li.go:hover { background: var(--ff-grain), linear-gradient(#fff9ea, #e6d7b4); border-color: var(--ff-timber-dark); }
#ui-alerts li.go .text::after { content: '›'; color: var(--ff-ink-soft); font-size: 16px; line-height: 13px; }
#ui-alerts li.new { animation: ff-alert-in .5s ease-out, ff-alert-pulse 1.2s ease-in-out .5s 3; }
@keyframes ff-alert-in { from { transform: translateX(30px); opacity: 0; } }
@keyframes ff-alert-pulse { 50% { box-shadow: 0 0 0 3px var(--ff-glow), 0 5px 12px rgb(40 22 8 / 0.3); } }
`;

const plural = (n: number) => `${n} ${n === 1 ? 'warning' : 'warnings'}`;

function answers(buttons: NonNullable<AlertItem['buttons']>): HTMLElement {
  return el(
    'div',
    { class: 'answers' },
    ...buttons.map(({ label, title, off, act }) => {
      const b = el('button', { title, ...(off ? { disabled: true } : {}) }, label);
      b.onclick = (e) => {
        // Not also the click on the alert itself.
        e.stopPropagation();
        act();
      };
      return b;
    }),
  );
}

/**
 * The HUD's alert list on the right: warnings as notes on a board, most urgent
 * first, a severity colour on the left edge. A new alert slides in and glows;
 * one that is only back for a moment (not in `news`) comes back quietly.
 * Click an alert to go to what it is about; click the head to fold the list.
 */
export function createAlertList(): {
  element: HTMLElement;
  render(items: readonly AlertItem[], news?: readonly AlertItem[]): void;
} {
  const element = el('div', { id: 'ui-alerts', hidden: true });
  let folded = false;
  let last = '';
  /** Ids shown last time: anything else is new. Empty before the first render. */
  let seen: Set<string> | null = null;
  let items: readonly AlertItem[] = [];
  /** What the player hasn't been told yet; all of it when left out. */
  let news: ReadonlySet<string> | null = null;

  function draw(): void {
    const fresh = new Set(items.map((a) => a.id));
    const before = seen;
    seen = fresh;
    element.hidden = items.length === 0;
    if (items.length === 0) return element.replaceChildren();
    const worst: AlertSeverity = items.some((a) => a.severity === 'danger') ? 'danger' : 'warn';
    const head = el(
      'button',
      { class: `ff-chip head is-${worst}`, title: folded ? 'Show the warnings' : 'Fold the warnings away' },
      el('i', {}),
      `${folded ? '▸' : '▾'} ${plural(items.length)}`,
    );
    head.onclick = () => {
      folded = !folded;
      last = '';
      draw();
    };
    element.classList.toggle('folded', folded);
    element.replaceChildren(
      head,
      el(
        'ul',
        {},
        ...items.map((a) => {
          const isNew = before !== null && !before.has(a.id) && (news?.has(a.id) ?? true);
          const li = el(
            'li',
            {
              class: `${a.severity}${a.action ? ' go' : ''}${isNew ? ' new' : ''}`,
              'data-alert': a.id,
              ...(a.actionLabel ? { title: a.actionLabel } : {}),
            },
            el('div', { class: 'text' }, a.text),
            ...(a.detail ? [el('div', { class: 'detail' }, a.detail)] : []),
            ...(a.buttons ? [answers(a.buttons)] : []),
          );
          if (a.action) li.onclick = a.action;
          return li;
        }),
      ),
    );
  }

  return {
    element,
    render(next, fresh) {
      // Redraw only on a change: a redraw would restart the new-alert glow.
      const key = JSON.stringify(
        next.map((a) => [
          a.id,
          a.text,
          a.detail,
          a.severity,
          a.actionLabel,
          a.buttons?.map((b) => [b.label, b.off, b.title]),
        ]),
      );
      items = next;
      news = fresh ? new Set(fresh.map((a) => a.id)) : null;
      if (key === last) return;
      last = key;
      draw();
    },
  };
}
