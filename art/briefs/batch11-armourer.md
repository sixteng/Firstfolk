# Art batch 11: the armourer and armour (from the art director thread)

Context: the code thread "Build the armourer at Village" (branch `claude/armourer`, not merged yet) adds a Village-era workshop, the **armourer** (1 worker, 4 planks + 4 stone + 3 bricks), that makes the good **armour** from 1 iron + 2 leather. Soldiers wear it (one each) and survive one more wound. Design: https://claude.ai/artifact/DnFtzEuC7jUneYoMGigKNU. Until this art lands, the code uses stand-ins.

## Worker A: `armourer` (building) and `armour` (good)

**Armourer** (art id `armourer`, size small, like the toolsmith and weaponsmith).
- It's the third smithy in the set, so it must not be confused with `toolsmith` or `weaponsmith` (look at their reference images and keep them side by side while you work). What makes it an armourer: it works **iron and leather together**. Show both:
  - a wooden armour stand (a mannequin on a post) out front wearing a mail shirt with a leather jerkin, the job's "sign" at play zoom;
  - a leather side: hides stretched on a frame, a cutting table with straps and buckles;
  - an iron side: a small forge with a riveting anvil (smaller than the smiths' big anvils), a rack of helmets or mail on pegs.
- A stone ground floor (it costs bricks, so a brick chimney stack or brick band is welcome, the only brick-built workshop look so far), timber upper part, a shingle roof. The military shield board (`art/tools/parts/garrison.py` → `shield_board`) is NOT used: this is a workshop, not a garrison; use the usual workshop sign in player colour, with an armour (cuirass) motif.
- Life: forge fire (`a.fire` + `glow_0`), one hearth/soot `smoke_0` from the brick chimney, `spark_0` at the riveting anvil (like the smiths), lit windows. Optional moving part: bellows (`_MOVE` + `hub_0`, `pump`).
- Sockets: `door`, `entry`, `in_0` iron, `in_1` leather, `out_0` armour, `work_0` at the anvil (the worker hammers there: the smiths' `work-hammer` clip), `ext_0`..`ext_3` like every workshop (see `art/tools/parts/extensions.py` `EXT_SOCKETS`; check the placeholder box fits in the top view), plus the life sockets.
- 6 variants, stages 0 to 5, backs and sides per "Every side counts".
- Icon: add `armourer` to `ICONS` in `art/tools/icons.py`, render it.

**Armour** (art id `armour`, kind `good`, like the others in `art/assets/goods/`).
- A folded mail shirt with a leather cuirass or jerkin on top, maybe an iron cap beside it. It must read differently from `weapons` (blades), `tools` and `leather` at play zoom: grey ring texture plus brown leather, in a compact stack. Include the pile picture `art/reference/extra/armour-pile.jpg` like the other goods, and the icon (`ICONS`).

**Sheets**: `art/reference/extra/smithy-family.jpg` (toolsmith, weaponsmith, armourer in a row, front and 60°, day and night) and `art/reference/extra/armourer-ingame.png` (via `/debug.html`, flat and steep, day and night, working and idle). Stop the dev server when done.

**Stand-ins**: if `claude/armourer` is on main by the time you finish, remove its stand-in entries for `armourer` (and `armour` if any) from `mods/base/assets.json` and its placeholder flags in `mods/base/art/icons/index.json`. If not, leave them and say so; whoever merges second drops them.

## Common

- Branch `art/b11-a-armourer` from `origin/main` (def4ce5 or later). Read the "Common" section of `art/briefs/batch4.md` (but branch from main), `art/ASSET_SPEC.md`, and the references of the toolsmith, weaponsmith, leather, weapons and tools.
- Emuel's rule: every asset has an up-to-date reference image (build.py), plus the `-alive` and `-turns` pictures build.py makes, plus the sheets above. Copy all review pictures to `/mnt/project-files/art/review/`.
- Report to the coordinator: branch + commit, tri counts, sockets, effects, the sheets, anything the code side must wire up. Merging to main needs Emuel's OK, via the art director.
