# Production chain tool

A developer and modding tool for designing production chains. It is not part of the game: it edits the data files the game loads.

```sh
npm run tool    # http://localhost:5174
```

- **Data**: each mod's `mods/<id>/production.json` (goods, buildings, recipes, ration tiers). Pick the mod to edit in the toolbar. Entries from mods it depends on show too; editing one copies it into the edited mod as an override. Save writes the file, formatted with the repo's Prettier config.
- **Graph**: goods (rounded, coloured by group) and recipes (boxes) flow left to right. Click to select and highlight its chain, tick "Focus selection" to hide everything else. Drag from a node's right-hand handle onto another node to connect: good → recipe adds an input, recipe → good adds an output. Dashed edges are less preferred input alternatives, dotted ones are byproducts, blue ones close a loop. The number on a recipe is its chain steps: buildings in a row, extraction counting as 1.
- **Problems**: the production module's own checks (the game refuses data with errors) plus a list of loops: goods nothing makes or uses, missing goods and buildings, loops with no way in, and chains longer than the cap (`config.production.maxChainSteps`, 4).
- **Ratios**: how many buildings a target rate needs, with ration tier and extra-workplace extensions, choosing the recipe and input alternative at each step.

Shortcuts: Ctrl+S save, Ctrl+Z / Ctrl+Y undo and redo, Esc clears the selection.

The dev server's `/api/mods` endpoints (in `server/modFiles.js`) are the whole backend. The file format belongs to `@game/production` (`packages/production/DATA_FORMAT.md`); the tool uses its parser, serializer, merge and validator.
