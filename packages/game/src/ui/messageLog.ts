import { el } from './dom';

/**
 * The message log (key H): every warning as it first came up, and good news
 * (unlocks, a new era, a filled charter), newest first, with the day. Warnings
 * that came and went stay readable here. It never pauses the game.
 */
export type MessageTone = 'good' | 'warn' | 'danger';

export interface Message {
  /** Game day, from 0. */
  day: number;
  text: string;
  detail?: string;
  tone: MessageTone;
  /** What a click shows. */
  actionLabel?: string;
  action?: () => void;
}

export interface MessageLogHost {
  dayText(day: number): string;
  keyHint: string;
  onClose(): void;
}

export interface MessageLog {
  readonly element: HTMLElement;
  add(m: Message): void;
  /** Messages added since the log was last open. */
  unread(): number;
  isOpen(): boolean;
  open(): void;
  close(): void;
}

/** Most messages kept; older ones drop off. */
export const MAX_MESSAGES = 200;

const TONE_WORD: Record<MessageTone, string> = { good: 'Good news', warn: 'Heads-up', danger: 'Warning' };

export function createMessageLog(host: MessageLogHost): MessageLog {
  const element = el('div', { id: 'ui-messages', class: 'ui-panel ff-panel', hidden: true, role: 'dialog' });
  const messages: Message[] = [];
  let seen = 0;
  let total = 0;
  let only: MessageTone | 'all' = 'all';

  function render(): void {
    if (element.hidden) return;
    const close = el('button', { class: 'close', title: `Close (${host.keyHint} or Esc)` }, '✕');
    close.addEventListener('click', () => api.close());
    const filters = el(
      'div',
      { class: 'chips' },
      ...(['all', 'danger', 'warn', 'good'] as const).map((f) => {
        const n = f === 'all' ? messages.length : messages.filter((m) => m.tone === f).length;
        const b = el(
          'button',
          { class: 'chip', 'aria-pressed': f === only ? 'true' : 'false', disabled: n === 0 && f !== only },
          f === 'all' ? 'All' : TONE_WORD[f],
          el('b', {}, ` ${n}`),
        );
        b.addEventListener('click', () => {
          only = f;
          render();
        });
        return b;
      }),
    );
    const shown = messages.filter((m) => only === 'all' || m.tone === only);
    const list = el('ol', { class: 'log' });
    let lastDay = -1;
    for (let i = shown.length - 1; i >= 0; i--) {
      const m = shown[i]!;
      if (m.day !== lastDay) {
        list.append(el('li', { class: 'day' }, host.dayText(m.day)));
        lastDay = m.day;
      }
      const item = el(
        m.action ? 'button' : 'div',
        { class: `msg ${m.tone}`, title: m.actionLabel ?? '' },
        el('i', { class: 'mark', 'aria-label': TONE_WORD[m.tone] }),
        el('b', {}, m.text),
        ...(m.detail ? [el('span', {}, m.detail)] : []),
      );
      if (m.action) item.addEventListener('click', m.action);
      list.append(el('li', {}, item));
    }
    element.replaceChildren(
      el('div', { class: 'ff-title' }, 'Messages', close),
      filters,
      shown.length > 0
        ? list
        : el('div', { class: 'dim empty' }, 'Nothing yet. Warnings and good news land here.'),
    );
  }

  const api: MessageLog = {
    element,
    add(m) {
      messages.push(m);
      total++;
      if (messages.length > MAX_MESSAGES) messages.splice(0, messages.length - MAX_MESSAGES);
      if (!element.hidden) {
        seen = total;
        render();
      }
    },
    unread: () => total - seen,
    isOpen: () => !element.hidden,
    open() {
      element.hidden = false;
      seen = total;
      render();
    },
    close() {
      if (element.hidden) return;
      element.hidden = true;
      host.onClose();
    },
  };
  return api;
}

export const MESSAGES_CSS = `
#ui-messages {
  right: 10px; top: max(60px, var(--ui-top-space, 60px)); width: min(380px, calc(100vw - 20px));
  max-height: calc(100vh - max(60px, var(--ui-top-space, 60px)) - 100px); display: flex; flex-direction: column; overflow: hidden;
}
#ui-messages[hidden] { display: none; }
#ui-messages .chips { display: flex; gap: 4px; flex-wrap: wrap; margin-bottom: 8px; }
#ui-messages .chip { font-size: 12px; padding: 3px 9px; }
#ui-messages .chip[aria-pressed='true'] { background: linear-gradient(var(--ff-gold), var(--ff-thatch)); color: var(--ff-ink); text-shadow: none; }
#ui-messages .chip:disabled { opacity: .45; }
#ui-messages .empty { padding: 18px; text-align: center; }
#ui-messages ol.log { list-style: none; margin: 0; padding: 0 4px 0 0; overflow: auto; min-height: 0; }
#ui-messages li.day { font: 800 10.5px/1 var(--ff-font); text-transform: uppercase; letter-spacing: .05em; color: var(--ff-ink-soft); margin: 10px 0 4px; }
#ui-messages li.day:first-child { margin-top: 0; }
#ui-messages .msg {
  display: grid; grid-template-columns: 10px 1fr; column-gap: 8px; row-gap: 2px; width: 100%; text-align: left; font: inherit; color: var(--ff-ink);
  padding: 6px 8px; margin-bottom: 4px; border: 1px solid rgb(148 104 61 / .35); border-left-width: 4px; border-radius: 6px;
  background: rgb(255 250 235 / .6); box-shadow: none; text-shadow: none;
}
#ui-messages button.msg { cursor: pointer; }
#ui-messages button.msg:hover { border-color: var(--ff-gold); }
#ui-messages .msg .mark { grid-row: 1 / 3; width: 10px; height: 10px; border-radius: 50%; margin-top: 3px; }
#ui-messages .msg b { font-size: 13px; }
#ui-messages .msg span { grid-column: 2; font-size: 12px; color: var(--ff-ink-soft); }
#ui-messages .msg.good { border-left-color: #4f8a2f; } #ui-messages .msg.good .mark { background: #4f8a2f; }
#ui-messages .msg.warn { border-left-color: #d9a21b; } #ui-messages .msg.warn .mark { background: #d9a21b; }
#ui-messages .msg.danger { border-left-color: #b4553a; } #ui-messages .msg.danger .mark { background: #b4553a; }
`;
