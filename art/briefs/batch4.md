# Art batch 4 briefs: missing workshops and "buildings that feel alive" (from the art director thread)

Emuel's ask (2026-12-09): buildings feel static. When a building works it should look worked: a glow from the oven at night, a bit of animated smoke, flickering fire, sparks from the furnaces, houses that feel lived in. The brewery already feels a bit more alive than the bakery; go further, but keep it subtle and in the soft low-poly style.

## The approach (decided by the art director; push back through the coordinator if it doesn't hold)

The game must run ~20k settlers and many hundreds of buildings, so:

- **No real lights per building and no per-building particle systems.** Fire is faked: `_FIRE` faces flicker in the building shader, and a soft additive "light pool" quad lies on the ground at each `glow_<n>` socket, brightest at night.
- **Smoke and sparks are one instanced batch each** for the whole map. Each emitter (a socket of a working building) owns a few puffs whose rise, drift, growth and fade are computed in the vertex shader from time and a per-emitter seed. The CPU only rebuilds the emitter list when a building starts or stops working, is built, or is removed.
- **Moving parts** (`_MOVE` + `hub_<n>`) generalise the mill's sail spin: spin about the hub axis or pump along it, only while working.
- **Everything is driven by the sim's state** (working / idle; houses: someone home) and **fades out with zoom**: sparks only up close, smoke thins and stops at the logistics-map zoom, light pools only within the near range.
- The asset carries only markers; see `art/ASSET_SPEC.md`, "Life effects", and the example `art/assets/buildings/bakery.py` (oven mouth via `a.fire`, sockets `smoke_0` and `glow_0`, `effects` in `META`). `build.py` checks the markers and renders `art/reference/extra/<id>-alive.jpg` (a night picture with grey puffs for smoke, a warm light at glow sockets, yellow specks for sparks and a cyan ring on each hub).

## Common to every asset worker (L, N, O)

You are an asset worker for Emuel's Settlers-like game Firstfolk. The art director thread reviews your work.

- Repo: GitHub `sixteng/Firstfolk`. Start from `origin/art/director-batch4` (main plus the life-effect markers). Create your own branch `art/b4-<worker letter>-<topic>` and push it. Do NOT open a pull request and do NOT merge; the art director merges after review. Rebase on `art/director-batch4` before each report.
- Read first: `art/ASSET_SPEC.md` (the rules, especially "Life effects"; `build.py` checks most of them), `art/BACKLOG.md`, the example `art/assets/buildings/bakery.py`, and the pictures in `art/reference/`. Style source of truth: https://claude.ai/artifact/AV1hJ2WLaCyDj3VpbgpEqc (soft low-poly, weathered, Settlers 2 nostalgia with a modern twist, cosy and warm).
- Tooling (cloud container is fine): `python -m venv .venv && .venv/bin/pip install -r art/tools/requirements.txt` (bpy 5.3.1). `.venv/bin/python art/tools/build.py <ids>` builds, checks and renders the reference images. All your assets must pass with no FAIL lines, also with `--no-render`.
- **Reference images (Emuel's rule):** every asset has an up-to-date `art/reference/<id>.jpg`, and every asset with life effects also has `art/reference/extra/<id>-alive.jpg`; build.py renders both and copies them to `/mnt/project-files/art/review/`. Commit `art/reference/` with your models. Never resolve conflicts in `mods/base/art/assets.json` or `art/reference/index.json` by hand: take either side and rerun build.py.
- **Every building:** construction stages 0 to 5, 6 seeded variants, palette only, player colour on a banner or sign, glowing windows, sockets `door`, `entry`, `in_<n>`/`out_<n>` per good, `work_<n>` where a worker works outside. Don't bake stock.
- **Life effects rules:** fire faces are drawn through `a.fire` (or `a.fire(0.5)` for embers) in palette `fire` or `ember`, and every fire has a `glow_<n>` socket on the ground in front of it. One smoking chimney per building unless the job is smoke itself (charcoal clamp, smokehouse). Effects never cover the job prop or the door. Moving parts must be their own parts (no shared verts with still geometry), tagged by setting `p.move = n` while drawing them (reset to 0 after), with `socket_hub_<n-1>` at the axle and `effects` giving `{"motion": "spin"|"pump", "speed": ..., "amount": ...}`.
- Don't edit `art/tools/kit.py`, the palette or `build.py`. Shared helpers go in `art/tools/parts/<topic>.py`. If you need a palette colour, a kit change or a new check, ask the art director through the coordinator and say why.
- Look at every reference and alive image yourself and fix what reads badly before reporting.
- New vertices: use `p.mark()` / `p.since()`; never `set(p.bm.verts)`.
- When done, report to the coordinator: branch + commit, asset ids, tri counts, the effects you added per asset, anything you could not do.

## Worker L: missing workshops

`forester`, `woodworker`, `wooden-tools` (good). These are on stand-in art in the game now.

- **Forester** (small, `mods/base/production.json`: planks in for building, extraction "planting", no goods out, so `no_stock: True` if it has no pile): a small timber hut at the forest edge with a sapling nursery (rows of tiny palette-green saplings in a fenced bed), a watering can, a spade and a seed sack. Must not be confused with the woodcutter (no log pile, no chopping block; green and growing instead). `work_0` at the nursery bed. Life: thin hearth smoke from a small chimney.
- **Woodworker** (small): planks + logs in, wooden tools out. An open-fronted carpenter's workshop: a workbench with a vice, a shaving horse, a lathe (the lathe's wheel is a moving part: `spin`), wood shavings on the ground, rakes/handles leaning on the wall. Must not be confused with the sawmill (no saw pit or big blade). Sockets `in_0` planks, `in_1` logs, `out_0` wooden-tools, `work_0` at the bench. Life: hearth smoke, the lathe wheel spins while working.
- **Wooden tools** (good, like the other goods in `art/assets/goods/`, with its pile picture in `art/reference/extra/wooden-tools-pile.jpg` like the others): a small bundle of wooden rakes, a pitchfork and a mallet tied with rope. Pale wood, clearly different from the iron `tools` good at a glance.

