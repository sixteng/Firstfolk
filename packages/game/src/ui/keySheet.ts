import { el } from './dom';

/** The keys sheet (F1): every key the game answers to, as the player bound them. */
export interface KeyHelp {
  label: string;
  /** Key in words: "B", "Space", "F1". */
  key: string;
}

/** Mouse and fixed keys the player can't rebind. */
const FIXED: KeyHelp[] = [
  { key: 'Left click', label: 'Select a building, or place the one in hand' },
  { key: 'Drag', label: 'Move the view' },
  { key: 'Wheel', label: 'Zoom in and out' },
  { key: '1 – 9', label: 'Pick a tab of the open build menu' },
  { key: 'Shift + rotate key', label: 'Turn the building you are placing the other way' },
  { key: 'Shift + move keys', label: 'Move the view faster' },
];

export interface KeySheet {
  readonly element: HTMLElement;
  isOpen(): boolean;
  /** Draw with the current bindings and show. */
  open(keys: KeyHelp[]): void;
  close(): void;
}

export function createKeySheet(keyHint: string, onClose: () => void): KeySheet {
  const element = el('div', { id: 'ui-keys', class: 'ui-panel ff-panel', hidden: true, role: 'dialog' });
  const table = (rows: KeyHelp[]) =>
    el(
      'table',
      {},
      ...rows.map((r) => el('tr', {}, el('td', {}, el('kbd', {}, r.key)), el('td', {}, r.label))),
    );
  const api: KeySheet = {
    element,
    isOpen: () => !element.hidden,
    open(keys) {
      const close = el('button', { class: 'close', title: `Close (${keyHint} or Esc)` }, '✕');
      close.addEventListener('click', () => api.close());
      element.replaceChildren(
        el('div', { class: 'ff-title' }, 'Keys', close),
        el(
          'div',
          { class: 'cols' },
          el('div', {}, el('h3', {}, 'Your keys'), table(keys)),
          el(
            'div',
            {},
            el('h3', {}, 'Mouse and fixed keys'),
            table(FIXED),
            el('p', { class: 'dim' }, 'Change your keys in the game menu: Settings, Controls.'),
          ),
        ),
      );
      element.hidden = false;
    },
    close() {
      if (element.hidden) return;
      element.hidden = true;
      onClose();
    },
  };
  return api;
}

export const KEYS_CSS = `
#ui-keys {
  left: 50%; transform: translateX(-50%); top: max(60px, var(--ui-top-space, 60px)); width: min(820px, calc(100vw - 20px));
  max-height: calc(100vh - max(60px, var(--ui-top-space, 60px)) - 100px); overflow: auto;
}
#ui-keys[hidden] { display: none; }
#ui-keys .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
#ui-keys h3 { margin: 0 0 6px; font-size: 14px; }
#ui-keys table { width: 100%; border-collapse: collapse; font-size: 13px; }
#ui-keys td { padding: 4px 6px; border-bottom: 1px dashed rgb(148 104 61 / .3); vertical-align: top; }
#ui-keys td:first-child { white-space: nowrap; width: 1%; }
#ui-keys td:last-child { white-space: normal; }
#ui-keys kbd {
  display: inline-block; min-width: 18px; text-align: center; padding: 2px 7px; border-radius: 5px; font: 700 12px/1.3 var(--ff-font);
  background: linear-gradient(#fbf4e2, #e6d6b2); border: 1px solid var(--ff-plank-dark); box-shadow: 0 2px 0 var(--ff-plank-dark); color: var(--ff-ink);
}
`;
