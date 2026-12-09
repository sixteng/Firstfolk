# Art batch 5: settlers that look right in the game (from the art director thread)

Emuel (2026-12-09): "The miller looks very weird.. review all the settler models, animations etc and ensure they look good."

## What the review found (graphics gallery, main 4d3e00c)

1. **Fixed already (branch `fix/settler-vat`, 38d45ad):** the renderer read the animation texture by `_VID` instead of the glTF vertex index, so every settler body was drawn as shredded shards. Before/after pictures: `/mnt/project-files/art/review/settlers/`. Build on that branch until it is on main.
2. **The baker hat is a huge pale ball** (`hat-baker`, about 1.5 heads wide). With the body broken it read as "a ball on a small body". Mill, bakery, brewery and smokehouse all wear it.
3. **Every job without its own clip plays the woodcutter's chop as "work"**, with empty hands: baker, brewer, miller, kiln, smoker, pig and sheep farmers.
4. **Tools that don't read from the game camera:** the scythe blade vanishes (edge-on from above), the hammer is a few pixels, and the forester has no tool. The woodworker uses the saw, and the salt works uses a builder hat and a pick.
5. Good already: the porter carry, the body proportions and colours, face and beard variety, the prospector and the miner kit.

## Common to both workers

Read the "Common" section of `art/briefs/batch4.md` (repo `sixteng/Firstfolk`, `.venv` with bpy, build.py, no PRs, reference images mandatory, palette only, `p.mark()/p.since()`). Start from `origin/fix/settler-vat`. Read `art/tools/parts/settler.py` (its docstring: one topology for all poses, no position noise), `art/tools/parts/settler_props.py`, `art/tools/vat.py`, and `jobs` in `mods/base/assets.json`.

**Check in the game, not only in Blender:** run `npm ci && npm run dev`, then `node art/tools/settler_shots.mjs [job]`. That writes `art/reference/extra/settlers-ingame-<n>.png`, every job in every clip as the game draws it. Commit those sheets with your work, and look at them before you report. Stop the dev server when you're done.

## Worker Q: hats and tools

Branch `art/b5-q-hats-tools`.

- `hat-baker`: a proper baker's toque, a pleated white cylinder slightly wider at the top, about head width, readable from above as a white disc that is clearly smaller than the head-plus-hat of the farmer.
- New `hat-miller`: a soft flour-dusted cap (pale, floppy), so the miller is not a baker. New `hat-brewer`: a knitted cap in a warm brown/copper. New `hat-smith`: a short leather cap, worn with a leather apron if the apron can be a hat-like prop on the `hat` socket chain (if not, skip the apron and say so). Smokehouse and kiln wear `hat-brewer` and `hat-builder` respectively, unless a new hat is cheap.
- Tools: make the `tool-scythe` blade read from above (wider and curved in plan view, not a thin vertical sheet); make `tool-hammer` chunkier (head about 1.5x); add `tool-spade` (forester, clay pit), `tool-rake` (salt works), `tool-paddle` (brewer's mash paddle, also used by the baker as a peel) and `tool-tongs` (smelter, smiths, kiln). Tools hang from the `tool` socket: origin = right-hand grip, handle +z, working face -y (see the docstring). `kind: prop`, `attach: tool`, at least 2 variants, side-on references via `side_reference`.
- Update `jobs` in `mods/base/assets.json` with the new hats and tools: mill `hat-miller`; bakery `hat-baker` + `tool-paddle`; brewery `hat-brewer` + `tool-paddle`; smokehouse `hat-brewer`; forester `tool-spade`; clay-pit `tool-spade`; salt-works `hat-farmer` + `tool-rake`; woodworker `tool-hammer`; smelter and kiln `tool-tongs`; toolsmith and weaponsmith `hat-smith`. Keep the `work` values as they are, because worker R changes those.

## Worker R: work clips

Branch `art/b5-r-clips`. Add clips to `art/tools/parts/settler.py` (pose functions) and `CLIPS` in `art/tools/vat.py`, re-bake, keep the topology unchanged, and keep every existing clip's look:

- `work-dig`: spade into the ground and lift (forester, clay pit, farm planting).
- `work-stir`: both hands on a long paddle, stirring a vat in front (brewer, tanner, salt-works raking can share it).
- `work-knead`: both hands pressing down on a table in front (baker, butcher).
- `work-carry-sack`: hoisting a sack onto the shoulder and back down (miller, smokehouse).
- `work-tend`: crouch and reach down to the ground (sheep, pig farmers, forester at the nursery).

Set `work` in `jobs` for each of those jobs, and leave the woodcutter's `work` (chop) as it is. Coordinate with Q through the coordinator if a clip needs a tool that Q makes. Update `settler-pose.jpg` and the VAT sheet, and add each new clip's strip to `art/reference/extra/settler-vat.jpg`.

When done, each worker reports to the coordinator: branch, commit, what changed per job, and the in-game sheets.
