# Art batch 10: guard tower, watchtower, barracks and soldiers (from the art director thread)

Context: the game now has land (territory). A **guard tower** (on main) claims land around it while one unarmed guard stands in it. On branch `claude/soldiers` (not merged yet), the **barracks** trains soldiers (1 settler + 1 weapon, 3 days, one at a time), and a **watchtower** claims a much wider ring (radius 15 vs 9) while it holds 2 to 4 soldiers. Design: https://claude.ai/artifact/77rPcxEKPTR3PJFxeDs97q. Wild raiders (camps and raiders) follow in a later batch; soldiers will fight them.

Today all three buildings are stand-in placeholder boxes (`mods/base/assets.json` entries with a `$note`), and the icons are marked as placeholders in `mods/base/art/icons/index.json`. Branch everything from `origin/art/director-military` (= `claude/soldiers` plus this brief), so the ids, the build menu and the stand-ins are all there.

## The family rule (read this first)

| Building | Reads as | Cost / feel | Must NOT |
|---|---|---|---|
| **guard tower** (`guard-tower`) | the earliest lookout: tall, light, rough timber | 2 planks + 1 stone; the tallest thing in an early village | look like a fort; have weapons racks |
| **watchtower** (`watchtower`) | a real defensive tower: clearly **stronger** than the guard tower | 4 planks + 4 stone + soldiers; Hamlet era | be just a scaled-up guard tower |
| **barracks** (`barracks`) | a drill hall / soldiers' lodge where settlers become soldiers | 4 planks + 4 stone + 2 bricks | look like the porter lodge (long low bunkhouse) or a house |

All three are military, so they share a mark that nothing else has: a **shield-shaped board in player colour** (the guard tower may have only a pennant). Save `art/reference/extra/military-family.jpg`: guard-tower, watchtower, barracks, porter-lodge, house-0 in a row, same scale and light, plus a second row seen from 60°.

## Worker G: `guard-tower`

- One tile with a door, like the woodcutter's hut. Open timber lookout on four braced legs set on stone footings, a ladder up one side, a railed platform with a small steep thatched or shingle roof, a lantern hanging under the roof (`a.fire(0.4)` + `glow_0`, radius 0.5; the renderer lights it while the tower is manned: `lit: 'working'`), and a small pennant on the roof peak (`_MOVE` + `hub_0`, motion `windward`, player colour). The door is a small hut or a hatch at the foot of the ladder with a woodpile or bench.
- Sockets: `door`, `entry`, `guard_0` and `guard_1` on the platform floor, facing out (yaw = the direction they look; the code will later stand 1 or 2 guards there), `glow_0`, `hub_0`. No goods, so `no_stock: True`.
- Must read as a lookout from default zoom and among pines (a taller roofline than the trees nearby at play zoom is fine; make it the tallest building in the base set short of the watchtower).
- Size small, 6 variants, stages 0 to 5 (legs, then platform, then roof), backs and sides per "Every side counts".
- Icon: add `guard-tower` to `ICONS` in `art/tools/icons.py`, render it, take it off the placeholder list there.
- Drop the stand-in: remove the `guard-tower` entry with its `$note` from `mods/base/assets.json` once the model is in the manifest (check the building still draws in `/debug.html`).

## Worker H: `watchtower` and `barracks`

