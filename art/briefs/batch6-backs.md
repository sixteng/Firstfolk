# Art batch 6: every side counts (from the art director thread)

Buildings now turn in 60-degree steps on their hex (Emuel approved; on main), and the camera never turns, so backs and sides show in the game. In-game rotation sheets for all buildings x 6 turns: `/mnt/project-files/art/review/rotation/sheet-1..4.png`, and `/debug.html` has a "turned N°" picker.

## What the review found

- **Backs look alike.** Turned 120 to 240 degrees, the woodcutter, forester, house, toolsmith, weaver, bakery, butcher, tannery, woodworker, depot, fisher, quarry and pig farm all become the same plain cottage: a roof plus a blank wall. Their job props all sit on the front.
- **The player colour is often only on the front.**
- **The mill sails vanish behind the tower from 120 to 240 degrees.**
- **The mines are only a rock pile from behind.** The prospector's back is a bare tent.
- Good from every side already: the smelter, kiln, HQ, trade house, sheep farm, charcoal burner, clay pit, well, salt works, brewery, smokehouse, weaponsmith and sawmill. They only need a check, plus the player colour where it's missing.

The rules are now in `art/ASSET_SPEC.md`, section "Every side counts". `build.py` renders `art/reference/extra/<id>-turns.jpg` (variant 0 at the six turns) for every building it builds.

## Common

Read the "Common" section of `art/briefs/batch4.md` (repo `sixteng/Firstfolk`, bpy venv, build.py, no PRs, reference images mandatory, palette only, `p.mark()/p.since()`, keep fires clear of work spots). Start from `origin/art/director-batch6`. Don't change footprints, sockets, silhouettes from the front, or existing life markers. Add detail to the sides and back, staying inside the tri budget and the REACH limit (move things rather than grow the footprint). Every variant must work, not only v0. Check each building's `-turns.jpg` and, if you can, the in-game "turned N°" picker in `/debug.html` (stop the dev server when done). Report to the coordinator with branch, commit and the turns pictures.

## Worker S: cottages and workshops

`house-0`, `house-1`, `house-2`, `woodcutter`, `forester`, `woodworker`, `toolsmith`, `weaver`, `bakery`, `butcher`, `tannery`. Branch `art/b6-s-cottages`.

Give each a back that says its job. Examples: a log stack and splitting block behind the woodcutter, the sapling bed wrapping round to the side or a second seed bed behind the forester, plank racks and a sawhorse behind the woodworker, a quench barrel and scrap pile behind the toolsmith, hanging cloth or a dye vat behind the weaver, the oven flue plus a firewood stack behind the bakery, a smoke rack or hanging hams behind the butcher, hide-stretching frames behind the tannery. Houses get a vegetable patch, a washing line or a lean-to woodshed, one per variant by index. Add a gable or ridge pennant in the player colour where the player colour isn't visible from every side.

## Worker T: yards and sheds

`depot-0`, `depot-1`, `depot-2`, `fisher`, `quarry`, `pig-farm`, `prospector`, `farm`, plus a check of `sawmill`, `smokehouse`, `brewery`, `weaponsmith`, `sheep-farm`, `salt-works`, `well`, `kiln`, `smelter`, `charcoal-burner`, `clay-pit`, `trade-house` and `hq` (only the player colour from every side, plus fixes if a turn reads badly). Branch `art/b6-t-yards`.

Depots: crates and a cart at the back as well, a loading door on the gable, and the depot sign readable from the back. Fisher: a net-drying rack and a smoke barrel on the back, the boat visible from more turns. Quarry: block stacks and the hoist visible over or beside the hut. Pig farm: the sty fence wraps round, and a trough at the back. Prospector: a pick rack, a sample-sack pile or a sieve at the back of the tent, and the canvas tied with visible ropes. Farm: a hay rick or a plough behind the barn.

## Worker U: mill and mines (art plus a small renderer change)

`mill`, `coal-mine`, `iron-mine`. Branch `art/b6-u-mill-mines`.

- **Mill sails face the wind.** A real mill turns its cap into the wind, so the sails should never hide behind the tower. Tag the cap and sails as one moving group (`_MOVE`, hub at the tower axis) with `effects` `{"motion": "windward"}` plus the existing sail spin on its own hub. In `@game/renderer`, add the `windward` motion: those parts turn about the vertical hub axis so they always face one world wind direction (towards the camera's side, e.g. a south wind), whatever the building's turn. The sail spin is applied first, in the cap's frame. Keep the change small, with a test, and show the mill at all six turns in-game (art/reference/extra/mill-turns-ingame.png). If that gets big, stop and tell the art director.
- **Mines from behind:** the rock mound's back and sides get the coal seam bands or rust streaks too, plus a ventilation shaft with a little roof, a ladder or a spoil chute visible from behind, and the headframe/windlass placed so it shows over the rock from most turns. Note: the coordinator is raising with Emuel whether mines, quarries and fishers should turn automatically (adit out of the mountain, jetty to the water) instead of by player choice, so a perfect back matters less if that is decided; still give them a readable one.
