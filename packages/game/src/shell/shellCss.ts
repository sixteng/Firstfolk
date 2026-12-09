/** A faint hex grid for the title screen, as an SVG tile. */
const HEX_TILE =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='56' height='97' viewBox='0 0 56 97'%3E" +
  "%3Cpath d='M28 0 56 16v32L28 64 0 48V16zM28 64v33M0 48l-28 16M56 48l28 16' fill='none' stroke='%23c49a3c' stroke-opacity='.07' stroke-width='1.2'/%3E%3C/svg%3E\")";

export const SHELL_CSS = `
#shell {
  position: fixed; inset: 0; z-index: 20; display: flex; align-items: center; justify-content: center;
  font: 14px/1.45 system-ui, sans-serif; color: #ece6da;
}
#shell[hidden], #shell-toast[hidden], #shell-menu-button[hidden], #shell [hidden] { display: none; }
#shell.title {
  background:
    radial-gradient(ellipse at 50% 38%, rgb(196 154 60 / 0.16), transparent 60%),
    ${HEX_TILE},
    linear-gradient(180deg, #1b2a2f 0%, #151d22 55%, #0f1417 100%);
}
#shell.in-game { background: rgb(8 11 14 / 0.55); backdrop-filter: blur(3px); }
.shell-card {
  width: min(460px, calc(100% - 32px)); max-height: calc(100% - 48px); overflow: auto;
  padding: 22px 26px; border-radius: 12px; box-sizing: border-box;
  background: rgb(22 28 33 / 0.92); border: 1px solid rgb(196 154 60 / 0.35);
  box-shadow: 0 18px 60px rgb(0 0 0 / 0.5);
}
.shell-card.view-start { background: transparent; border-color: transparent; box-shadow: none; width: min(360px, calc(100% - 32px)); }
.shell-card.view-load, .shell-card.view-settings { width: min(560px, calc(100% - 32px)); }
.shell-title { text-align: center; margin-bottom: 26px; }
.shell-title h1 {
  margin: 0; font: 600 64px/1 Georgia, 'Iowan Old Style', 'Palatino Linotype', serif; letter-spacing: 0.04em;
  color: #e9cf8e; text-shadow: 0 2px 0 #6b4f17, 0 6px 24px rgb(0 0 0 / 0.6);
}
.shell-title p { margin: 10px 0 0; color: #a9b4ba; letter-spacing: 0.25em; text-transform: uppercase; font-size: 12px; }
.shell-title.small { margin-bottom: 18px; }
.shell-title.small h1 { font-size: 38px; }
.shell-buttons { display: flex; flex-direction: column; gap: 10px; }
.shell-buttons button { padding: 11px 16px; font-size: 16px; }
.shell-foot { margin-top: 22px; text-align: center; color: #7d8894; font-size: 12px; }
#shell button {
  font: inherit; color: #ece6da; background: #34414c; border: 1px solid #56636f;
  border-radius: 6px; padding: 7px 14px; cursor: pointer;
}
#shell button:hover:not(:disabled) { background: #435362; border-color: #6f7f8c; }
#shell button:focus-visible, #shell input:focus-visible, #shell select:focus-visible { outline: 2px solid #e9cf8e; outline-offset: 1px; }
#shell button.primary { background: #8a6d2c; border-color: #c49a3c; color: #fff8e8; }
#shell button.primary:hover { background: #a07f35; }
#shell button.ghost { background: transparent; }
#shell button.danger { background: #6b2f2a; border-color: #a04a40; }
#shell button.small { padding: 4px 10px; font-size: 13px; }
.shell-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
.shell-head h2 { margin: 0; font: 600 24px Georgia, 'Palatino Linotype', serif; color: #e9cf8e; }
#shell h3 { margin: 18px 0 8px; font-size: 12px; letter-spacing: 0.15em; text-transform: uppercase; color: #9aa6b2; }
#shell input, #shell select {
  font: inherit; color: #ece6da; background: #1b2329; border: 1px solid #56636f; border-radius: 6px; padding: 7px 9px;
}
#shell input.code { flex: 1; min-width: 0; font: 600 20px ui-monospace, monospace; letter-spacing: 0.12em; text-align: center; }
#shell input.name { flex: 1; min-width: 0; }
#shell input.bad { border-color: #d0574b; color: #ffb4ab; }
.field-label { display: block; margin-bottom: 6px; color: #9aa6b2; }
.code-row { display: flex; gap: 8px; }
.note { color: #8d99a4; font-size: 12.5px; margin-top: 6px; }
.note.bad { color: #ff8a80; }
.note.center { text-align: center; margin: 0 0 12px; }
.shell-form { display: grid; grid-template-columns: 140px 1fr; gap: 9px 14px; align-items: center; }
.shell-form label { color: #c3ccd3; }
.shell-form .slider { display: flex; gap: 10px; align-items: center; }
.shell-form .slider input { flex: 1; padding: 0; }
.shell-form .value { width: 32px; text-align: right; color: #9aa6b2; }
.shell-actions { display: flex; justify-content: space-between; gap: 10px; margin-top: 20px; }
.shell-actions button.primary { min-width: 140px; }
.tabs { display: flex; gap: 6px; margin-bottom: 16px; }
#shell .tabs button.active { background: #4b3c1c; border-color: #c49a3c; }
.save-list { display: flex; flex-direction: column; gap: 8px; max-height: 52vh; overflow: auto; }
.save-row {
  display: flex; gap: 12px; align-items: center; padding: 8px; border-radius: 8px;
  background: rgb(255 255 255 / 0.04); border: 1px solid transparent;
}
.save-list.compact .save-row { cursor: pointer; }
.save-row:hover { border-color: rgb(196 154 60 / 0.35); }
.save-row.picked { border-color: #c49a3c; background: rgb(196 154 60 / 0.12); }
.save-row img, .save-row .thumb { width: 96px; height: 60px; object-fit: cover; border-radius: 5px; background: #2a343c; flex: none; }
.save-info { flex: 1; min-width: 0; }
.save-name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.save-info .note { margin-top: 2px; }
.save-buttons { display: flex; flex-direction: column; gap: 4px; }
table.keys { width: 100%; border-collapse: collapse; }
table.keys td { padding: 5px 6px; border-bottom: 1px solid rgb(255 255 255 / 0.06); color: #c3ccd3; }
table.keys td:first-child { width: 120px; }
kbd {
  display: inline-block; padding: 1px 7px; border-radius: 4px; border: 1px solid #6f7f8c;
  border-bottom-width: 2px; background: #2a343c; font: 12px ui-monospace, monospace; color: #ece6da;
}
#shell progress { width: 100%; height: 10px; accent-color: #c49a3c; }
#shell-toast {
  position: fixed; bottom: 22px; left: 50%; transform: translateX(-50%); z-index: 30;
  padding: 8px 14px; border-radius: 6px; background: rgb(28 52 34 / 0.95); color: #e8f5e9;
  font: 13px system-ui, sans-serif; pointer-events: none;
}
#shell-toast.bad { background: rgb(120 30 25 / 0.95); }
#shell-menu-button {
  position: fixed; top: 8px; right: 10px; z-index: 5; width: 36px; height: 32px;
  font: 18px system-ui, sans-serif; color: #f2f2f2; background: rgb(0 0 0 / 0.6);
  border: 1px solid #56636f; border-radius: 6px; cursor: pointer;
}
#shell-menu-button:hover { background: rgb(40 50 60 / 0.8); }
`;