**Watchtower** (size small or medium: check the footprint the code gives it in `mods/base/mod.json` → `military` / the building kinds).
- A stone-footed tower that looks like it could be held: a dry-stone or dressed-stone lower storey (like the Charter's stonework, rougher) with a heavy timber upper storey that overhangs, a crenellated or palisaded fighting platform, a shingle roof, arrow-slit windows, a strong door at the top of a few steps. Clearly taller and much heavier than the guard tower, with the military shield board in player colour and a proper banner on a pole (`_MOVE` + `hub_0`, `windward`).
- Life: a lantern/brazier on the platform (`a.fire(0.5)` + `glow_0`), one hearth `smoke_0` (soldiers live there), lit slit windows via `a.wnd`. The renderer lights it while soldiers are there (`lit: 'working'`).
- Sockets: `door`, `entry`, `guard_0`..`guard_3` on the platform (4 soldiers max), `glow_0`, `smoke_0`, `hub_0`, and an `in_0` near the door for the food and weapons the porters bring.
- 6 variants, stages 0 to 5, backs and sides.

**Barracks**
- A drill yard building: a sturdy timber hall on a stone base with a covered **training yard** in front (a straw practice dummy on a post, a weapons rack with spears, a few shields leaning on it, a chopping-block-style target), the military shield board over the door, a banner. Wider than deep but taller and squarer than the porter lodge; must not have the lodge's row of bunk windows.
- Life: hearth `smoke_0`, lit windows, a yard lantern `glow_0` (`a.fire(0.4)`).
- Sockets: `door`, `entry`, `in_0` (weapons arrive), `in_1` (food), `work_0` at the dummy (the trainee works there), and `out_0` where a finished soldier steps out.
- 6 variants, stages 0 to 5, backs and sides.

Both: icons in `ICONS` (`watchtower`, `barracks`), take them off the placeholder list, drop their stand-in entries in `mods/base/assets.json`.

## Worker S: the soldier and the guard (settler rig)

Soldiers and guards are settlers in the code, so they use the one settler rig and VAT clips (`art/assets/settlers/`, `art/tools/vat.py`, `mods/base/assets.json` → `jobs`). Read `art/briefs/batch5-settlers.md` first (what went wrong with the miller and the VAT shards, and how it was checked).

- `hat-soldier`: a simple iron cap or kettle helmet with a player-colour plume or band. `tool-spear`: a spear about 1.4 × the settler's height, held in the tool socket, with a small iron head. `shield-round`: a small round wooden shield with an iron boss and a player-colour face. Ask the art director (via the coordinator) before adding a socket: if the rig has no back or off-hand socket, put the shield on the hat's attach (slung at the back) or propose a `back` socket in `vat.py` with the reason.
- `hat-guard`: the guard tower's unarmed watchman: a hood or felt cap, and `tool-horn` (a horn on a strap, or a lantern staff). Not a soldier at a glance.
- New clips in `vat.py`: `stand-guard` (in place, spear upright, slow look left and right, 24 frames, loops) and `march` (walk with the spear on the shoulder; travel like `walk`). Keep the rest mesh unchanged so existing clips still line up; rerun the bake.
- Jobs in `mods/base/assets.json`: `soldier` → `hat-soldier` + `tool-spear`, `guard` → `hat-guard` + `tool-horn`. Use the job names the code uses: check `packages/military` and `packages/territory` on this branch; if the renderer has no soldier walkers yet, say so in the report and stop at the assets. The renderer wiring is the code side's job.
- Check in game with `art/tools/settler_shots.mjs` (in-game settler sheets, needs `npm run dev`): a soldier standing guard, marching and idle, front, side and back, next to a porter and a woodcutter, day and night. Save `art/reference/extra/soldier-sheet.png`. Stop the dev server when done.

## Common

- Read the "Common" section of `art/briefs/batch4.md` (but branch from `origin/art/director-military`), `art/ASSET_SPEC.md`, and the reference images of the neighbours named above.
- Emuel's rule: every asset has an up-to-date reference image (build.py), plus the `-alive` and `-turns` pictures build.py makes, plus the sheets named above. Copy all review pictures to `/mnt/project-files/art/review/`.
- In-game check for G and H: `/debug.html` with the building flat and on the steep preset, day and night, manned and empty. Save `art/reference/extra/<id>-ingame.png`. Stop the dev server when done.
- Branches: `art/b10-g-guard-tower`, `art/b10-h-watchtower-barracks`, `art/b10-s-soldier`. Report to the coordinator: branch + commit, ids, tri counts, sockets, effects, the sheets, anything the code side must wire up. Merging to main needs Emuel's OK, via the art director.

# Batch 10b: raiders (from the art director thread, after the raiders code thread's answer)

The raiders code (thread "Build wild raiders", branch `claude/raiders`, not merged) adds wild raider camps that raid the player's town from year 4, and soldiers that fight them. Design: https://claude.ai/artifact/6TTMEeqydQ5rPjRoMsu2E5. What the code looks up:

## Worker C: `raider-camp` and `raider-camp-burnt`

- `raider-camp`: one building on one tile, **not turned** (no rotation, but still make it read from every side), no levels, no construction stages needed (camps appear whole: set the whole model at stage 5 and say so in META with a note; if build.py insists on stages, ask the art director rather than faking them). A rough, menacing camp that is clearly *not* the player's: two or three hide-and-pole tents or lean-tos, a crude stake palisade on part of the edge, a central fire pit (`a.fire` + `glow_0` + `smoke_0`, kind `hearth`, a bit dense), a skull-less but hostile marker: a tall pole with tattered dark-red rags and antlers. Dark, weathered palette: smoke-blackened hide, grey-brown poles, no player colour, no glowing windows (`no_windows: True`).
- The fire is lit only while raiders are home: the renderer drives it like a working state.
- **Leave room for the stolen heap**: the code draws normal goods piles on the camp's tile. Keep the middle-front clear and give `out_0`..`out_5` pile sockets there, on bare ground.
- `raider-camp-burnt`: the same camp after soldiers burnt it: collapsed black tent frames, charred stakes, scattered ash patch, a thin last wisp of `smoke_0` (low rate), no fire, no glow. It stays on the ground a while, so it must read as dead at a glance.
- Sockets: `door` and `entry` (raiders go in and out: use the camp's open side), `glow_0`, `smoke_0`, `out_<n>`. 6 variants each. Must not be mistaken for any player building at play zoom, by day or by night. Save `art/reference/extra/raider-camp-ingame.png` (camp lit, camp unlit, burnt, near a forest edge) and `art/reference/extra/raider-camp-vs-town.jpg` (camp next to a house-0, a guard tower and a porter lodge).
- Icons: `raider-camp` in `ICONS` (for the alert list and map legend).
- Branch `art/b10-c-raider-camp` from `origin/art/director-military`.

## Worker F: the raider figure and combat clips (settler rig, AFTER worker S lands)

Start from the art director's branch once S's soldier is merged into it (the coordinator tells you), because both of you touch `art/tools/vat.py` and the settler sockets.
- `hat-raider`: a shaggy fur hood or a horned leather cap, dark, no player colour. `tool-club`: a knotted wooden club with an iron band (or a rough axe-club), clearly unlike `tool-spear` at play zoom. Optionally a dark hide cloak on the `back` socket (S adds it). Job `raider` in `mods/base/assets.json` → `hat-raider` + `tool-club` (replace the stand-in hat-woodcutter/tool-axe).
- Clips (keep the rest mesh unchanged, rerun the bake): `attack` (loop, about 1 s, a two-handed overhead or side swing that reads with both a spear thrust and a club; check both), `fall` (once, 1 s, ends lying on the ground, origin stays on the ground, nothing below it), `hit` (once, about 0.4 s, a flinch back; nice to have). Raiders reuse `walk`, `walk-carry` and `idle`; soldiers reuse `stand-guard` and `walk`.
- Sheet: `art/reference/extra/combat-sheet.png` via `art/tools/settler_shots.mjs`: soldier vs raider, attack, hit and fall frames for both, plus a raider walking with loot, day and night. Stop the dev server when done.
- Branch `art/b10-f-raider` from `origin/art/director-military` (after S).

Common rules as for batch 10 above. Report to the coordinator.
