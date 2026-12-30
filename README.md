# Firstfolk

A settlement-building game inspired by the Settlers series, with its own mechanics: depot logistics, emergent worn paths, supply-driven warfare. Packages keep the internal scope `@game/*`.

## Running it

Needs Node 22.12 or newer.

```sh
npm install
npm run dev        # http://localhost:5173  (?seed=123 or ?code=<seed code> skips the start screen)
```

The game opens on a start screen: New game (a seed code plus map settings), Load game, Settings. A **seed code** such as `45AMW-V943C` packs the seed and the map settings with a check digit, so the same code gives the same world everywhere. **Saves** hold the seed, map settings, the game's state and every command sent. Loading restores the state and checks its hash (a long game loads in under a second); if that fails it replays the commands instead. Settings → Game → "Check saves on load", or `?verify=1`, always replays. They live in the browser's IndexedDB, and Export/Import moves them as `.json` files. Esc in a game cancels what you are doing, or opens the game menu (pause, save, load, settings). Settings → Controls rebinds the keys (saved in the browser, with a warning when two actions share one). The UI uses the "village workshop" style in `packages/game/src/ui/theme.css` (see `art/ui/README.md`).

**Terrain that limits building.** A step of more than `world.cliffStep` (4) height between neighbouring tiles is a cliff: nobody walks it, and no building's pad may touch one. Mountain ground takes only the buildings in `world.build.mountain` (quarry, mines, salt works, prospector's hut). The generator terraces massif cores into cliffs with one or two passes each, raises plateaus behind cliff lines with ramps, cuts deep river gorges with no ford, and keeps plains open. The New Game setting **Terrain** (Gentle, Normal, Rugged) sets how much of this there is; it rides in the seed code's format field, so older codes still read as Normal. Every start is joined to the others over land, has open ground around it, a pass and a mountain about as far as the other starts, and its own hidden iron and salt in the nearest mountain within about 80 tiles' walk. A depot's area leaves out tiles its porters can't walk to; while placing a depot they show darker.

Drag to pan, scroll to zoom. The corner shows the seed code, graphics backend, tick, game date and the state hash. Zoom out past 0.4 for the logistics map (depot areas, networks, porter flows).

What draws each thing is data: `mods/base/assets.json` maps building types, goods, depots, houses and porters to models in `art/models` (or placeholders until the art exists). When the art pipeline's catalog `mods/base/art/assets.json` exists, its assets replace the placeholders for matching ids. In the dev console, `view construction 40`, `view hour 22` and `view season winter` preview construction stages, night and seasons without touching the game.

**Wind, clouds and picture effects.** Cloud shadows, swaying trees and wheat, falling leaves, birds and fireflies (Settings → Graphics → Wind, clouds and birds), and the glow of lights at night, season colours and a light blur in close views (Glow and colours) are looks only: the renderer's overlays `atmosphere` and `picture`. In the dev console, `view weather storm` (clear, cloudy, rain, storm, snow, fog, off) shows a weather at once.

**Weather.** Rain, storms, snow and morning fog, with snowy roofs and thin shore ice in winter (Settings → Graphics → Weather), come and go by season and hour, worked out from the map's seed and the date in `packages/renderer/src/three/weatherCalendar.ts`. Looks only: no state, no hash, no effect on the game. `Renderer.surroundings()` tells the sounds how hard it rains, snows and blows, and counts the lightning.

**Graphics gallery** (dev server only, not in the production build): http://localhost:5173/debug.html draws every building in every construction state, idle and working, every model variant (every type in the production data, the HQ, houses, depots, trade houses and any building the art catalog adds, without a list to keep), the founded HQ, houses and depots, every settler job in each animation clip, porters and caravans walking as in the game, trees by species and growth stage, stumps, stone outcrops and goods piles, all through the game's own renderer. The bar on top sets season and hour, pauses or steps the animations, picks the variant, and toggles labels and the hex grid. Click a thing to open its terrain panel: raise its tile, slope the ground (direction and steps per tile), pin the six neighbours' heights, pick a preset (flat, gentle, steep, ridge, pit…), or tick "level it as the game does" to see the pad World makes. `window.gallery` scripts it (`focus`, `select`, `setTerrain`, `pause`, `step`, `ready`).

