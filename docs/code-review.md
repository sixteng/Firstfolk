# Code review, December 2026

A review of the whole codebase for duplication, data-driven paths and bugs, done before the cleanup on branch `claude/code-cleanup`. Findings are split by whether fixing them changes the game: **part A** keeps every state hash and replay identical and is being done on the branch; **part B** changes play or the state hash and waits for a decision.

## Part A: fixes that keep hashes and replays identical

### A1. Building kinds take different paths in the UI and renderer

Production buildings, houses, depots, the HQ, trade houses and construction sites are five shapes of data with their own code in every layer:

- `main.ts` `frameOf` turns production buildings, other modules' sites and trade houses into `FrameBuilding`, but houses and depots into their own lists. A busy trade house is sent as `working` with no workers, so the renderer draws a phantom worker at it.
- `ui/placement.ts` `MapIndex` fills one tile map in a fixed order where the last writer wins; the HQ is stored under 7 keys; sites are dropped when their tile is taken. `buildKind`, `placeCommand`, `blueprintRadius` and the build menu's `SPECIAL`/`blueprintId` are each a switch over the same kinds.
- `ui/playerUi.ts` has `SPECIAL_NAMES`, `SPECIAL_HINTS`, `SITE_NOTES` and six panel branches; the HQ's `quarters` house panel code is dead.
- Highlights list every site tile twice and miss network changes when recolouring depot areas.
- The renderer draws HQ, houses, depots and buildings in four copied loops, each with its own art-id fallback (copied again in the gallery and the asset loader); the logistics map draws a house dot on the HQ that the 3D view skips.
- The graphics gallery draws finished houses, depots and the HQ as production buildings; UI stories and theme stories keep their own kind lists.

**Fix:** one building-kind table in the game package (`ui/kinds.ts`): name, hint, site note, place/remove commands, build rule, radius, art id, how it lights and works. `MapIndex`, the build menu, placement, panels, highlights, gallery and stories all read it. The renderer gets one draw path for all buildings.

### A2. Goods, buildings and statuses come from the base mod's files, not from the game's data

The UI imports `mods/base/production.json` and `ui.json` directly, while the simulation merges every loaded mod. A mod's new good or building:

- shows its raw id as its name (player UI, statistics, Storage ledger) and has no group in the ledger;
- gets **no Statistics tab** (`tabsOf` needs `MAKES` from the base file) and no "Makes" on its build card;
- a mod ration tier is missing from the ration selects; mod build-menu categories are ignored;
- gets the "missing" icon, because icons are only looked up under `mods/base/art/icons`;
- is missing from the graphics gallery unless its art is in the manifest.

Status codes are written out four times (`main.ts`, `playerUi.ts`, `statsView.ts`, stories) instead of using `Status` from `@game/production`; a new status shows as a number and drops out of the statistics time chart.

**Fix:** a game catalog (goods with names and groups, building types with names and outputs, ration tiers, statuses, build menu) built from the same mod list the simulation loads, used by every view. A test adds a fake mod with a new good and building and checks it shows in statistics, the ledger, icons, the build menu, the gallery and the UI stories.

### A3. Duplicated code

- UI: `goodName` ×3, `capital` ×2, depot naming ("Headquarters"/"Depot N") ×3, `el()` ×2, `sleep` ×2, Reserved/Available select ×3, porter/caravan + priority steppers ×2, open-network code ×2, build-menu construction ×2, module-snapshot unpacking ×4.
- Simulation: `isInt` ×5, `isObj` ×6, `<col> <row>` and `<id>` console parsing in every module (helpers exist twice already), grow-on-write arrays in logistics and trade, walker movement, rerouting and "hire into a free slot" copied between logistics and trade, hash helpers ×3, goods-map-without-zeros ×6, construction materials record ×2.

**Fix:** shared helpers in `@game/sim` (argument and data checks, console argument parsing) and in the game UI. Only code that runs identically moves; walker code shared by logistics and trade stays until a third user (see CLAUDE.md, "Don't build an engine").

### A4. Smaller bugs with hash-safe fixes

- **Light pools float on slopes.** A building's glow pool sits at the highest ground of its footprint plus a lift, not at the ground under the socket. Fields and doorstep piles use the tile centre's height the same way.
- **World-gen tests flaky.** The drainage test called `expect` millions of times (2 s, now 3 ms); the chunk-border test generated each chunk twice (3.5 s, now 1.7 s). Done.
- **`--scenario stress` failed at once**: it never founded the HQ since headless games start like the browser. Fixed with the new benchmark.
- **Houses under construction are in no list.** The `houses` query and the snapshot's houses only hold finished houses; a placed house shows only as a production site until it is built.
- **"Builder: at work" while materials are missing** (known-issues 3): the site panel says "at work" whenever a builder is claimed, and a builder stays claimed while it waits for goods (B5). The panel can say it is waiting without changing the game.

### A5. Performance (details and numbers in `docs/perf.md`)

