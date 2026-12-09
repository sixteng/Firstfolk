# Art batch 3 briefs: industry and trade (from the art director thread)

## Common to every worker

You are an asset worker for Emuel's Settlers-like game. The art director thread reviews your work.

- Repo: GitHub `sixteng/Firstfolk`. Start from the newest `origin/main`. Create your own branch `art/b3-<worker letter>-<topic>` and push it. Do NOT open a pull request and do NOT merge; the art director merges after review. Rebase on the director branch before each report.
- Read first: `art/ASSET_SPEC.md` (the rules; `build.py` checks most of them), `art/BACKLOG.md`, and the batch 1 buildings as examples: `art/assets/buildings/woodcutter.py` (reference), `sawmill.py`, `mill.py`, `bakery.py`, `farm.py`, `house-*.py`, `depot-*.py`, with helpers in `art/tools/parts/`. Look at the batch 1 and 2 pictures in `art/reference/` first: your buildings must sit next to them in one village. Style source of truth: https://claude.ai/artifact/AV1hJ2WLaCyDj3VpbgpEqc (soft low-poly, weathered, Settlers 2 nostalgia with a modern twist, not a copy, cosy and warm).
- Tooling (cloud container is fine): `python -m venv .venv && .venv/bin/pip install -r art/tools/requirements.txt` (bpy 5.3.1). `.venv/bin/python art/tools/build.py <ids>` builds, checks and renders the reference image. All your assets must pass with no FAIL lines, also with `--no-render`.
- **Reference images (Emuel's rule):** every asset has an up-to-date `art/reference/<id>.jpg`; build.py renders it from the exported meshes and copies it to `/mnt/project-files/art/review/`. Commit `art/reference/` (images, index.json, README.md) with your models. Extra pictures go in `art/reference/extra/<id>-<what>.jpg`. Never resolve conflicts in `mods/base/art/assets.json` or `art/reference/index.json` by hand: take either side and rerun build.py.
- **Every building:** construction stages 0 to 5 (stakes, foundation, frame, walls, roof from the eaves up, finishing; `kit.construction_site` or `parts/producers.construction_site_at` for off-centre footprints), 6 seeded variants (discrete looks cycle by variant index, sizes from `a.rng`, odd variants may mirror), palette only, player colour on a banner or sign, glowing windows where there are windows, sockets `door`, `entry`, `in_<n>` for each input good, `out_<n>` for each output good (byproducts too), `work_<n>` where a worker works outside. Don't bake stock: piles come from sockets.
- **Readability first:** each building must be recognisable from the game camera by its silhouette and one job prop, and must not be confused with any other building (check yours next to the batch 1 sheets and the other batch 2 workers' sheets in `/mnt/project-files/art/review/`).
- Don't edit `art/tools/kit.py`, the palette or `build.py`. Shared helpers go in `art/tools/parts/<topic>.py`. If you need a palette colour, a kit change or a new check, ask the art director through the coordinator and say why; meanwhile use the closest palette colour.
- Look at every reference image yourself and fix what reads badly before reporting.
- When done, report to the coordinator: branch + commit, asset ids, tri counts, anything you could not do.

- New vertices: use `p.mark()` / `p.since()` to find verts drawn after a point; never `set(p.bm.verts)` (bmesh wrappers change as the mesh grows).
- Palette has `copper`, `copper_dark`, `soot`, `coal`, `charcoal`, `ore`, `ore_rust`, `iron_bar`, `iron_light`, `brick`, `brick_dark`, `clay`, `clay_wet`. For fire and glowing metal use `window_lit` / `au_light` through `a.wnd` so it glows at night. Soot: see `soot_paint` in `art/tools/parts/food.py` (vertex-colour darkening, no extra geometry).

## Worker I: earth and fire

`clay-pit`, `kiln`, `charcoal-burner`.

- **Clay pit** (small, `no_windows` fine): clay from a clay deposit near water. A dug pit with stepped wet clay walls (clay_wet), a plank ramp, a lean-to shelter, a wheelbarrow, drying clay slabs on a rack. Sockets `out_0` clay, `work_0` in the pit.
- **Kiln** (medium): clay + fuel in, bricks out. A squat brick bottle kiln (brick/brick_dark, soot near the top) with a glowing firebox mouth, a small shed, brick stacks drying on pallets as decoration. Sockets `in_0` clay, `in_1` fuel, `out_0` bricks, `work_0` at the firebox.
- **Charcoal burner** (small): logs in, charcoal out. A smouldering earth-covered charcoal clamp (dome of turf/soil with smoke vents and a faint glow at the base), a stacked log pile frame waiting, a simple hut, rake and shovel. Sockets `in_0` logs, `out_0` charcoal, `work_0`.

## Worker J: mines and metal

`coal-mine`, `iron-mine`, `smelter`.

- **Mines** (small each): resource from a mountain seam. The asset sits on flat ground but must read as "into the mountain": a rock mound (stone/stone_dark, built like the stone outcrops in `art/assets/nature/`) at the back, a timbered adit entrance with a lantern (`_EMIT`), mine-cart rails coming out onto a spoil heap, a winch or headframe. Coal mine: black spoil (coal), dark timber; iron mine: rusty spoil (ore, ore_rust), a stamp/ore-sorting bench. They must not be confused with each other or with the quarry. Sockets `door` = the adit mouth, `out_0`, `work_0`.
- **Smelter** (medium): ore + fuel in, iron out. A tall stone bloomery furnace with a glowing tap hole, big leather bellows under a roof, a water-wheel or hand-pumped bellows, a quench trough, slag heap. Sockets `in_0` ore, `in_1` fuel, `out_0` iron, `work_0` at the furnace.

## Worker K: smiths and trade

`toolsmith`, `weaponsmith`, `trade-house`, `caravan`.

- **Toolsmith** (small): iron + planks in, tools out. A smithy with an open front, a forge glow, an anvil, a grindstone, tools on a wall rack. Sockets `in_0` iron, `in_1` planks, `out_0` tools, `work_0` at the anvil.
- **Weaponsmith** (small): iron + fuel in, weapons out. Clearly a smithy too, but heavier and sterner: stone walls, a bigger chimney, a weapon rack (spears, shields with a player-colour boss), a practice dummy. Must not be confused with the toolsmith at a glance (silhouette: bigger chimney, stone, rack).
- **Trade house** (medium): logistics layer 3; caravans carry goods between networks (`packages/trade`). A warehouse with a wide loading porch, a hitching rail and a covered cart bay, crates and bales as decoration, a big sign with the player colour. Sockets `in_0`..`in_3` and `out_0`..`out_3` (doorstep piles), `caravan` (where a caravan stands to load).
- **Caravan** (kind `prop`, 4 variants, budget 1,500): what walks between trade houses, carrying up to 6 goods: a pack donkey or small ox with panniers, led by nobody (the settler is drawn separately). Sockets `carry_0`..`carry_5` on the panniers, `lead` at the halter. If it needs to move, do a static walk pose now and say so; animation comes later with the renderer.