**UI gallery** (dev server only, not in the production build): http://localhost:5173/ui-debug.html shows every part of the player UI in its states, Storybook style: HUD, build menu tabs, placement tips and refusals, every building panel tab and status, HQ, depots and their Storage tab (empty, full, narrow), houses, trade houses, the network panel, menus and settings, and the "village workshop" style's parts. Each story runs the real UI in its own frame at a size you pick (or "All states" side by side), on a world the headless settlement scenario plays once (`src/uidebug/worlds.ts`); queries are answered by that world and commands are only logged below the frame. Stories live beside the UI in `*.stories.ts` files that the page finds by itself; a test fails when a UI file under `src/ui` or `src/shell` has none. `window.uiDebug` scripts it (`list`, `open`, `openAll`, `status`).

**Building pads**: when anything is placed, World levels its tile and the six around it to one height (their rounded average) and eases the next ring halfway towards it (`levelPad` in `packages/world/src/pad.ts`). Water and other buildings' pads keep their height.

| Command              | What it does                                       |
| -------------------- | -------------------------------------------------- |
| `npm run dev`        | Dev server with hot reload                         |
| `npm run tool`       | Production chain designer on http://localhost:5174 |
| `npm run build`      | Production build into `packages/game/dist`         |
| `npm run check`      | Typecheck, lint and test: run before every commit  |
| `npm run test:watch` | Tests in watch mode                                |
| `npm run format`     | Format everything with Prettier                    |

## Publishing

The game is published as a Cloudflare Worker with static files only (`wrangler.jsonc`). Every push to `main` runs the checks, builds and publishes (`.github/workflows/deploy.yml`, which lists the two repo secrets it needs); a failed check publishes nothing. The same workflow can be started by hand under Actions on GitHub. The dev-only pages (graphics gallery, UI gallery, determinism check) are not part of the build.

To try the published version locally: `npm run build`, then `npx wrangler@4 dev`.

## Headless runs

`npm run headless -- --seed 3 --script game.txt --ticks 6000` plays a console script without a browser and prints the tick, state hash, tick timing and module stats. `npm run headless -- --help` lists the options. `--reveal` turns hidden deposits off (coal, iron ore and salt known from the start, mines placeable anywhere on a deposit) and `--no-hints` turns the surface hints off; the New Game screen has the same two rules, and saves keep them.

Headless runs start a game exactly as the browser does (`startGame` in `src/sim/saveGame.ts`): `--seed 3` means seed 3 with normal map settings, the same world as `?seed=3` or typing 3 on the New Game screen, and `--code <seed code>` the same world as `?code=`. The report and replay scripts carry the seed code, so a run replays in the browser.

Scripted playtests (`packages/game/src/headless/scenario.ts`) play the game with a bot that reads the map through console queries, so they work on any seed:

```sh
npm run headless -- --scenario settlement --seed 3              # about two years: homes, wood, bread, cloth, a fishing
                                                                # outpost founded by a party, a reach for iron
npm run headless -- --scenario settlement --seed 3 --days 20 --exec requests   # stop on day 20 and look around
npm run headless -- --scenario stress --mod <dir>               # 7×7 busy depot areas, for timing
npm run headless -- --scenario progression --seed 3 --years 3   # one of every building as it unlocks, and the day
                                                                # each opened (tops up planks: tests reach, not balance)
```

A watcher samples every game day and reports findings: buildings stuck in a bad status (stall), requests the network could serve from stock that stay open for days (deadlock), a network losing a quarter of its people (population), the same good on the road both ways (trade) and slow ticks. `--replay <file>` writes the run as a console script that reaches the same state hash with `--script`: that is the determinism check. `--out <file>` writes every daily sample as JSON. Scenarios also take `--code` for other map settings.

## Determinism check

`npm run bench` times each simulation module per tick in stress towns of three sizes (`--scale small|medium|large`); see [docs/perf.md](docs/perf.md) for the numbers and the performance overlay (F3) in game.

