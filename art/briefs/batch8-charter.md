# Art batch 8b: the Charter (from the art director thread)

Context: the code thread "Build the Charter and move Eras into the game" (branch `claude/charter-eras`, not merged) adds the **Charter**: one per player, built only in the HQ network, usually right next to the HQ. The player fills it with big mixed orders in three tiers (Founding, Market, Town charter: planks, stone, bread, fish, cloth, tools, bricks, beer, leather, iron); each finished tier unlocks depot levels and counts toward the next era. It's the settlement's civic goal, so it should feel like a **crown office / charter house**: the place where the settlement earns its rights. Today the game shows a placeholder (a scroll with a red seal).

## Worker Y: `charter` (art)

Art id `charter`, kind `building`, size `small` (1 tile plus the levelled yard, like the depots; confirm in `claude/charter-eras` if it differs). Construction stages 0-5, 6 seeded variants, backs and sides per "Every side counts" (the player can turn it).

**Read as**: the most "official" building in a timber village, smaller than the HQ longhall but finer than anything else. It must not read as a house, the HQ or the trade house.
- Dressed-stone ground floor (the only squared, mortared stone in the base set so far; keep it weathered), timber upper floor or gable with carved bargeboards, a steep roof with a small open bell turret or cupola on the ridge.
- A short flight of steps up to a double door under a little portico, a big hanging banner in player colour, and a crest board over the door with a seal motif (the red wax seal from the placeholder is a nice link: a big painted seal in palette red).
- A notice board by the door with pinned parchments, a clerk's lectern or small desk on the porch.
- Delivery side: a goods hatch or loading bay at the side or back with a set of scales, where the orders arrive. Not a depot yard: no pallets, no cart.

**Tier banners (sockets now, wiring later)**: add sockets `tier_0`, `tier_1`, `tier_2` for three pennant poles along the front (or the roof ridge), and a separate prop `charter-pennant` (kind `prop`, about 0.5 tall, player-colour pennant on a pole, `windward` motion via `_MOVE` + `hub_0`, 2 variants). The idea: the renderer plants one pennant per finished tier, so you can see from the map how far each player's charter is. Wiring that up is the code thread's call; the art just has to be ready. Show all three in `art/reference/extra/charter-tiers.jpg` (0, 1, 2, 3 pennants side by side).

**Busy state**: the renderer already drives "working" buildings. While goods are arriving: the clerk works at `work_0` (the lectern), the windows and the door lantern are lit, and the banner moves (`windward`). Give it `glow_0` at the door lantern (`a.fire(0.4)`), lit windows via `a.wnd`, and one hearth chimney (`smoke_0`, `hearth`, low rate). No sparks, no extra effects; it's an office, not a workshop.

**Sockets**: `door` (step foot), `entry`, `work_0` (lectern), `in_0`..`in_3` at the goods hatch for doorstep piles (the renderer draws doorstep piles at sockets; confirm the names the charter code uses through the coordinator), `tier_0..2`, `smoke_0`, `glow_0`.

**Icon**: add `charter` to `ICONS` in `art/tools/icons.py` (variant 0, framed like the other buildings), render it, `icons.py --check` must pass. It replaces the scroll placeholder (the code side swaps it in after merge; don't touch `standing.ts` or `STAND_INS`).

**Check in the game**: `/debug.html` with the charter next to the HQ, on flat ground and on the steep preset, day and night. Save `art/reference/extra/charter-ingame.png` and a family sheet `art/reference/extra/civic-family.jpg` (hq, charter, trade-house, house-1, depot-1 in a row, same scale). Stop the dev server when done.

Branch `art/b8-y-charter` from `origin/main`. Read the "Common" section of `art/briefs/batch4.md` (start from `origin/main`, not batch 4). Report to the coordinator: branch + commit, tri counts, sockets, effects, the sheets. Merging to main needs Emuel's OK, via the art director.