- Renderer: every building, plinth and field is rebuilt and re-uploaded every frame (no dirty tracking, no culling, 25 `groundAt` calls per building per frame, path searches for commuting workers before checking they commute); logistics map meshes reset every frame even when it is off; nature model keys walked every frame.
- Simulation (hash-safe parts): `indexOf` lookups on every delivery (`bSite`, `dSite`, `hSite`), `offsetToAxial` allocating in hot distance loops, per-tick arrays and sorts in logistics `assignJobs`, forester `plant` running every build veto over its whole reach every idle tick.
- Worker: a full snapshot every tick, copied to the main thread.

## Part B: changes that alter play or the state hash (need a decision)

| #   | Finding                                                                                                                                                                                                                                                                                                                                      | Proposed fix                                                                                           | Effect                                                                                         |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| B1  | **`add-stock` overfills depots.** `network/addStock` puts the amount in the first depot with no room check (459/400). A full depot then stops taking doorstep goods.                                                                                                                                                                         | Clamp to the depot's free room; the rest goes to other depots of the network with room, or is dropped. | Changes runs that use the cheat (UI gallery world, stress scenario).                           |
| B2  | **Depots overfill in normal play.** Room is checked when a fetch is sent, but the unit only counts as incoming at pickup, so a depot with one free slot can be sent many units. Relays, rerouted carriers and `startStock` don't check room either.                                                                                          | Count a fetch as incoming when it is sent; check room on relays.                                       | Hash change for every game with traffic.                                                       |
| B3  | **A full depot never spills.** An allowed good at a full depot waits at the doorstep instead of going to a depot nearby with room; producers stall with DoorstepFull.                                                                                                                                                                        | Fall back to `storeElsewhere` when the own depot is full.                                              | Hash change; fixes a real stall.                                                               |
| B4  | **House, depot and trade-house sites can't be removed.** `construction/cancel` is handled but never sent; the site holds its tile and builder forever.                                                                                                                                                                                       | Remove commands accept sites and send `construction/cancel`.                                           | New behaviour; old replays unchanged.                                                          |
| B5  | **Builders wait on a starved site holding their settler.**                                                                                                                                                                                                                                                                                   | Release the builder while materials are missing.                                                       | Hash change.                                                                                   |
| B6  | **Late deliveries after a site finishes** go to a building's buffer (dropped) or count toward a house upgrade.                                                                                                                                                                                                                               | Cancel open requests when a site finishes.                                                             | Hash change.                                                                                   |
| B7  | **Two construction stores in production** (`site/built/...` for buildings, `c*` for other modules' sites), ticked in different loops, with costs from two places (`production.json` vs `mod.json siteCosts`, with different fallbacks: a site cost without `ticks` is ignored). Each owner module also keeps its own `bSite/bCol/bRow` copy. | One construction store for every kind, costs from one place.                                           | State layout and tick order change: hash change. Biggest unification step.                     |
| B8  | **Placing ignores a failed door.** `world.occupy` returns -1 after levelling and clearing, callers place anyway.                                                                                                                                                                                                                             | Veto the tile when no door fits.                                                                       | Hash change where it happens.                                                                  |
| B9  | **Population keeps removed sites forever** (hashed, sorted every refresh); `removeHouse` doesn't recount capacity.                                                                                                                                                                                                                           | Drop removed sites; recount.                                                                           | Hash change.                                                                                   |
| B10 | **Three index spaces for goods** (logistics and trade intern by first use, production by data order).                                                                                                                                                                                                                                        | One order from the data.                                                                               | Hash change.                                                                                   |
| B11 | **Simulation hot spots that change order or state**: logistics `assignJobs` sorts and scans; forester planting calls every build veto per tile; wear decay rescans whole chunks.                                                                                                                                                             | Faster equivalents; some keep the hash, some change tie-breaking.                                      | Each checked against the determinism test; any that changes the hash is listed before landing. |
| B12 | **Buildings on stone outcrops** (known-issues 1): `can-build` accepts a grass tile with a stone deposit, and the boulders hide the site.                                                                                                                                                                                                     | Veto deposit tiles for everything but quarries, or clear the rocks off a site.                         | Hash change: a new veto.                                                                       |

### Part B status (Emuel chose: B1–B6, B8, B9 now; B7 and B10 later)

- **B1** fixed (8cc2d42): add-stock fills depots up to their room.
- **B2** fixed (d4a751c): a fetch counts as incoming when it is sent; turned-back carriers and the start stock respect room. Relays still don't check the middle depot's room (units only pass through).
- **B3** fixed (dc1a822): a full depot sends doorstep goods to a neighbour with room.
- **B4** fixed (343a306): `construction/remove` (console `remove-site`, Remove on the site panel).
- **B5** fixed (334d02a): builders go back to work while a site waits for goods.
- **B6** not reproduced. A site finishes only when every unit it asked for has arrived, so no request is left open. Instrumenting a two-year settlement game and the whole test suite found no late deliveries. No change made.
- **B8** already covered: the footprint veto's `no-door` check uses the same door rule as `occupy`, and every caller runs `permitBuild` first. A test now packs a generated map with buildings and checks that each gets a door ("only permit tiles where a door fits" in world build.test.ts).
- **B9** fixed (ca77710): population drops site records nobody works at, and recounts homes when a house is removed.
- **B7, B10**: follow-up.
- **B11**: the hash-safe part is done (relay path cache, see docs/perf.md).
- **B12**: open.
