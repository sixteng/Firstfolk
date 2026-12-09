/// Layout for the game shell. The look (panels, buttons, inputs) comes from the
/// "village workshop" style in ui/theme.css; this only places things.

/** A faint hex grid for the title screen, in thatch gold, as an SVG tile. */
const HEX_TILE =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='56' height='97' viewBox='0 0 56 97'%3E" +
  "%3Cpath d='M28 0 56 16v32L28 64 0 48V16zM28 64v33M0 48l-28 16M56 48l28 16' fill='none' stroke='%23e3c35a' stroke-opacity='.10' stroke-width='1.4'/%3E%3C/svg%3E\")";

export const SHELL_CSS = `
#shell {
  position: fixed; inset: 0; z-index: 20; display: flex; align-items: center; justify-content: center;
  font: 14px/1.45 var(--ff-font); color: var(--ff-ink);
}
#shell[hidden], #shell-toast[hidden], #shell-menu-button[hidden], #shell [hidden] { display: none; }
/* Title screen: a meadow at dusk, under a hex grid. */
#shell.title {
  background:
    radial-gradient(ellipse at 50% 30%, rgb(255 207 115 / 0.22), transparent 55%),
    radial-gradient(ellipse at 50% 120%, rgb(20 14 8 / 0.7), transparent 60%),
    ${HEX_TILE},
    var(--ff-grain),
    linear-gradient(180deg, #4e6a3a 0%, #3d5a2e 45%, #2c4422 80%, #213419 100%);
}
#shell.in-game { background: rgb(30 20 10 / 0.45); backdrop-filter: blur(3px); }
.shell-column { display: flex; flex-direction: column; width: min(480px, calc(100% - 32px)); max-height: calc(100% - 48px); }
.shell-column:has(.view-load), .shell-column:has(.view-settings) { width: min(580px, calc(100% - 32px)); }
.shell-tabs:empty { display: none; }
.shell-card { overflow: auto; box-sizing: border-box; }
.shell-card.ff-panel { padding: 14px 20px 18px; }
.shell-title { text-align: center; margin-bottom: 26px; }
#shell .shell-title h1 { font-size: 72px; margin: 0; }
.shell-title p {
  margin: 10px 0 0; color: var(--ff-cream); opacity: 0.85; letter-spacing: 0.3em; text-transform: uppercase;
  font: 700 13px var(--ff-font); text-shadow: 0 1px 0 rgb(0 0 0 / 0.5);
}
#shell .shell-title.small h1 { font-size: 48px; }
.shell-buttons { display: flex; flex-direction: column; align-items: center; gap: 12px; }
.shell-buttons button { width: 260px; }
.shell-foot {
  margin-top: 24px; text-align: center; color: var(--ff-cream); opacity: 0.75; font-size: 12.5px;
  text-shadow: 0 1px 0 rgb(0 0 0 / 0.5);
}
#shell input.code { flex: 1; min-width: 0; font: 800 21px var(--ff-font); letter-spacing: 0.14em; text-align: center; }
#shell input.name { flex: 1; min-width: 0; }
#shell input.bad { border-color: var(--ff-tile); color: var(--ff-tile-dark); }
.field-label { margin-bottom: 6px; color: var(--ff-ink-soft); }
.code-row { display: flex; gap: 8px; align-items: center; }
.note { color: var(--ff-ink-soft); font-size: 12.5px; margin-top: 6px; }
.note.bad { color: var(--ff-tile-dark); }
.note.center { text-align: center; margin: 0 0 12px; color: var(--ff-cream); text-shadow: 0 1px 0 rgb(0 0 0 / 0.5); }
.shell-form { display: grid; grid-template-columns: 150px 1fr; gap: 9px 14px; align-items: center; }
.shell-form .slider { display: flex; gap: 10px; align-items: center; }
.shell-form .slider input { flex: 1; }
.shell-form .value { width: 32px; text-align: right; color: var(--ff-ink-soft); font-weight: 700; }
.shell-actions { display: flex; justify-content: space-between; gap: 10px; margin-top: 18px; }
.shell-actions button.primary { min-width: 140px; }
.save-list { display: flex; flex-direction: column; gap: 8px; max-height: 52vh; overflow: auto; padding: 2px; }
.save-row {
  display: flex; gap: 12px; align-items: center; padding: 8px; border-radius: var(--ff-radius-sm);
  background: rgb(255 255 255 / 0.35); border: 2px solid rgb(148 104 61 / 0.35);
}
.save-list.compact .save-row { cursor: pointer; }
.save-row:hover { border-color: var(--ff-plank-dark); }
.save-row.picked { border-color: var(--ff-thatch); background: rgb(227 195 90 / 0.25); }
.save-row img, .save-row .thumb {
  width: 104px; height: 64px; object-fit: cover; border-radius: 5px; flex: none;
  border: 2px solid var(--ff-timber); background: var(--ff-parchment-shade);
}
.save-info { flex: 1; min-width: 0; }
.save-name { font-weight: 800; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.save-info .note { margin-top: 1px; }
.save-buttons { display: flex; flex-direction: column; gap: 5px; }
table.keys { width: 100%; border-collapse: collapse; }
table.keys td { padding: 5px 6px; border-bottom: 1px dashed rgb(148 104 61 / 0.35); }
table.keys td:first-child { width: 130px; }
table.keys button.key { min-width: 96px; font-family: ui-monospace, Consolas, monospace; }
table.keys tr.conflict button.key { border-color: var(--ff-tile); }
.clash { color: var(--ff-tile-dark); font-weight: 700; }
div.clash { font-size: 12.5px; margin-top: 2px; }
.shell-actions.left { justify-content: flex-start; margin-top: 8px; }
kbd {
  display: inline-block; padding: 2px 8px; border-radius: 5px; border: 2px solid var(--ff-timber);
  border-bottom-width: 3px; background: linear-gradient(#fbf3df, var(--ff-parchment-shade));
  font: 700 12px var(--ff-font); color: var(--ff-ink);
}
.view-loading { width: 360px; align-self: center; }
#shell-toast { position: fixed; bottom: 96px; left: 50%; transform: translateX(-50%); z-index: 30; pointer-events: none; }
#shell-menu-button { position: fixed; top: 8px; right: 10px; z-index: 5; width: 40px; height: 40px; font-size: 18px; }
`;