`npm run determinism` checks that the same setup gives the same world and play in every JavaScript engine. It computes world fingerprints for a few fixed seeds and map settings in Node (the start: plan and start positions; the 5×5 chunks around the start, generated in full; the state hash after some played ticks), then opens `/determinism.html` on a temporary dev server in each headless browser it finds (Firefox, Chrome, Edge, Chromium; `--browser <path>` picks one), on the main thread and in a worker, and compares. It stops its dev server and browsers when done. Opening http://localhost:5173/determinism.html under `npm run dev` shows the same table in any browser.

The maps are pinned in `packages/game/src/sim/worldFingerprints.json`, and a test fails if they change: every seed code would then give a different world, and old saves would not load. After a deliberate world generation change, run `npm run determinism -- --pin` and commit the file.

## Layout

```
packages/
  sim/       Simulation core: module contract, fixed-tick runner, commands,
             seeded RNG, state hash, layered config, mod ordering. No dependencies.
  world/     Hex grid, 64×64 chunks, typed map layers, the World module.
  time/      Time module: calendar and the "wake me at tick N" scheduler.
  seasons/   Seasons module: which years bring a dry summer (farms bring in less) or a
             hard winter (homes burn more fuel, and keep more at hand). The map's seed
             decides, and it tells only of seasons that have begun. The New Game switch
             "Bad years" turns it off. All numbers are config. Console: `season`;
             `view season dry-summer` shows how it looks.
  population/ Housing and population: pooled settlers per network, houses,
             growth, winter firewood, clothing, migration, porters. Provides Workforce.
             Rising needs (population.homeNeeds): plain homes take a town only so far
             (further from a milestone on: limitsAfter),
             better ones use up cloth, bricks and leather, and fall a level without.
             Builders come from builders' huts first, then the HQ's own
             (population.hqBuilders), then free settlers.
  pathfinding/ Travel profiles (data), cost tables per chunk built from map layers,
             routes and cost fields on the hex map. Knows nothing about goods.
  logistics/ Depots with porter pools, doorstep piles, depot networks, relays
             between depots, stock lines (Keep / Make up to), worn paths and mud.
             A depot past logistics.overflow.atPercent full sends surplus to the
             nearest warehouse (or the HQ) with room. When nobody is in at the
             depot that has goods wanted further on, an idle porter of the next
             depot fetches them (logistics.relayFetch). The player may mark up
             to logistics.firstMax buildings or sites First: porters serve them
             right after food (and their food before other food), and a depot with nobody in it is lent a porter
             for them. A new building keeps its mark until its workers have
             tools. A site can also be put ahead of all but First ones, down to
             the last unit (NetworkService.ahead: the Charter at high
             priority). Goods with spoilDays go
             bad in stores and on doorsteps, oldest first (production.storesSpoil;
             the New Game switch "Food spoils" turns all spoilage off). Provides
             Network.
  roads/     Paved roads: the player picks a depot-to-depot link and the way
             porters have worn in gets paved. Tune it under "roads" in
             mods/base/mod.json; what a paved tile costs to walk is in the
             travel profile there.
  trade/     Trade houses (logistics layer 3): a network imports up to each
             line's Keep (or Make up to, for a hub) from stock other networks
             hold above their Keep; caravans walk goods between trade houses and
             wear the route in. An order grows until a caravan is full, or until
             its first piece has waited `caravan.waitTicks`. Trade links, priorities.
             Other people trade too (`abroad.ts`): a module adds itself to the `partners`
             service with its door, its market and what it does with a load. Caravans take the
             payment there, from above Keep, and bring the goods back on the same trip:
             some loads, until stopped, or an agreement of so many a season at a better
             price (`trade.abroad`). What can't be traded comes home. Console: `partners`,
             `barter`, `agree`, `break-agreement`.
             A trade house (shown as "Trading post") also sends founding parties:
             it gathers goods and settlers, they walk to a tile clear of every
             network and build a trading post there: a small depot, homes, a trade
             house and land of its own (`trade.founding`, depot type `trading-post`,
             `territory.outpostRadius`). With `logistics.connectDepots` that is the
             only way to start a network: every other depot must touch one. Console:
             `can-found`, `found-post`, `recall-party`, `founding-parties`.
  territory/ Territory module: who owns each tile. The HQ and guard towers with a guard
             claim land; everything the player places needs it (reason
             "not-your-land"). Buildings on lost land stop, and fall to ruin after
             `ruinDays`. All numbers are config; the New Game switch "Borders" turns
             it off. Console: `guard-tower`, `guards`, `territory`, `tile-owner`.
  military/  Soldiers module: a barracks turns a free settler and one weapon into a
             soldier; watchtowers with `towerHold` of them claim land through the
             `land` service. Soldiers eat at their post, and after `desertDays`
             hungry days one deserts each dawn, weapon and all. One good can be `armour`:
             soldiers put it on when their post gets some, and fall after
             `armourWounds` more wounds. Opens with the milestone `after` (Hamlet). All numbers are config. Console:
             `barracks`, `watchtower`, `soldiers`, `dismiss-soldier`,
             `remove-post`, `military`. Each soldier has their own hunger, wounds
             and orders (`move-soldiers`, `attack-raiders`, `enter-post`), and
             goes for raiders within `sight` tiles by themselves: to the first
             tile on their way they can reach in time, and as long as the raiders
             are on the player's land. Sent inside wounded, or while raiders are
             out, they rest there until healed and the raiders are gone.
             `stance` sets who goes out of a building: all, healthy or none.
  raiders/   Raiders module: a camp on nobody's land sends bands that rob the least
             guarded depot, while two guard the camp. A band grows with the town's wealth
             times the years since the raiders came (`wealthPerRaider`, never below
             `yearlyGrowth`) and with every raid in a row that paid (up to `maxGrowth`), and wrecks one
             building per `wreckPer` raiders, killing who works there. Raiders who die are missing
             from the next bands: one joins the camp every `recruitDays`. A town below
             Hamlet is spared all that for the first `boldYears`. Beaten, a band drops all it carries: soldiers fill their
             hands (tools first), porters fetch the rest inside a depot's area, and
             elsewhere it is gone in `dropDays`. It also decides the blows in a fight (`blows.ts`).
             A New Game choice (off, year 3 or 4). All numbers are config. Console: `raid`, `raiders`.
  merchant/  Travelling merchant module: from `firstYear` (3) a trader with a donkey
             walks to the headquarters once a season, stays `stayDays` and leaves.
             The seed picks two goods for sale and two they want; they take goods
             worth `pricePercent` (200) of what they give, and bring at most `most` of
             each. The player says how often they want a deal; porters carry both
             ways, and what isn't there when the merchant packs up isn't traded. The
             New Game switch "Travelling merchant" turns it off. All numbers are config
             (`firstYear` 0 = no merchant). Console: `merchant`, `merchant-trade`.
  rivals/    Neighbours module: other people settle on free land on a day the seed
             picks in years `fromYear` to `toYear`. They weigh every place within
             `searchRadius` by what lies in its ground, how it feeds them and how far
             off the player's land it is; the seed only breaks near ties. Their town
             has real buildings, land and digging, but one pile of goods and no
             porters. Short of something, they build what makes it, or put a guard
             tower towards the nearest that nobody owns. They can starve and leave.
             They trade (`barter.ts`): for sale is what they hold beyond their own needs
             (and `extra`), they buy only what they are short of, and `price` falls to
             `fairPrice` the worse they miss it. `wares` says which goods and what each is
             worth. A buyer who came lately makes them work for it (`customerDays`), and
             cloth wears out, so a town that sells grows bigger.
             Once a season they may send a messenger with a demand (`demands.ts`): goods,
             or that the player stops working their land. They ask for what they have less
             than half enough of; if the player has none, for another good each time. A refusal ends trade for a year
             and stands (`refusalIsFinal`; false: paying later takes it back). Refused,
             they make weapons and train one of `onePer` people (`arms.ts`), and from
             `war.fromYear` march for what they asked for (`war.ts`), when they are more
             than those who would defend it: a tower or trading post falls once the ground
             beside it was held for `holdTicks`, a store is robbed. The player's soldiers
             can take their guard towers, and their home: one of `folkPer` people fights
             for it at `folkStrength`. When it falls the town is gone, the soldiers carry
             off what they can, and some of its people (`outlawPer`) join the raiders or
             start a camp. Others may come `othersAfterDays` later at the soonest.
             New Game switch "Neighbours", on in new games, off in older saves. All numbers are config.
             Console: `neighbours`, `neighbours-place`, `neighbours-come`, `neighbours-remove`,
             `neighbours-stock`, `answer-neighbours`, `attack-neighbours`.
  production/ Production module: data-driven goods, buildings and recipes, plus
             stand-ins (instant network, fixed worker pool) for testing it on
             its own. Data format: DATA_FORMAT.md. A building asks for its next
             tool before the one in use breaks, while the network has more than
             production.nextToolReserve to spare (production.nextToolPercent).
  knowledge/ Knowledge module: what each player has found by prospecting (searched
             tiles, mineral finds with a rough size, deep surveys). Gates the mines.
  unlocks/   Unlocks module: building types open the first time the player holds
             their inputs, sees or finds their deposit, or reaches a milestone;
             place commands for locked ones are refused (reason "locked").
  outcome/   Outcome module: days-left warnings for tools, firewood and food, and
             defeat (too few settlers, or the HQ empty a season). Every number is
             config; outcome.defeat=false is the sandbox. Difficulty presets live
             in game/src/sim/difficulty.ts.
  history/   History module: one sample a game day (settlers, porters, buildings by
             status, goods in stock, made and used) for the Statistics window
             (query `daily-stats`). Unhashed: statistics never change a hash.
  resources/ Resources module: gives production the map's resources (deposits that
             run dry, trees to fell, fish stocks per water body, winter ice). How
             much deposits hold is World's `generation.depositPercent` (difficulty
             changes it); a save keeps the size it started with (`startedWith`). A
             source's areaRange says how far a work area may move (`work-area`).
  audio/     Named sounds from a data list (takes, volume, pitch variation), played
             through Web Audio. Knows nothing about the game; never simulation state.
             The game's list is mods/base/sounds.json, its wiring packages/game/src/sound,
             its files are made by audio/tools/make_sounds.py. Workers sound as their
             tools strike, fighters as their blows land, and nature follows what the view shows (`work` and `nature`
             in the list; packages/game/src/sound): never more than is on screen.
             Music (`music`) plays now and then, by hour, season and danger.
  renderer/  Renderer interface and the three.js implementation: terrain with
             worn paths, buildings with construction stages, porters and their
             goods, doorstep piles, seasons, day/night, the logistics map.
  game/      Browser app: sim worker, input, HUD, dev console, headless runner.
  chain-tool/ Developer tool: edits goods, buildings and recipes in mods/*/production.json,
             shows the chains as a graph, flags broken links and loops, calculates ratios.
mods/
  base/      The base game, loaded as a data mod: mod.json (config) and
             production.json (goods, buildings, recipes, ration tiers).
```

