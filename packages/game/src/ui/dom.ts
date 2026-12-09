type Attrs = Record<string, string | number | boolean | undefined>;

/** Create an element with attributes and children. `hidden`, `disabled`, `value` are set as properties. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    if (name === 'hidden' || name === 'disabled' || name === 'value') {
      (node as unknown as Record<string, unknown>)[name] = value;
    } else {
      node.setAttribute(name, value === true ? '' : String(value));
    }
  }
  node.append(...children);
  return node;
}

/**
 * Where the player UI's parts sit on screen. How they look comes from the
 * "village workshop" style (ui/theme.css): the elements carry its classes
 * (ff-bar, ff-panel, ff-title, ff-tip, ff-toast, ff-chip) inside the .ff root.
 */
export const UI_CSS = `
#ui-top {
  position: fixed; top: 8px; left: 50%; transform: translateX(-50%);
  gap: 6px; padding: 6px 8px; pointer-events: none; flex-wrap: wrap; justify-content: center; max-width: calc(100% - 140px);
}
#ui-top:empty { display: none; }
#ui-build { position: fixed; bottom: 10px; left: 50%; transform: translateX(-50%); }
#ui-palette {
  position: fixed; bottom: 70px; left: 50%; transform: translateX(-50%);
  display: grid; grid-template-columns: repeat(6, auto); gap: 5px;
}
#ui-palette button { padding: 7px 10px 8px; font-size: 13px; }
#ui-palette[hidden], .ui-panel[hidden], #ui-tip[hidden], #ui-toast[hidden] { display: none; }
.ui-panel { position: fixed; width: 290px; max-height: calc(100% - 150px); overflow: auto; box-sizing: border-box; }
#ui-info { right: 10px; top: 60px; }
#ui-network { left: 10px; top: 110px; width: 370px; }
.ui-panel .ff-title select { padding: 4px 28px 4px 8px; font-size: 14px; }
.ui-panel .row { margin: 0; }
.ui-panel .actions { display: flex; gap: 6px; margin-top: 12px; flex-wrap: wrap; }
.ui-panel .actions button { padding: 7px 11px 8px; font-size: 13px; }
.ui-panel .stepper { display: inline-flex; gap: 6px; align-items: center; }
.ui-panel .stepper button { padding: 2px 8px 3px; }
.ui-panel .good { color: var(--ff-grass-dark); font-weight: 700; }
.ui-panel .warn { color: var(--ff-tile-dark); font-weight: 700; }
.ui-panel .dim { color: var(--ff-ink-soft); }
.ui-panel progress { width: 80px; vertical-align: middle; }
.ui-panel table { width: 100%; border-collapse: collapse; }
.ui-panel th { text-align: left; color: var(--ff-ink-soft); font-weight: 600; }
.ui-panel td { padding: 2px 4px 2px 0; white-space: nowrap; }
.ui-panel input[type=number] { width: 60px; padding: 3px 6px; }
.ui-panel .ff-chip.flag { padding: 1px 7px; font-size: 12px; }
.ui-panel .ff-chip.flag.available { background: var(--ff-grass-dark); }
.ui-panel .links > div { display: flex; align-items: center; gap: 4px; margin: 2px 0; }
.ui-panel .links button { padding: 2px 7px 3px; }
.ui-panel select.flag { max-width: 96px; padding: 3px 24px 3px 6px; }
#ui-tip { position: fixed; pointer-events: none; z-index: 4; }
#ui-toast { position: fixed; bottom: 76px; left: 50%; transform: translateX(-50%); pointer-events: none; }
`;
