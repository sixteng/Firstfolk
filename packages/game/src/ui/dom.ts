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

/** First letter upper case: "winter" → "Winter". */
export const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Where the player UI's parts sit on screen. How they look comes from the
 * "village workshop" style (ui/theme.css): the elements carry its classes
 * (ff-bar, ff-panel, ff-title, ff-tip, ff-toast, ff-chip) inside the .ff root.
 */
export const UI_CSS = `
#ui-top {
  position: fixed; top: 8px; left: 50%; transform: translateX(-50%);
  gap: 6px; padding: 6px 8px; pointer-events: none; flex-wrap: wrap; justify-content: center; max-width: calc(100% - 140px);
  width: max-content; box-sizing: border-box;
}
#ui-top:empty { display: none; }
#ui-top > * { pointer-events: auto; }
#ui-top button.ff-chip { cursor: pointer; background: rgb(58 42 28 / 0.82); border: 2px solid var(--ff-timber-dark);
  padding: 3px 10px 3px 4px; font: 700 13px/1 var(--ff-font); box-shadow: none; text-shadow: none; color: var(--ff-cream); }
#ui-top button.ff-chip:hover, #ui-top button.ff-chip.on { border-color: var(--ff-gold); }
#ui-top .ff-chip.warn { background: rgb(122 88 24 / 0.92); border-color: var(--ff-thatch); }
#ui-top .ff-chip.danger { background: rgb(142 63 43 / 0.94); border-color: var(--ff-tile-dark); }
#ui-top .ff-chip.date { padding-left: 10px; gap: 8px; }
#ui-top .season { display: inline-block; width: 46px; height: 6px; border-radius: 3px; background: rgb(0 0 0 / 0.35); overflow: hidden; }
#ui-top .season > b { display: block; height: 100%; background: var(--ff-gold); }
#ui-top .ff-speed { display: inline-flex; gap: 2px; padding: 2px; border-radius: 999px; background: rgb(58 42 28 / 0.82); border: 2px solid var(--ff-timber-dark); }
#ui-top .ff-speed button { padding: 3px 8px 4px; min-width: 30px; font-size: 12px; border-radius: 999px; border-width: 1px; }
#ui-top .ff-speed button.on { background: linear-gradient(var(--ff-gold), var(--ff-thatch)); color: var(--ff-ink); text-shadow: none; }
#ui-network .ff-title .net-name { display: inline-flex; align-items: center; gap: 4px; min-width: 0; }
#ui-network .ff-title .rename { width: 180px; font: inherit; padding: 2px 6px; }
#ui-network .ff-title .rename-btn { padding: 2px 7px; }
/* max-content: centred with left 50% it would otherwise shrink to half the screen and wrap its labels */
#ui-build { position: fixed; bottom: 10px; left: 50%; transform: translateX(-50%); width: max-content; max-width: calc(100vw - 20px); flex-wrap: wrap; justify-content: center; }
#ui-build button { white-space: nowrap; }
#ui-build b.count {
  display: inline-block; min-width: 18px; margin-left: 6px; padding: 1px 5px; border-radius: 9px; font: 800 11px/1.3 var(--ff-font);
  background: #b4553a; color: var(--ff-cream); text-shadow: none; vertical-align: 1px;
}
#ui-palette {
  position: fixed; bottom: var(--ui-bottom-space, 70px); left: 50%; transform: translateX(-50%);
  width: min(1100px, calc(100% - 20px)); z-index: 3;
}
/* one low strip over the bottom bar: up to ten cards in a row at 1280 wide, so the map's middle stays free */
#ui-palette > .ff-panel { padding: 8px; }
#ui-palette .tab-row { display: flex; align-items: flex-end; gap: 8px; }
#ui-palette .tab-row .ff-tabs { flex: 1; min-width: 0; flex-wrap: wrap; }
#ui-palette .tab-row .close { margin-bottom: 4px; flex: none; }
#ui-palette .cards {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 6px;
  max-height: min(330px, calc(100vh - var(--ui-bottom-space, 70px) - 190px)); overflow: auto; padding: 2px;
}
/* a building card: a parchment tile with the building's picture, name, cost and what it makes */
#ui-palette button.ff-card {
  display: flex; flex-direction: column; align-items: center; gap: 3px;
  padding: 4px 4px 5px; color: var(--ff-ink); text-shadow: none; font-size: 13px;
  background: linear-gradient(#fbf3df, var(--ff-parchment-shade));
  border: 2px solid var(--ff-plank-dark);
  box-shadow: inset 0 2px 0 rgb(255 255 255 / 0.6), 0 2px 0 var(--ff-plank-dark);
}
#ui-palette button.ff-card:hover { filter: none; border-color: var(--ff-timber); background: linear-gradient(#fff9ea, #e6d7b4); }
#ui-palette button.ff-card.active {
  border-color: var(--ff-grass-dark);
  box-shadow: 0 0 0 3px var(--ff-gold), 0 2px 0 var(--ff-plank-dark);
}
#ui-palette .ff-card .pic { width: 100%; height: 62px; display: flex; align-items: center; justify-content: center; }
#ui-palette .ff-card-pic { max-width: 100%; max-height: 62px; filter: drop-shadow(0 3px 2px rgb(60 35 15 / 0.35)); }
#ui-palette .ff-card i.ff-card-pic.missing { width: 60px; height: 60px; border-radius: 12px; background: var(--ff-plank); }
#ui-palette .ff-card .name { font: 700 12.5px/1.15 var(--ff-font); text-align: center; }
#ui-palette .ff-card .cost { display: flex; gap: 2px; justify-content: center; font-size: 12px; color: var(--ff-ink-soft); }
#ui-palette .ff-card .free { font-style: italic; }
/* locked: greyed, with what it still needs instead of what it makes */
/* warnings in the top bar */
/* the defeat screen: a board over a dimmed world */
#ui-defeat { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; background: rgb(20 12 6 / 0.55); z-index: 40; pointer-events: auto; }
#ui-defeat[hidden] { display: none; }
#ui-defeat .card { width: min(440px, 92vw); padding: 18px 22px; }
#ui-defeat h2 { margin: 0 0 8px; }
#ui-defeat h3 { margin: 12px 0 4px; font-size: 14px; }
#ui-defeat ul { margin: 0; padding-left: 20px; }
#ui-defeat .left, #ui-defeat .none { color: var(--ff-ink-soft); }
#ui-defeat .actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 14px; }
#ui-palette button.ff-card.locked { border-style: dashed; background: linear-gradient(#efe7d4, #d9ccae); cursor: help; }
#ui-palette button.ff-card.locked .ff-card-pic { filter: grayscale(1) opacity(0.45); }
#ui-palette button.ff-card.locked .name { color: var(--ff-ink-soft); }
#ui-palette .ff-card .needs { font-size: 11px; line-height: 1.2; text-align: center; color: var(--ff-ink-soft); }
#ui-palette .ff-card .makes { display: flex; gap: 2px; align-items: center; font-size: 11px; color: var(--ff-ink-soft); }
#ui-palette .ff-card .makes img.ff-icon { width: 22px; height: 22px; }
#ui-palette .ff-tabs > button { font-size: 13px; }
/* a good's picture beside an amount or a name */
.ff .ff-good { display: inline-flex; align-items: center; gap: 1px; font-variant-numeric: tabular-nums; font-weight: 700; }
.ff .ff-good.named { gap: 5px; font-weight: 600; }
.ff img.ff-icon, .ff i.ff-icon { width: 22px; height: 22px; object-fit: contain; vertical-align: middle; }
.ff i.ff-icon.missing { display: inline-block; width: 12px; height: 12px; border-radius: 50%; background: var(--ff-plank); margin: 0 4px; }
.ff .ff-chip img.ff-icon { width: 18px; height: 18px; margin: -2px 0; }
.ui-panel .goods { display: inline-flex; flex-wrap: wrap; gap: 4px 8px; justify-content: flex-end; white-space: normal; padding-right: 4px; }
.ui-panel .info-pic { display: flex; justify-content: center; margin: -6px 0 4px; }
.ui-panel .ff-info-pic { width: 120px; height: 120px; object-fit: contain; filter: drop-shadow(0 3px 2px rgb(60 35 15 / 0.35)); }
#ui-palette[hidden], .ui-panel[hidden], #ui-tip[hidden], #ui-box[hidden], #ui-toast[hidden] { display: none; }
/* --ui-top-space: just below the top bar, which wraps onto more lines on narrow screens (set in playerUi.ts) */
.ui-panel {
  position: fixed; width: 290px; max-height: calc(100% - max(60px, var(--ui-top-space, 60px)) - var(--ui-bottom-space, 90px)); overflow: auto; box-sizing: border-box;
}
#ui-info { right: 10px; top: max(60px, var(--ui-top-space, 60px)); }
#ui-info .panel-tabs { gap: 2px; padding-left: 8px; padding-right: 8px; }
#ui-info .panel-tabs > button { padding-left: 7px; padding-right: 7px; font-size: 12px; }
#ui-network {
  left: 10px; top: max(110px, var(--ui-top-space, 110px)); width: min(440px, calc(100% - 20px));
  max-height: calc(100% - max(110px, var(--ui-top-space, 110px)) - var(--ui-bottom-space, 90px));
}
#ui-network.wide { width: min(720px, calc(100% - 20px)); }
#ui-network table.compare { width: 100%; border-collapse: collapse; font-size: 13px; }
#ui-network table.compare th { text-align: right; white-space: nowrap; }
#ui-network table.compare td { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
#ui-network table.compare .l { text-align: left; }
#ui-network table.compare tr[tabindex] { cursor: pointer; }
#ui-network table.compare tr[tabindex]:hover td { background: rgb(227 195 90 / .18); }
#ui-network table.compare tr.on td { background: rgb(227 195 90 / .32); }
#ui-network table.compare td.bad { color: #9c3d22; font-weight: 700; }
.ui-panel .ff-title select { padding: 4px 28px 4px 8px; font-size: 14px; }
.ui-panel .row { margin: 0; }
.ui-panel .actions { display: flex; gap: 6px; margin-top: 12px; flex-wrap: wrap; }
.ui-panel .area-actions { margin: 6px 0 8px; }
.ui-panel .actions button { padding: 7px 11px 8px; font-size: 13px; }
.ui-panel .stepper { display: inline-flex; gap: 6px; align-items: center; }
.ui-panel .stepper button { padding: 2px 8px 3px; }
.ui-panel .stance { padding: 3px 0; }
.ui-panel .stance select { width: 100%; min-width: 0; margin: 3px 0; }
.ui-panel .choice { display: inline-flex; gap: 4px; }
.ui-panel .choice button { padding: 2px 9px 3px; }
.ui-panel .first-taken { margin: 2px 0 4px; }
.ui-panel .first-taken button { padding: 1px 7px 2px; font-size: 12px; }
.ui-panel .good { color: var(--ff-grass-dark); font-weight: 700; }
.ui-panel .warn { color: var(--ff-tile-dark); font-weight: 700; }
.ui-panel .dim { color: var(--ff-ink-soft); }
.ui-panel progress { width: 80px; vertical-align: middle; }
.ui-panel .ff-good.done { color: var(--ff-grass-dark); }
.ui-panel .ff-good.short { color: var(--ff-tile-dark); }
.ui-panel .ff-good.named.amount { gap: 3px; }
.ui-panel .row > .recipe-row { flex: 1; min-width: 0; text-align: right; }
.ui-panel .recipe { display: inline-flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 2px 4px; max-width: 100%; }
.ui-panel .recipe .alts { display: inline-flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 2px 4px; padding: 0 3px; border: 1px dashed var(--ff-plank); border-radius: 6px; max-width: 100%; box-sizing: border-box; }
.ui-panel .recipe .arrow { font-weight: 700; padding: 0 2px; }
.ui-panel .recipe-row.current { border-right: 3px solid var(--ff-grass-dark); padding-right: 5px; }
.ui-panel .recipe-row.off .recipe { opacity: 0.45; }
.ui-panel .recipe-row label.check { display: inline-flex; align-items: center; gap: 2px; justify-content: flex-end; }
.ui-panel .recipe-note { text-align: right; font-size: 11px; line-height: 1.2; }
.ui-panel .upgrade-note { font-size: 12px; line-height: 1.3; margin: 2px 0 0; }
.ui-panel .actions button:disabled { cursor: help; }
.ui-panel table { width: 100%; border-collapse: collapse; }
.ui-panel th { text-align: left; color: var(--ff-ink-soft); font-weight: 600; }
.ui-panel td { padding: 2px 4px 2px 0; white-space: nowrap; }
.ui-panel .ff-chip.flag { padding: 1px 7px; font-size: 12px; }
.ui-panel .ff-chip.flag.available { background: var(--ff-grass-dark); }
.ui-panel .links > div { display: flex; align-items: center; gap: 4px; margin: 2px 0; }
.ui-panel .links button { padding: 2px 7px 3px; }
.ui-panel th.nowrap { white-space: nowrap; }
#ui-network tr.default-line input, #ui-network tr.default-line select { font-style: italic; opacity: .75; }
#ui-network .add-line { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 6px; }
#ui-network .add-line > * { flex: none; }
#ui-network .add-line .line-to { max-width: 88px; }
#ui-network .add-line .line-amount { width: 54px; }
#ui-network .add-line select:not(.line-to) { flex: 1 1 130px; min-width: 0; }
#ui-network .add-line button { padding: 4px 10px 5px; }
#ui-tip { position: fixed; pointer-events: none; z-index: 4; }
#ui-box { position: fixed; pointer-events: none; z-index: 4; border: 2px solid var(--ff-cream); background: rgb(255 246 220 / 0.18); }
#ui-toast { position: fixed; bottom: 76px; left: 50%; transform: translateX(-50%); pointer-events: none; }
`;
