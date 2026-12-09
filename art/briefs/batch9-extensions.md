# Art batch 9: building extensions (from the art director thread)

Context: workshop upgrade levels are replaced by **extensions** (code thread "Replace workshop upgrades with extensions", branch `claude/extensions`). A finished workshop can get up to four add-ons, built beside it: `storage-shed`, `porter-station`, `extra-workplace`, `better-gear`. Today the renderer draws each one as a small placeholder shed (`drawExtensions` in `packages/renderer/src/three/entities.ts`). The model it looks for, in order: `buildings["<type>.<extension>"]` (for example `toolsmith.extra-workplace`), then `buildings["ext.<extension>"]`, then the placeholder. It places the k-th built extension at the building's socket `ext_<k>`, in build order, so **any extension can land on any socket**.

The per-building names (Second anvil, Bellows, Second oven, …) are in `mods/base/mod.json` → `config.production.extensionNames` on `claude/extensions`.

## Rules for every extension model

- File `art/assets/extensions/<type>.<extension>.py` (or `ext.<extension>.py`), META `"kind": "building"`, `"size": "extension"`. build.py (on `art/director-batch8`, see below) then skips door/entry/stock/site-parts/player checks, allows 2500 tris and a reach of 0.6 units from the origin.
- **Envelope**: fits in about 0.75 × 0.65 world units in plan and 0.6 tall (the placeholder's size), origin on the ground at its centre, front = +z (faces the same way as the building's front once placed). It sits beside the main building, so it must read as *part of* that building: same materials and roof style as its parent (look at `art/reference/<type>.jpg`), lower than the parent's eaves.
- It must say what it is at play zoom: a second oven is an oven, a second anvil is an anvil under a lean-to, bellows are visible bellows. Don't make little houses.
- 3 seeded variants, construction stages 0 to 5 (stage tags as usual; no stakes or site piles needed), weathering like the buildings, palette only.
- Life markers where the thing has them (fire → `a.fire` + `glow_0`; one `smoke_0` for an oven or furnace; a moving part with `_MOVE` + `hub_0` for a wheel, bellows or loom beater). The renderer doesn't play effects on extensions yet; that's a follow-up for the renderer, so the markers just have to be correct.
- Reference images through build.py as usual, plus one sheet per worker: `art/reference/extra/extensions-<letter>.jpg`, each parent building with its extensions placed at `ext_0`/`ext_1` (render it with a `reference` hook or a small script in `art/tools/parts/`).

## Worker Z1: sockets on every workshop, and the generic four

1. Add sockets `ext_0` .. `ext_3` to every production building (every building in `production.json` / the build menu except houses, depots, warehouse, porter lodge, HQ, trade house, charter). `ext_0` left of the building and `ext_1` right, a little back; `ext_2`/`ext_3` behind or further out. All inside the building's own hex yard, clear of the door path, `work_<n>` spots, goods piles and fire/smoke sockets, and not floating on slopes (they sit on the levelled pad). Socket yaw = the building's front. Check each one in a top view with the placeholder box (0.75 × 0.65) drawn at every socket: save `art/reference/extra/ext-sockets.jpg` (all workshops, one tile each). Don't change anything else on the buildings: their reference images will re-render, so check that only the sockets changed (mesh hash unchanged).
2. The generic fallbacks, used by every building that has no own model:
   - `ext.storage-shed`: an open-fronted lean-to with a few crates, sacks and a barrel under it.
   - `ext.porter-station`: a bench with a little roof, a pack frame and yoke on pegs, a sack, a lantern post (`a.fire(0.4)` + `glow_0`). It should rhyme with the porter lodge (art/b8-x-depot-addons) and the depot's porter bench.
   - `ext.extra-workplace`: a neutral covered workbench with tools on the wall.
   - `ext.better-gear`: a tool rack / gear chest with bright new iron tools; a "this place got better" read.
3. Also make `woodworker.extra-workplace` (Second bench) and `butcher.extra-workplace` (Second block) as the simple ones from the list.

## Worker Z2: fire and forge extensions

`bakery.extra-workplace` (Second oven), `bakery.better-gear` (Proofing room), `brewery.extra-workplace` (Second copper), `brewery.better-gear` (Mash tun), `charcoal-burner.extra-workplace` (Second kiln mound), `charcoal-burner.better-gear` (Turf cover), `kiln.extra-workplace` (Second kiln), `kiln.better-gear` (Clay press), `smelter.extra-workplace` (Additional furnace), `smelter.better-gear` (Bellows), `smokehouse.extra-workplace` (Second smoke room), `toolsmith.extra-workplace` and `weaponsmith.extra-workplace` (Second anvil: an anvil + small forge under a lean-to; make the two read differently with what's on the rack: tools vs blades), `toolsmith.better-gear` and `weaponsmith.better-gear` (Additional anvil tools: a rack of tongs, hammers, swages).

## Worker Z3: mills and crafts extensions

`mill.extra-workplace` (Second millstone: a small horse- or hand-turned quern under a roof, its stone `_MOVE` spin), `mill.better-gear` (Dressed stones: dressed spare millstones leaning on a frame), `sawmill.extra-workplace` (Second saw pit), `sawmill.better-gear` (Frame saw: an upright frame saw, its blade `_MOVE` pump), `tannery.extra-workplace` (Second tanning pit), `tannery.better-gear` (Bark mill: an edge-runner stone, `_MOVE` spin), `weaver.extra-workplace` (Second loom, beater `_MOVE` pump), `weaver.better-gear` (Flying shuttle: a newer loom detail plus bolts of cloth; it must look different from the second loom).

## Common

- Branch from `origin/art/director-batch8` (it has the build.py support for `"size": "extension"`). Z1 on `art/b9-z1-ext-sockets`, Z2 on `art/b9-z2-ext-fire`, Z3 on `art/b9-z3-ext-crafts`. Z2 and Z3 don't need Z1's sockets to work: render their sheets with the fallback positions from `drawExtensions` (left and right of the building, a little back) and the art director re-renders after merging Z1.
- Read the "Common" section of `art/briefs/batch4.md` (but branch as above), `art/ASSET_SPEC.md` ("Life effects", "Every side counts": extensions turn with their building), and the parent buildings' reference images.
- In-game check (one worker is enough, Z1 at the end): start the game with `claude/extensions` merged locally (or on main if it's merged by then), build a few extensions through the dev console, save `art/reference/extra/extensions-ingame.png`. Stop the dev server when done.
- Report to the coordinator: branch + commit, ids, tri counts, sockets, effects, the sheets. Merging to main needs Emuel's OK, via the art director.
