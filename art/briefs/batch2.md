# Art batch 2 briefs: food and cloth (from the art director thread)

## Common to every worker

You are an asset worker for Emuel's Settlers-like game. The art director thread reviews your work.

- Repo: GitHub `sixteng/Firstfolk`. Start from the newest `origin/art/director-batch1` (it may have moved to main by the time you start; then start from `origin/main`). Create your own branch `art/b2-<worker letter>-<topic>` and push it. Do NOT open a pull request and do NOT merge; the art director merges after review. Rebase on the director branch before each report.
- Read first: `art/ASSET_SPEC.md` (the rules; `build.py` checks most of them), `art/BACKLOG.md`, and the batch 1 buildings as examples: `art/assets/buildings/woodcutter.py` (reference), `sawmill.py`, `quarry.py`, `house-*.py`, `depot-*.py`, with helpers in `art/tools/parts/`. Look at the batch 1 pictures in `art/reference/` first: your buildings must sit next to them in one village. Style source of truth: https://claude.ai/artifact/AV1hJ2WLaCyDj3VpbgpEqc (soft low-poly, weathered, Settlers 2 nostalgia with a modern twist, not a copy, cosy and warm).
- Tooling (cloud container is fine): `python -m venv .venv && .venv/bin/pip install -r art/tools/requirements.txt` (bpy 5.3.1). `.venv/bin/python art/tools/build.py <ids>` builds, checks and renders the reference image. All your assets must pass with no FAIL lines, also with `--no-render`.
- **Reference images (Emuel's rule):** every asset has an up-to-date `art/reference/<id>.jpg`; build.py renders it from the exported meshes and copies it to `/mnt/project-files/art/review/`. Commit `art/reference/` (images, index.json, README.md) with your models. Extra pictures go in `art/reference/extra/<id>-<what>.jpg`. Never resolve conflicts in `mods/base/art/assets.json` or `art/reference/index.json` by hand: take either side and rerun build.py.
- **Every building:** construction stages 0 to 5 (stakes, foundation, frame, walls, roof from the eaves up, finishing; `kit.construction_site` or `parts/producers.construction_site_at` for off-centre footprints), 6 seeded variants (discrete looks cycle by variant index, sizes from `a.rng`, odd variants may mirror), palette only, player colour on a banner or sign, glowing windows where there are windows, sockets `door`, `entry`, `in_<n>` for each input good, `out_<n>` for each output good (byproducts too), `work_<n>` where a worker works outside. Don't bake stock: piles come from sockets.
- **Readability first:** each building must be recognisable from the game camera by its silhouette and one job prop, and must not be confused with any other building (check yours next to the batch 1 sheets and the other batch 2 workers' sheets in `/mnt/project-files/art/review/`).
- Don't edit `art/tools/kit.py`, the palette or `build.py`. Shared helpers go in `art/tools/parts/<topic>.py`. If you need a palette colour, a kit change or a new check, ask the art director through the coordinator and say why; meanwhile use the closest palette colour.
- Look at every reference image yourself and fix what reads badly before reporting.
- When done, report to the coordinator: branch + commit, asset ids, tri counts, anything you could not do.

## Worker F: water, fish and fields

`well`, `fisher`, `farm`, plus field crops as nature assets.
- **Well** (small): outputs water. A stone well with a roof and a winch, a trough, buckets. It can be small: give it a little yard so it still reads as a building. Sockets `out_0` (water), `work_0` at the winch. `no_windows` is fine.
- **Fisher** (small): fish from a nearby water body. A hut on short stilts or by a jetty, nets drying on poles, a small boat pulled up. The game places it near water but the asset sits on flat ground: put the jetty/boat on the front-side edge so it can hang over a shore. Sockets `out_0` (fish), `work_0`.
- **Farm** (medium): wheat from fields around it (summer). A farmhouse with a barn or granary, a hay rick, a cart or plough. Sockets `out_0` (wheat), `work_0`.
- **Field crops** (kind `nature`): `field-wheat-0..3` growth stages (ploughed soil with furrows, green shoots, tall green, golden ripe) plus `field-wheat-stubble` after harvest. One hex each (fits radius 1.0 unit), 4 variants, budget 1,500 tris, cheap and tileable side by side. Winter: ploughed soil can carry snow via the shader, no seasonal meshes needed.

## Worker G: bakery and brewing

`mill`, `bakery`, `brewery`, `smokehouse`, `salt-works`.
- **Mill** (medium): wheat in, flour out. A windmill: tall tower (timber post mill or stone tower mill by variant) with big sails; the sails are the job prop and the tallest thing in the village. Put the sails in their own part so they could spin later: draw them with `a.p.stage` 4.9 and note the sail hub position as a socket `sail_hub` (with yaw = facing). Sockets `in_0` wheat, `out_0` flour.
- **Bakery** (small): flour + water + fuel (coal/charcoal/firewood) in, bread out. A cottage with a big domed clay bread oven on the side and a chimney with warm glow (`_EMIT` on the oven mouth). Sockets `in_0` flour, `in_1` water, `in_2` fuel, `out_0` bread.
- **Brewery** (medium): wheat + water in, beer out. Brewhouse with a tall vented roof lantern, a copper kettle visible through a wide door, barrels stacked outside. Sockets `in_0` wheat, `in_1` water, `out_0` beer.
- **Smokehouse** (small): meat or fish + salt or firewood in, preserved food out. Tall narrow smoke hut with smoke vents in the roof, fish/ham hanging under an eave. Sockets `in_0` meat/fish, `in_1` salt/firewood, `out_0` preserved food.
- **Salt-works** (small): salt from a salt deposit (mountains). Salt boiling house: shallow pans over a fire under an open roof, white salt heaps, a brine tank. Sockets `out_0` salt, `work_0`.

## Worker H: animals and cloth

`pig-farm`, `butcher`, `sheep-farm`, `weaver`, `tannery`.
- **Pig farm** (medium): wheat + water in, pigs out. A sty with a low fenced mud pen, a feeding trough, a small barn. Leave the pen empty of animals (the game shows pigs from the pigs good / animals later); a mud patch reads well. Sockets `in_0` wheat, `in_1` water, `out_0` pigs (inside the pen), `work_0`.
- **Butcher** (small): pigs in, meat out, hides as a byproduct. Shop with a wide shutter counter, a hanging hook rack outside, a chopping block. Keep it cosy, no gore. Sockets `in_0` pigs, `out_0` meat, `out_1` hides.
- **Sheep farm** (medium): wool from pasture. A long low sheepfold with a stone wall pen, shearing bench, wool bales. Sockets `out_0` wool, `work_0`.
- **Weaver** (small): wool in, cloth out. A cottage with a big loom visible under an open lean-to, cloth (cloth colour) hanging to dry on a rail. Sockets `in_0` wool, `out_0` cloth.
- **Tannery** (small): hides in, leather out. A workshop with tanning vats (round tubs, dark liquid), hides stretched on wooden frames, a drying rack. Sockets `in_0` hides, `out_0` leather.
