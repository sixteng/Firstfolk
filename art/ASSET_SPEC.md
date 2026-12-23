# Asset spec (art director's checklist)

Every game asset follows these rules. `art/tools/build.py` enforces the ones marked **[checked]**; the art director reviews the rest from the review sheet. Style decisions live in the design doc: https://claude.ai/artifact/AV1hJ2WLaCyDj3VpbgpEqc

## How an asset is made

1. One Python file per asset under `art/assets/<group>/<id>.py` with a `META` dict and a `build(a)` function. Copy `art/assets/buildings/woodcutter.py`, the reference building.
2. Draw with the kit (`art/tools/kit.py`): `a.p.box / cyl / sphere / limb / prism` and the building parts (`timber_walls`, `plank_walls`, `stone_socle`, `gable_roof`, `gable_end`, `window`, `banner`, `construction_site`, goods like `log_x`, `sack`, `stone_block`).
3. Build, check and render a review sheet:
   ```sh
   python -m venv .venv && .venv/bin/pip install -r art/tools/requirements.txt
   .venv/bin/python art/tools/build.py woodcutter     # one asset
   .venv/bin/python art/tools/build.py                # everything
   ```
   Output: `mods/base/art/models/<id>/v<k>.glb`, `mods/base/art/assets.json`, `mods/base/art/palette.json`, and the reference image `art/reference/<id>.jpg` (see below).
4. Shared helpers that more than one asset needs go in `art/tools/parts/<theme>.py`. Only the art director edits `kit.py` and the palette, so parallel workers don't collide. Ask for a palette entry instead of inventing a colour.

## META

| key | meaning |
| --- | --- |
| `id` | Asset id. Buildings and goods use the ids in `mods/base/production.json`. Levels are separate ids: `house-0`, `house-1`, `depot-0`. |
| `kind` | `building`, `settler`, `good`, `nature`, `terrain`, `prop` |
| `size` | Buildings: `small`, `medium`, `large` |
| `variants` | Number of seeded variants **[checked: buildings and nature ≥ 4, props ≥ 2]** |
| `seasons` | Optional, vegetation only: e.g. `["summer", "autumn", "winter"]` makes `v<k>_<season>.glb` |
| `name` | Display name |
| `no_windows`, `no_stock` | Opt out of those building checks when it is intended |
| `whole` | Buildings nobody builds (raider camps): every part at stage 5. Skips the construction stages, site parts and player-colour checks, and the stages row in the picture |

Anything else in META is copied into `assets.json` (for example a good's `stack` layout or a tree's `growthStage`).

## Style rules

- **Palette only.** Colours come from `kit.C[...]` (and `mix`/`mul` of palette colours). **[checked: no hex literals or `lin()` in asset files]**
- **Soft low-poly, weathered.** Organic shapes smooth, buildings and rocks flat with small bevels. Chunky proportions. Keep `WEATHER` on; don't fight it.
- **Settlers 2 nostalgia, modern twist, not a copy**, and visibly different from Pioneers of Pagonia: cosy, warm, hand-built, slightly crooked.
- **Readable from the game camera** (about 40 to 50 degrees down, front = towards the camera). The building's job must read from its silhouette and one prop: a saw blade, a mill sail, a kiln dome. The front shows the door; put scaffolding walkways on the back and sides.
- **Player colour only** on banners, signs, hats and trims. Any part painted with `C["p_*"]` or drawn with `p.player = True` gets `_PLAYER` = 1. **[checked: buildings have some]**
- **Goods own their hue families** (logs = bark/end-grain browns, stone = grey, bricks = brick red, cloth = teal...). Never use a good's hue on buildings in a way that could read as stock.
- **Don't bake stock.** Goods piles come from sockets; the game stacks real goods there. Decorative clutter (barrel, bench, stump) is fine.
- **Seasons:** buildings are season-agnostic: the game's shader adds snow on up-facing surfaces. Only vegetation has seasonal meshes.

## Scale and orientation

- Model in kit metres, Blender axes: x right, y back, z up. The front (door) faces -y. A settler is about 1.0 m tall.
- `build.py` scales by 0.5 to world units: **1 unit = one hex outer radius = 2 m**. In glTF: y up, front faces +z.
- Origin at the footprint centre, on the ground. Nothing below -0.06 units. **[checked]**
- Reach from the centre (finished + construction site): small 1.5, medium 2.1, large 2.9 units. **[checked]**

## Triangle budgets [checked]

