# Firstfolk UI style: "village workshop"

Warm parchment panels framed in dark timber, wooden plank buttons, thatch gold for the main action, meadow green to confirm, roof-tile red to destroy. It matches the soft low-poly, weathered 3D look: the same palette (`art/palette.json`), a faint grain like the 3D shader's, chunky rounded shapes. Player colours stay reserved for players and never appear in the UI chrome.

- **The style:** `packages/game/src/ui/theme.css` (one file, CSS variables + classes, no dependencies).
- **Reference images:** `art/reference/ui/ui-ingame.png`, `ui-menu.png`, `ui-components.png`, rendered from `art/ui/styleguide.html` by `node art/tools/ui_shots.mjs` (Playwright + Chrome). Re-render after every change to `theme.css`.

## Applying it

1. Import the file once in the game's entry: `import './ui/theme.css';` (Vite bundles it).
2. Either put `class="ff"` on `<body>` (or a UI root), which styles plain `button`, `input`, `select`, `textarea`, `label`, `progress`, `h1`, `h3`, `hr` and `.row` inside it, or use the classes directly:

| class                        | use                                                                                                                                                                                       |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.ff-panel` + `.ff-title`    | a window: parchment body, timber title bar (put a `button.close` in the title)                                                                                                            |
| `.ff-btn` / `button`         | wooden button; modifiers `primary` (main action), `good`, `danger`, `quiet` (secondary inside panels), `active` or `aria-pressed="true"` (selected tool), `big`, `small`, `icon`, `close` |
| `.ff-input` / inputs         | parchment inset fields; checkbox, radio, range and select are styled too                                                                                                                  |
| `.ff-tabs`                   | tab row above a panel; mark the current tab `aria-selected="true"`                                                                                                                        |
| `.ff-bar`                    | dark timber strip for the build bar and the top resource bar                                                                                                                              |
| `.ff-chip`                   | a good or counter: `<span class="ff-chip"><i style="--good: #c08a55"></i>Planks 18</span>`; take `--good` from the good's palette colour                                                  |
| `.ff-row`                    | label/value row in info panels                                                                                                                                                            |
| `.ff-tip` (`ok` / `bad`)     | tooltip, placement check                                                                                                                                                                  |
| `.ff-toast` (`good` / `bad`) | notification note                                                                                                                                                                         |

## Fonts

The stack asks for Fredoka (titles) and Nunito (text), both free (OFL), and falls back to Trebuchet MS / system UI. Bundling them (for example `@fontsource/fredoka`, `@fontsource/nunito`) would make the look the same on every machine; not done yet.

## Next

Goods icons for `.ff-chip` and the build bar, rendered from the goods and building models, will replace the coloured dots and emoji.