## How it fits together

- **The simulation is the game.** It runs headless in a Web Worker at 10 ticks per second and changes only through commands. The same seed, mods and commands give the same state hash on every machine. That gives us replays, tiny saves, regression tests and lockstep multiplayer later.
- **Modules** each own plain-data state, a `tick`, the services they `need` and `provide`, and typed config defaults. They talk through services and events, never by importing each other. Tick order is fixed in `packages/game/src/sim/createGameSim.ts`.
- **Placement rules live in the simulation.** World asks every module's build veto ("can I build here?") in a fixed priority order: ground and slope (World), one thing per tile and depot areas (Logistics), one HQ (Population). Place commands that fail are dropped and listed in the snapshot with a reason code; the UI previews with the same rules through the `can-build` query. `build-spot <kind>` finds the nearest allowed tile, `rejections` lists recent refusals.
- **The renderer** only reads snapshots. three.js is used as a low-level toolkit (instanced meshes filled from typed arrays), behind the `Renderer` interface.
- **Mods**: the base game is a mod. A mod's `config` is layered over each module's defaults in load order. Unknown keys fail loudly.

Design docs: [architecture](https://claude.ai/artifact/4YxnGyk5SLUfFEfTG7NC1V), [logistics](https://claude.ai/artifact/KHXtUTjZ2PRBP8KAAzL8Fb), [production](https://claude.ai/artifact/EGt9wX4dbevpC2wQQTSLes), [map and world](https://claude.ai/artifact/S3vYuMzBiuxw462x2jXaMz), [housing](https://claude.ai/artifact/UJ3Egfarh9LSMMuPcXb18H), [art](https://claude.ai/artifact/AV1hJ2WLaCyDj3VpbgpEqc).
