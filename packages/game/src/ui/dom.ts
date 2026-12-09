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

export const UI_CSS = `
#ui-top {
  position: fixed; top: 8px; left: 50%; transform: translateX(-50%);
  padding: 6px 14px; border-radius: 6px; background: rgb(0 0 0 / 0.6); color: #f2f2f2;
  font: 13px/1.4 system-ui, sans-serif; white-space: pre; pointer-events: none;
}
#ui-build {
  position: fixed; bottom: 10px; left: 50%; transform: translateX(-50%);
  display: flex; gap: 6px; padding: 6px; border-radius: 8px; background: rgb(0 0 0 / 0.6);
}
#ui-palette {
  position: fixed; bottom: 58px; left: 50%; transform: translateX(-50%);
  display: grid; grid-template-columns: repeat(6, auto); gap: 4px; padding: 6px;
  border-radius: 8px; background: rgb(0 0 0 / 0.7);
}
#ui-palette[hidden], .ui-panel[hidden], #ui-tip[hidden], #ui-toast[hidden] { display: none; }
#ui-build button, #ui-palette button, .ui-panel button {
  font: 13px system-ui, sans-serif; color: #f2f2f2; background: #3a4652;
  border: 1px solid #56636f; border-radius: 5px; padding: 5px 10px; cursor: pointer;
}
#ui-build button:hover, #ui-palette button:hover, .ui-panel button:hover:not(:disabled) { background: #4b5a68; }
#ui-build button.active, #ui-palette button.active { background: #8a6d2c; border-color: #c49a3c; }
.ui-panel button:disabled { opacity: 0.4; cursor: default; }
.ui-panel button.danger { background: #6b2f2a; border-color: #8f433c; }
.ui-panel {
  position: fixed; width: 280px; max-height: calc(100% - 140px); overflow: auto;
  padding: 10px 12px; border-radius: 8px; background: rgb(18 22 27 / 0.9); color: #e6e9ec;
  font: 13px/1.5 system-ui, sans-serif;
}
#ui-info { right: 10px; top: 50px; }
#ui-network { left: 10px; top: 100px; width: 370px; }
.ui-panel h3 { display: flex; justify-content: space-between; align-items: center; margin: 0 0 8px; font-size: 15px; }
.ui-panel h4 { margin: 10px 0 4px; font-size: 13px; color: #b8c2cc; }
.ui-panel button.close { padding: 0 8px; font-size: 16px; }
.ui-panel .row { display: flex; justify-content: space-between; gap: 8px; margin: 3px 0; }
.ui-panel .label { color: #9aa6b2; }
.ui-panel .actions { display: flex; gap: 6px; margin-top: 10px; flex-wrap: wrap; }
.ui-panel .stepper { display: inline-flex; gap: 6px; align-items: center; }
.ui-panel .stepper button { padding: 0 8px; }
.ui-panel .good { color: #7fd38a; }
.ui-panel .warn { color: #f0b35a; }
.ui-panel .dim { color: #7d8894; }
.ui-panel progress { width: 70px; vertical-align: middle; }
.ui-panel table { width: 100%; border-collapse: collapse; }
.ui-panel th { text-align: left; color: #9aa6b2; font-weight: normal; }
.ui-panel td { padding: 2px 4px 2px 0; white-space: nowrap; }
.ui-panel input[type=number] { width: 56px; }
.ui-panel .ff-chip.flag { padding: 0 6px; border-radius: 9px; background: #3a4652; }
.ui-panel .ff-chip.flag.available { background: #36583a; }
.ui-panel .links > div { display: flex; align-items: center; gap: 4px; margin: 2px 0; }
.ui-panel .links button { padding: 0 6px; }
.ui-panel select.flag { max-width: 88px; }
.ui-panel input, .ui-panel select { background: #2a333c; color: #e6e9ec; border: 1px solid #56636f; border-radius: 4px; }
#ui-tip {
  max-width: 280px;
  position: fixed; padding: 4px 8px; border-radius: 5px; pointer-events: none;
  font: 12px system-ui, sans-serif; color: #fff; background: rgb(0 0 0 / 0.75);
}
#ui-tip.bad { background: rgb(120 30 25 / 0.85); }
#ui-toast {
  position: fixed; bottom: 64px; left: 50%; transform: translateX(-50%);
  padding: 6px 12px; border-radius: 6px; background: rgb(120 30 25 / 0.9); color: #fff;
  font: 13px system-ui, sans-serif; pointer-events: none;
}
`;
