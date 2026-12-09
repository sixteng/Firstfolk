# Working in this repo

TypeScript monorepo (npm workspaces). See README.md for layout and commands. Run `npm run check` before committing.

## Determinism rules (simulation code)

Applies to `packages/sim`, `packages/world`, `packages/time`, `packages/production`, `packages/resources`, every future game module, and mod scripts. ESLint enforces most of it.

1. Tile coordinates, quantities and timers are integers.
2. Floats only with `+ - * /` and `Math.sqrt`. No `Math.sin/cos/exp/pow/log…`, no `**`. Use lookup tables.
3. No `Math.random`, `Date`, `performance`, `setTimeout`. Use `ctx.rng` and `ctx.tick`.
4. Explicit iteration order: sorted ids or arrays. No `for…in`; sort `Map`/`Set` keys before anything that affects state or the hash.
5. Every bit of state that affects the game goes into the module's `hash()`.

The determinism test in `packages/game/src/sim/createGameSim.test.ts` must stay green.

## Module rules

- A module = plain-data state (prefer typed arrays, one per field) + `tick(state, ctx)` + `needs`/`provides` services + typed config `defaults`. Use `defineModule`.
- Modules never import each other's code. They reach each other through services (`ctx.service`) and events (`ctx.emit`, `on`). Add a service or event by augmenting `Services` / `SimEvents` in `declare module '@game/sim'`.
- Map data lives in typed layers (`LayerRegistry`). Each layer has one owning module that holds the writer; everyone else reads.
- The UI and renderer never touch simulation state. They send commands and read snapshots.
- Only `@game/renderer` imports three.js.

## Don't build an engine

- No ECS framework.
- An interface is only as wide as one real caller needs today.
- Make something generic only once a second user exists.
- Add a mod hook only when a real mod needs it: each one is an API we must keep stable.
- Don't create packages for modules nobody is building yet.

## Naming

The game is called **Firstfolk**. Use that name in anything a player or reader sees. Keep the `@game/*` package scope and the folder names as they are.

## Playtesting

Playtest in Firefox through the `firefox-devtools` MCP server (`.mcp.json`), so Emuel can watch live on screen. Start `npm run dev`, open the game in Firefox, and drive it through the dev console (see README.md).