Whole mesh including construction-site parts: small 8,000, medium 12,000, large 18,000, settler 1,600, good 400, nature 1,500, prop 1,200, terrain 3,000. The finished woodcutter's hut is about 4,400.

## Construction stages (buildings) [checked]

Set `a.p.stage` before drawing each part. The part appears when progress reaches it:

| stage | what appears |
| --- | --- |
| 0 | stakes and string, first material piles (from `construction_site`) |
| 1 | foundation / plinth, doorstep |
| 2 | frame: posts, beams, braces; scaffolding goes up |
| 3 | walls, infill, gables, door, windows |
| 4 to 4.9 | roof, from the eaves up (`gable_roof` does the courses); chimney about 4.5 |
| 5 | finishing: lean-tos, props, banner. Scaffolding, stakes and piles are gone |

`a.p.until` makes a part disappear (construction site only). Call `kit.construction_site(p, w, d, z0, hgt)` (or your own site parts with `p.stage`/`p.until` set). The check wants stages spanning 0/1 to 5 with at least 4 whole stages, some `_UNTIL` parts, and no part that is never visible.

## Variants [checked: no two identical]

- 4 to 8 per building (6 is the default), picked in game by a deterministic hash of the tile.
- Cycle the **discrete** looks over the variant index so any set shows the spread (walls: timber/plank/stone; roof: thatch/tile; chimney; lean-to). Take **continuous** sizes from `a.rng`. Odd variants may set `a.mirror = True`.
- Each variant also gets its own weathering noise automatically.
- The silhouette and the job prop stay the same across variants: a player must recognise a sawmill in every variant.

## Sockets [checked for buildings and settlers]

Call `a.socket(name, (x, y, z), yaw)` in kit metres. Exported as empty nodes and listed in `assets.json`.

| socket | where |
| --- | --- |
| `door` | the doorstep, where settlers go in and out **[required]** |
| `entry` | where the worn path meets the building, about 1 m in front of the door **[required]** |
| `in_<n>`, `out_<n>` | input and output goods piles **[at least one, unless `no_stock`]** |
| `work_<n>` | where a worker stands to work outside (chopping block, saw horse) |
| `smoke_<n>` | top of a chimney, vent or clamp: smoke rises from here while the building works (houses: while someone is home). Yaw unused. |
| `glow_<n>` | in front of a fire (oven mouth, forge, furnace throat), on the ground: the centre of the fake light pool. |
| `spark_<n>` | where sparks fly from (anvil, tap hole, forge). Smithies and furnaces only. |
| `hub_<n>` | the axle of a moving part tagged `_MOVE = n+1`; the socket's facing (+Z after yaw) is the axis or the direction of travel. |
| `carry`, `hat`, `tool` | settler: the carried good, the hat, the tool in hand (`carry` required) |
| `back` | settler, in `vat.json` only (per clip row, not a node in the glb): between the shoulder blades, following the torso, not the head. For slung things such as `shield-round`, whose painted face points backwards. A job names it with `"back"`. |

A job in `mods/base/assets.json` (`jobs`) names its props (`hat`, `tool`, `back`) and its clips from `vat.json`:

| field | clip |
| --- | --- |
| `work` | while working or on duty (loops) |
| `fight` | while fighting (loops; without it, `work`) |
| `hit` | struck but still standing: play once, then back to `fight` |
| `fall` | killed: play once and stay on the last frame, which is the body lying on the ground |

Clips with `"loop": false` in `vat.json` (`hit`, `fall`) end on their last row: clamp there, don't blend back to the first. `attack`, `hit` and `fall` all start from the same guard stance. Weapons (`tool-spear`, `tool-club`) have their business end at -z of the grip, so one `attack` clip serves both.

## Custom vertex attributes (written by the kit, used by the game's shader)

| attribute | meaning |
| --- | --- |
| `_STAGE` | construction progress at which the vertex appears |
| `_UNTIL` | progress at which it disappears (99 = never) |
| `_PLAYER` | 1 = tint with the player colour |
| `_EMIT` | 1 = glows at night (window glass; draw it through `a.wnd`) |
| `_WEAR` | 0..1 exposure to age weathering (ground grime, roof moss) |
| `_FIRE` | 0..1 live fire: flickers warm while the building works, brightest at night (oven mouth, forge bed, furnace throat, firebox). Draw it through `a.fire`. |
| `_MOVE` | 0 = still; n = moves with socket `hub_<n-1>` while the building works. The asset's `effects` says how. |