## Worker N: fire and forge (life effects on existing buildings)

`bakery` (already done as the example: check it), `brewery`, `kiln`, `charcoal-burner`, `smelter`, `toolsmith`, `weaponsmith`, `smokehouse`, `salt-works`, `butcher`, `tannery`, `hq`.

- Add `_FIRE` faces (convert the existing glowing fire/forge/firebox parts from `a.wnd` to `a.fire` in palette `fire`/`ember`), a `glow_<n>` in front of each, `smoke_<n>` with the right kind (`soot` for smelter, charcoal clamp and kiln; `steam` for brewery kettle and salt pans; `hearth` elsewhere), and `spark_<n>` at the smelter tap hole and the two smithy anvils/forges. Moving parts where they exist: smelter water wheel (`spin`) or see-saw bellows lever (`pump`), smithy bellows (`pump`).
- The HQ longhall: a hearth glow at the door and hearth smoke from the roof vent; it should feel like the warm heart of the settlement at night.
- Don't change silhouettes or sockets that exist; only add markers. Existing reference images will re-render: check none of them changed look apart from the fire colour.

## Worker O: homes and moving parts (life effects on existing buildings)

`house-0`, `house-1`, `house-2`, `mill`, `sawmill`, `well`, `fisher`, `farm`, `pig-farm`, `sheep-farm`, `weaver`, `woodcutter`, `quarry`, `coal-mine`, `iron-mine`, `clay-pit`, `depot-0`, `depot-1`, `depot-2`, `trade-house`.

- Houses: one `smoke_0` (hearth) on the chimney; the renderer smokes it while someone is home. A small `glow_0` (hearth, `radius` 0.5) only if a house has a visible fire.
- Moving parts: mill sails become `_MOVE` + `hub_0` (`spin`; keep the `sail_hub` socket and stage 4.9 so the current renderer keeps working until the renderer worker switches over), sawmill blade or wheel (`pump` for a pit saw, `spin` for a wheel), well windlass (`spin`), weaver's loom beater (`pump`), iron mine ore stamp (`pump`, and give it a visible stamp beam so it stops reading as a crate: see the polish list in `art/BACKLOG.md`), coal mine winding wheel (`spin`).
- Lanterns that should flicker (mine adits, trade house porch) become `a.fire(0.4)` with a small `glow_<n>` (`radius` 0.5).
- Also do the other polish items at the end of `art/BACKLOG.md` that touch your buildings (coal seam bands, floating slabs at stages 0-1, trade house wagon bay roof) and tick them off.

## Worker M: renderer life effects (renderer thread)

Implement the effects in `@game/renderer` for the markers above. Start from `origin/main`, merge `origin/art/director-batch4` (it has the bakery example; pull it again as N and O land). Branch `renderer/alive`.

