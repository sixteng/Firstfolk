# Art batch 8: warehouse and porter lodge (depot add-ons, from the art director thread)

Context: Emuel approved splitting the depot into add-on buildings (code thread "Split depots into warehouses and porter lodges", branch `claude/depot-addons`). Two new single-tile buildings, **no levels**, that the player builds inside a depot's network. The game shows them with stand-ins until this art lands: `depot-2` + the depot icon for the warehouse, `house-0` + the house icon for the lodge (`packages/renderer/src/three/standing.ts` and `STAND_INS` in `packages/game/src/ui/icons.ts`).

One worker (X) does both, so they read as one family with the depots.

## The family rule (read this first)

The player must tell these apart at play zoom, from any of the 6 turns:

| Building | Reads as | Has | Must NOT have |
|---|---|---|---|
| depot-0..2 (exists) | open storage shed + pallet yard, porters' hub | depot sign, porters' bench, hand cart, yard pallets | |
| **warehouse** | a big **closed** store: Nordic raised storehouse / barn | stone stilts or plinth, heavy plank walls, a deep roof, a ramp up to wide double doors, a hoist beam, a few sacks/barrels under the eaves | no porters' bench, no cart, no chimney, no lit windows (nobody lives or works there), no open yard of pallets like a depot |
| **porter lodge** | a **long, low bunkhouse** for carriers | a row of small windows (one per bunk, 4), a pack-frame / carrying-yoke rack on the front wall, sacks and boots by the door, a bench and a wash trough, the depot sign's porter emblem in player colour | must not look like a cottage (house-0..2 are compact, steep, one door + garden); no storage piles |

Note `depot-2` is already a "two-storey warehouse with a hoist". The new warehouse must not be a bigger depot-2: closed, raised and heavy instead of open and yard-based, and noticeably taller-roofed than the depots. Look at `art/reference/depot-*.jpg` and `house-*.jpg` side by side with your renders before reporting, and save a comparison sheet `art/reference/extra/depot-family.jpg` (depot-0, depot-2, warehouse, porter-lodge, house-0 in a row, same scale and light).

## Worker X: `warehouse` and `porter-lodge` (art)

**Warehouse** (art id `warehouse`, size `small` like the depots, 1 tile plus the levelled yard): stores about 200 goods, no workers.
- Silhouette: raised storehouse on squat stone stilts or a dry-stone plinth, upper floor slightly overhanging, steep long roof (shingle or turf) with a deep overhang, a timber ramp to wide double doors (the `door` socket at the ramp foot), a hoist beam with pulley and rope over a loft hatch.
- Stock: goods are shown on `out_<n>` pallet sockets like the depot (the renderer stacks stock on `out_${slot}`, see `entities.ts`). Give 8 `out_<n>` sockets: some under the eaves/ramp sides, some in the open doorway, none blocking the door path. Don't bake stock. Confirm the slot count against `claude/depot-addons` (`logistics` config) through the coordinator if it differs.
- Life: no smoke. One door lantern (`a.fire(0.4)` + `glow_0`, radius 0.5) so it isn't a black block at night; that's its whole night look. If you add the hoist rope as a moving part (`pump`), ask the coordinator whether the renderer can drive it for a building with no workers (state "goods moving"); otherwise leave it still.

**Porter lodge** (art id `porter-lodge`, size `small`): bunks for 4 porters.
- Silhouette: long and low (clearly wider than deep, lower roof pitch than the houses), log or plank walls, 4 small shuttered windows in a row on the long side, door at one end of the long side, a porch roof over a bench.
- Props: wall rack with pack frames and a carrying yoke, sacks, a pair of boots, a wash trough or water butt. Porter emblem (the depot sign's mark) on a board in player colour.
- Life: hearth smoke from one chimney (`smoke_0`, kind `hearth`) and the 4 windows glow at night (windows via `a.wnd` as usual; the renderer lights them while porters are home). Door lantern with `glow_0` like the depots.

**Both**:
- Construction stages 0-5, 6 seeded variants, palette only, player colour on a sign/banner, sockets `door`, `entry` (and the warehouse's `out_<n>`). Backs and sides per "Every side counts" in `art/ASSET_SPEC.md` (the player can turn them). Their own stone footing so they sit well on batch 7's terraces.
- Icons: add `warehouse` and `porter-lodge` to `ICONS` in `art/tools/icons.py` (variant 0 of each, framed like the depot icon), render them to `mods/base/art/icons/`, and `icons.py --check` must pass. They go in the Logistics build tab next to Depot.
- In-game check: run `/debug.html` with both models (on flat ground and on the steep preset) and save `art/reference/extra/depot-addons-ingame.png`. Stop the dev server when done.
- Leave `standing.ts` and `STAND_INS` alone: removing the stand-ins happens on the code branch once both are merged.

Branch `art/b8-x-depot-addons` from `origin/main`. Read the "Common" section of `art/briefs/batch4.md` (start from `origin/main`, not batch 4). Report to the coordinator: branch + commit, tri counts, sockets, effects, the family sheet. Merging to main needs Emuel's OK, via the art director.