## Life effects (batch 4, "alive")

A working building should look worked. The asset carries only markers; the renderer draws the effects cheaply for thousands of buildings (no real lights, no per-building particle systems):

- **Fire** (`_FIRE` faces + a `glow_<n>` socket): the renderer flickers the faces and lays a soft additive light pool on the ground and nearby walls, stronger at night. Every visible fire has a glow socket. **[checked]**
- **Smoke** (`smoke_<n>`): instanced low-poly puffs that rise, drift with the wind, grow and fade. Houses smoke thinly when someone is home; workshops while working.
- **Sparks** (`spark_<n>`): tiny bright bursts, only up close.
- **Moving parts** (`_MOVE` + `hub_<n>`): water wheels and sails turn, bellows and stamps pump.
- Each module sets `effects` in its `META` (written to `assets.json`), e.g.
  `{"smoke_0": {"kind": "hearth", "rate": 1.0}, "glow_0": {"radius": 1.2}, "hub_0": {"motion": "spin", "speed": 0.4}}`.
  Smoke kinds: `hearth` (light grey, thin), `soot` (dark, thick: smelter, charcoal, kiln), `steam` (white, quick to fade: brewery, salt works, dye vats). Motions: `spin` (turns about the hub axis, speed in turns per second), `pump` (moves along the hub axis and back, `amount` in kit metres, `speed` in cycles per second). `windward` (a mill's cap: the part turns about the model's vertical axis through the origin so it always faces the same world wind direction, the way it faces at turn 0, whatever the building's turn; put its hub on that axis). A spin can carry `"windward": true` too: it spins in the windward part's frame (a mill's sails). A windward flag can carry `"sway"` (radians, up to 0.62): it swings about its hub in the wind, working or not. The turns picture shows windward parts as the game does. Optional `"axis": "up"` makes the axis vertical (sockets only carry yaw, so without it the axis is the socket facing), and optional `"phase"` (0..1) offsets the cycle, e.g. stamps that fall in turn.
- Keep it subtle: one chimney smokes, not three. Effects never hide the job prop or the door.
- Reference: build.py adds `art/reference/extra/<id>-alive.jpg`, a night render of variant 0 with fires lit and markers where smoke, sparks and hubs are.

## Reference images (required, Emuel's rule)

Every asset has an up-to-date reference image, so everything can be verified from pictures.

- `build.py` renders `art/reference/<id>.jpg` from the exact meshes it exports: finished variants in the back row, and for buildings variant 0 at stages 0, 1, 2, 3, 4.45 and 5 in front. Vegetation adds its seasons.
- `art/reference/index.json` records the mesh hash each image shows. When the meshes change, the image is re-rendered; with `--no-render` a changed asset **fails** as out of date. **[checked]**
- `art/reference/README.md` is a generated gallery of every image (GitHub shows it as a page).
- Images are also copied to the shared project folder `/mnt/project-files/art/review/` when it exists.
- Commit `art/reference/` together with the models. Extra pictures (close-ups, overviews like the goods grid) go in `art/reference/extra/<id>-<what>.jpg`.
- Builds are deterministic: the same source gives the same meshes (the noise seed is fixed in `kit.py`). Unchanged models are not rewritten.

The art director reviews the reference image against this spec before anything is shown to Emuel.

## Known gaps

- Files are big (about 750 KB per building variant, uncompressed floats). Compression (meshopt/quantisation) comes later.
- Settler animation format (skinned glTF vs vertex animation textures) is decided with the renderer.
- LODs: none yet; at map zoom buildings become icons.
- Keep fires clear of work spots: a `work_<n>` must not stand between the camera and a `_FIRE` face (the worker hides the fire). Put the worker beside the fire, facing it.

## Every side counts (buildings turn on their hex)

Buildings turn in 60-degree steps and the camera never turns, so every side of a building is seen in the game.

- The building must be recognisable from all six turns: the job prop or yard must show from at least five of them (it may wrap around a corner, sit on a gable end, or poke above the roof line).
- No blank walls: every wall face has a window, a door, a lean-to, a stack, a rack or a prop.
- The player colour shows from every side (a ridge pennant or a banner on a gable).
- The back is a second front: a back door, a woodpile, a water butt, a rear yard that fits the job. Two buildings must not have the same back.
- Reference: build.py renders `art/reference/extra/<id>-turns.jpg`, variant 0 finished at 0, 60 .. 300 degrees. Check it like the main sheet.
