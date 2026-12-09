# Known issues

Found in playtests and not fixed yet. Remove an entry once it is fixed.

## From the 2026-12-09 playtests (depot areas, construction site panels)

1. **Depot can be placed inside a stone outcrop.** `can-build` / `build-spot` accept a grass tile that has a stone deposit (seen at 3330 2590 on seed 3). The site gets built there, but the boulders hide it almost completely. Either forbid buildings on deposit tiles (a deposit is a quarry resource) or clear the rocks off the site.
2. **The green network colour is hard to see over forest.** Of the network colours, the green fill and rim have the least contrast on forest. Swap it for a brighter colour.
3. **"Builder: at work" while materials are missing.** The ui-debug story "Construction site / Trade house, waiting for stone" shows the builder "at work" at 20% with 1/2 stone. Either building with only part of the materials is intended, or the builder line should say it is waiting.
4. **ui-debug placement stories mention a map the gallery does not draw.** The story "Placement / Depot joining a network" describes depot areas on the map, but the gallery shows only the tip and the HUD.
5. **Flaky world-gen tests.** Two tests in `packages/world/src/gen/gen.test.ts` ("chunk detail …", including "matches across chunk borders") can exceed vitest's 5 s timeout when the machine is busy. They pass on a rerun. Speed them up or give them a longer timeout.
6. **`npm run dev -- --port X` ignores the port.** The flags don't reach vite through the workspace script, so the server starts on the next free port. Run `npx vite --port X --strictPort` in `packages/game` instead, or fix the script.
