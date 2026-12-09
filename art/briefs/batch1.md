# Art batch 1 briefs (from the art director thread)

## Common to every worker

You are an asset worker for Emuel's Settlers-like game. The art director thread reviews your work.

- Repo: GitHub `sixteng/Firstfolk`. Start from branch `art/director-batch1` (not main). Create your own branch `art/b1-<worker letter>-<topic>` and push it. Do NOT open a pull request and do NOT merge; the art director merges into `art/director-batch1` after review.
- Read first: `art/ASSET_SPEC.md` (the rules; `build.py` checks most of them), `art/BACKLOG.md`, `art/README.md`, and the reference asset `art/assets/buildings/woodcutter.py`. Style source of truth: https://claude.ai/artifact/AV1hJ2WLaCyDj3VpbgpEqc (soft low-poly, weathered, Settlers 2 nostalgia with a modern twist, not a copy, cosy and warm).
- Tooling (cloud container is fine): `python -m venv .venv && .venv/bin/pip install -r art/tools/requirements.txt` (bpy 5.3.1). Build + check + review sheet: `.venv/bin/python art/tools/build.py <ids> --sheet art/review`. All your assets must pass with no FAIL lines.
- Don't edit `art/tools/kit.py`, the palette or `build.py`. Shared helpers go in `art/tools/parts/<topic>.py`. If you need a palette colour, a kit change or a new check, ask the art director (through the coordinator) and say why; meanwhile use the closest palette colour.
- Commit the generated `mods/base/art/` output for your assets too (regenerate before pushing).
- Look at every review sheet yourself (open the .jpg) and fix what reads badly before reporting.
- When done, report back to the coordinator with: branch name + commit, the list of asset ids, tri counts, and copy each review sheet into the shared project folder `/mnt/project-files/art/review/<id>.jpg`. Note anything you could not do.
- Don't show work to Emuel yourself for sign-off; the art director bundles it.

## Worker A: nature

Assets: `tree-leafy`, `tree-pine` (also a north/tundra `tree-spruce` if it reads differently), `bush`, `rock`, `stone-outcrop`, `grass-tuft`, `flowers`, `reeds`, `stump`.
- Trees: world trees have 4 growth stages (`mods/base/mod.json` world.trees.stages). Make each growth stage its own id or put `growthStage` in META (e.g. `tree-pine-0..3`), plus a felled stump. 4+ variants, seasons summer/autumn/winter (`META["seasons"]`). Winter leafy trees are bare; pines get snow.
- `stone-outcrop` is the quarry's source: 4 depletion stages (full to rubble) as ids or META.
- Kind `nature`, budget 1,500 tris. Keep them cheap: there will be thousands. No sockets needed.

## Worker B: goods

All 27 goods in `mods/base/production.json` (`goods`): beer, bread, bricks, charcoal, clay, cloth, coal, firewood, fish, flour, hides, iron, iron-ore, leather, logs, meat, offcuts, pigs, planks, preserved-food, salt, stone, tools, water, weapons, wheat, wool. Asset id = good id, kind `good`, under `art/assets/goods/`.
- Each: one carried unit (what a settler holds, about 0.3 to 0.8 m) with its origin at the bottom centre, budget 400 tris, 1 variant is enough (2 for logs/stone if cheap).
- Add `META["stack"]`: how units pile at a building socket, e.g. `{"cols": 2, "rows": 2, "step": [x, y, z], "max": 8}` in world units, so the renderer can build piles without new meshes. Pigs are live animals: a small pig model, no stacking (`max` 1 per spot, spread).
- Each good its own hue family and silhouette (palette has brick, clay, coal, charcoal, ore, iron_bar, flour, wool, cloth, hide, meat, pig, salt, crock, beer, firewood...). Beer/water/preserved food come in containers (barrel, bucket, crock); flour/grain/salt in sacks differ by tie colour + a visible sign (wheat ears on the grain sack...). Make them tell apart at a glance.
- Also render a goods overview sheet (all goods in a grid) and save it as `/mnt/project-files/art/review/goods-overview.jpg`.

## Worker C: settler

The one settler that everyone is: `settler` (kind `settler`, budget 1,600 tris), under `art/assets/settlers/`.
- Start from `kit.settler()` (chunky, about 1.0 m). 6 variants: skin (skin_light/mid/dark), hair (blond/red/dark/grey), body width/height, beard or not. Hats are separate so professions can swap them: make `hat-<profession>` assets (kind `prop`): carrier (player colour), woodcutter, builder, stonecutter, farmer, miner (lamp), baker. Tools as props too: axe, saw, pick, hammer, scythe.
- Sockets on the settler: `carry` (good in both hands in front), `hat` (top of the head), `tool` (right hand).
- Animation: agree the format with the renderer thread (the one drawing the game) through the coordinator before building it: either a skinned glTF with an armature and actions (idle, walk, carry-walk, work-chop, work-hammer) or vertex animation textures. Until agreed, deliver static poses as variants of a `settler-pose` asset so the look can be reviewed.

## Worker D: depots and houses

`depot-0`, `depot-1`, `depot-2` and `house-0`, `house-1`, `house-2` under `art/assets/buildings/`.
- Depot levels from `mods/base/mod.json` logistics.depotLevels (storage 80 / 200 / 400). Depot = the logistics heart: open storage shed with a yard; it must read as "goods hub" with several `out_<n>` sockets for piles (6 / 10 / 14). Level 0 small, level 1 medium, level 2 large. Start from `kit.depot()` but rebuild it to the spec (stages, sockets, variants). The start depot is a level-0 depot (no separate HQ yet).
- House levels from the population module (capacity 6 / 10 / 16; upgrades cost planks+stone, then planks+bricks): level 0 a timber/thatch cottage, level 1 bigger with stone, level 2 a two-storey brick-and-timber house with tile roof. Same footprint family so an upgrade reads as the same home growing. Sockets: door, entry, `in_0` (firewood pile). Lots of glowing windows. Kind building, small/small/medium.
- 6 variants each.

## Worker E: first producers

`sawmill` and `quarry` under `art/assets/buildings/` (ids from production.json).
- Sawmill (medium): logs in, planks + offcuts out. The job prop must read from the camera: an open saw-pit or frame saw under a roof, log trestles. Sockets: `in_0` logs, `out_0` planks, `out_1` offcuts, `work_0`.
- Quarry (small): a stone cutter's yard and shed; stone comes from nearby `stone-outcrop`s, so the building is the cutting yard: blocks on a bench, a hoist or sledge. Sockets: `out_0` stone, `work_0`.
- 6 variants each, following the woodcutter's variant pattern (discrete looks cycle by variant index; sizes from rng).