- Read `art/ASSET_SPEC.md` "Life effects", `mods/base/art/assets.json` (`effects` per asset, sockets per variant), and the existing paths: `packages/renderer/src/three/glb.ts` (custom attributes), `soup.ts` (stage/spin, the mill's `sail_hub` spin), `materials.ts` (`inst.y` lit/occupied, `inst.z` working, `u.night`, `time`), `lighting.ts`.
- **Fire:** read `_FIRE` into the soup; in the building material, `_FIRE` faces flicker (two or three sine/hash octaves on time plus a per-instance seed, warm orange, never fully dark) while working, and add emission scaled by night. Idle: dim embers.
- **Light pools:** one instanced additive, depth-test-on, depth-write-off quad batch: a soft radial warm disc at each `glow_<n>` of a working building, `radius` from `effects`, intensity = flicker x (0.25 + 0.75 x night). It may also tint the wall it touches (project onto ground only is fine for now).
- **Smoke:** one instanced mesh of a low-poly puff (about 20 triangles, palette colours per kind) for the map. Per emitter K puffs (hearth 4, soot 6, steam 3), phase = fract(time x rate / life + i / K + seed); in the vertex shader rise, drift with one global wind vector, grow, and shrink to nothing at the end (no transparency sorting needed: scale out, or dither). Houses emit while occupied, workshops while working. Cap the total puff count and fill it nearest-to-camera first.
- **Sparks:** tiny emissive quads, short random bursts every one to three seconds per `spark_<n>` emitter, only within the close zoom band.
- **Moving parts:** read `_MOVE` and `hub_<n>` sockets; `spin` turns parts about the hub axis, `pump` moves them back and forth along it, using `effects` speed/amount, only while working. Replace the mill's special `sail_hub` path once O has migrated the mill, keeping the fallback until then.
- **Zoom LOD:** sparks off beyond the close band, light pools and smoke fade out towards the logistics-map zoom, nothing at map view.
- **Budget check:** measure frame time with a stress scene (debug gallery plus a large settlement, e.g. 500 working buildings) before and after; report the numbers. Effects must cost less than 1.5 ms per frame on the stress scene.
- Verify in the graphics gallery `http://localhost:5173/debug.html` (every building idle and working, day and night) and in the game. Save screenshots of the bakery, smelter, brewery and a house street at night to `art/reference/extra/alive-ingame-*.png` and the review folder. Playtest in Firefox through the `firefox-devtools` MCP on Emuel's machine so they can watch. Stop any dev server you started when done. Run `npm run check`. Push your branch and report; ask Emuel (through the coordinator) before merging to main.

## Worker P: prospecting

For the prospecting feature (code thread "Build prospecting into the game", branch `claude/prospecting`, which uses stand-ins until these land). Ids must match exactly. Read the "Common" section above first. Start from `origin/art/director-batch4` merged with `origin/main` (batch 4 has the life-effect markers and the hand `lantern`; it isn't on main yet). Branch `art/b4-p-prospecting`.

1. **`prospector`** (building, small, woodcutter-sized footprint, 1 tile; costs 2 planks + 1 stone, so it must look cheap and temporary). A rough timber shack or lean-to with a canvas/plank roof at a mountain foot: a pick rack, ore sample sacks and small crates, a sieve or sorting tray on trestles, a little rock pile with chips. Must not be confused with the mines (no adit, no rails, no spoil heap, no headframe) or the quarry. 6 variants, construction stages 0 to 5, player colour on a pennant. `no_stock: True` if it has no goods piles. Sockets `door`, `entry`, `work_0` at the sorting tray (beside, not in front of, any fire). Life: a hanging lantern (`a.fire(0.4)`, `glow_0` radius 0.5) and a small camp fire or brazier (`a.fire`, `glow_1`, thin `hearth` `smoke_0`). Note: buildings have no per-season models in this pipeline (snow and mud are done in the terrain shader), so ignore "seasons" for it.
2. **Claim stakes** (kind `nature`, one asset per id, 4 variants each, budget well under 300 tris): `stake-coal-1`, `stake-coal-2`, `stake-coal-3`, `stake-iron-ore-1`, `stake-iron-ore-2`, `stake-iron-ore-3`, `stake-salt-1`, `stake-salt-2`, `stake-salt-3`. A thin wooden stake driven into a few stones, knee height to a settler (about 0.25 world units). A coloured cap plus a rag: black (`coal`) for coal, rust (`ore_rust`) for iron ore, white (`salt` or the lightest palette white) for salt. 1 to 3 notches (or 1 to 3 rag strips, whichever reads better at play zoom) give the richness. They must be readable at play zoom: test by viewing them next to a settler and a mine in the graphics gallery or an overview picture. Share one helper in `art/tools/parts/prospecting.py` and keep the 9 modules thin.
3. **`searched-dot`** (nature, 4 variants, very cheap: under 60 tris): a very quiet grey mark for "searched, nothing found". A small ring of pebbles or a chalk cross scratched on rock. Hundreds can be on screen, so it must stay calm and low-contrast and never read as a resource.
4. **Resource hints** (nature, 3 variants each): `hint-iron-ore` (a few rust-stained rocks), `hint-coal` (dark streaks in a rock), `hint-salt` (a white crust patch). They sit on mountain tiles, so keep them subtle: noticed by a careful player, not shouting. Under 400 tris each.
5. **Prospector settler job**: add `"prospector": {"hat": "hat-miner", "tool": "tool-pick", "work": "work-prospect"}` under `jobs` in `mods/base/assets.json`. A `work-prospect` clip (kneel and tap a rock with the pick) only if it is cheap: a new pose function in `art/tools/parts/settler.py` added to `POSES`/the clip list, re-baked with `art/tools/vat.py`, with the settler topology unchanged (read the module docstring) and a reference strip. If it costs more than an hour or touches the topology, use `"work": "work-hammer"` instead and say so.
6. **Icon**: add `prospector` to `ICONS` in `art/tools/icons.py` and render `mods/base/art/icons/prospector.png` (it replaces a placeholder). Re-render the icon sheets in `art/reference/ui/`.

Reference images (Emuel's rule): every id above has `art/reference/<id>.jpg` from build.py. Add one overview, `art/reference/extra/prospecting-overview.jpg`: all stakes, the searched dot and the hints side by side next to a settler for scale. Copy everything to `/mnt/project-files/art/review/`. Report to the coordinator with branch + commit, tri counts, and whether `work-prospect` was made.
