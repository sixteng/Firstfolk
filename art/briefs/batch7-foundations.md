# Art batch 7: built terraces on slopes, and the mountain depot (from the art director thread)

## Worker V: stepped foundation skirt (art plus a small renderer change)

Playtest complaint: on mountain slopes, buildings stand on a tall plain stone pillar. The renderer (`packages/renderer/src/three/entities.ts`, `stand()` with `PLINTH_MIN`/`PLINTH_SINK` and `this.lib.plinth()`) levels each building at the highest ground under its footprint and fills the drop with one box scaled to the depth. Make that drop read as a **built terrace**: dry-stone courses that step out a little as they go down, with steps up to the door.

Art (kind `prop`, in `art/assets/props/`, palette stone colours, soft low-poly, weathered like the buildings):
- `foundation-course`: one course of dry-stone walling, 1 x 1 world units in plan (the renderer scales x/z to the footprint), about 0.15 tall, with irregular stones on the outer faces only (no top/bottom faces needed where courses meet). 4 variants, so stacked courses don't repeat.
- `foundation-cap`: the top course under the building, a flat rim with slightly bigger capstones and a little overhang, plus a few grass tufts or moss on the edge. 2 variants.
- `foundation-steps`: one course of stone steps, about 0.3 wide, the height of one course, the stepping direction -z (front). The renderer stacks one per course in front of the door, so the door is reachable from the ground. 2 variants.
- Keep each under 300 tris; these are instanced in quantity. Reference images via build.py, plus `art/reference/extra/foundation-demo.jpg`: a mock terrace 4 courses deep under a woodcutter, with the steps at its door.

Renderer: replace the scaled box with stacked courses (`ceil((depth + PLINTH_SINK) / courseHeight)`), from the cap down. Each lower course is 4% wider in x and z (a batter), and the variant is picked by a hash of tile and course index. Add the steps column at the building's `door` socket (turned with the building), only when depth > `PLINTH_MIN`. Keep it instanced (one pool per model), with no per-frame work. Add a test for the course count and batter. Show it in the game on a slope: `/debug.html` terrain presets (steep, ridge) on the woodcutter, depot and HQ, at a few turns. Save `art/reference/extra/foundation-ingame.png`. Stop the dev server when done.

Branch `art/b7-v-foundations` from `origin/main`. Read the "Common" section of `art/briefs/batch4.md`. Report to the coordinator. Merging to main needs Emuel's OK, via the art director.

## Worker W: mountain depot (art)

Role: a mountain-only small depot (area 5, storage 40, 3 porters; upgrades to area 6/80/5), costing 2 planks + 5 stone. It's the stepping stone that carries ore out of the ranges. It should read as a **rugged stone-and-timber waystation**, clearly a depot (same family as `depot-0..2`: the depot sign, the porters' bench, the cart) but mountain-built: dry-stone walls, a steep slate or shingle roof weighted with stones, a sheltered loading porch, a pack-frame rack, a lantern, maybe a small cairn with the player pennant. It must not be confused with the lowland depot or with the mines.

- Ids (from the code thread, branch `claude/mountain-depot`): `mountain-depot-0` (level 0) and `mountain-depot-1` (the upgrade: bigger store and more porters, so a bit larger, with a second shed or a taller store). The renderer falls back to `depot-0` until they exist (`packages/renderer/src/three/standing.ts`). Footprint like every building: 1 tile plus the levelled yard, door on a neighbour picked by rotation, and the player can turn it, so the backs matter. It only stands on mountain terrain, up to slope 4, so it often sits high on worker V's terraces. Give it a rough rock-and-dry-stone footing of its own so it looks bedded into the mountain. Small size, 6 variants, construction stages 0-5, life markers (hearth smoke, lantern glow), backs and sides per "Every side counts", sockets like the depots (door, entry, the stock sockets the code needs).
- Icon: `mods/base/art/icons/mountain-depot.png` is currently a copy of depot.png and marked as a placeholder in `icons/index.json`. Add `mountain-depot` to `ICONS` in `art/tools/icons.py` (and take it off the placeholder list there), then render it. It's in the Logistics build tab after Depot.
- Branch `art/b7-w-mountain-depot` from `origin/main`. Same "Common" rules. Report to the coordinator.
