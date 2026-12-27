# Art backlog (basics first)

Owned by the art director thread. Status: `todo`, `wip`, `review`, `done` (= Emuel signed off).
Each asset follows `art/ASSET_SPEC.md`. Ids match `mods/base/production.json` where one exists.

## Batch 0: pipeline and reference (art director)

| asset                                                                                | status | notes                          |
| ------------------------------------------------------------------------------------ | ------ | ------------------------------ |
| build pipeline (`build.py`: variants, stage tags, sockets, checks, reference images) | done   |                                |
| `woodcutter`                                                                         | done   | reference building, 6 variants |

## Batch 1: the basics

| worker             | assets                                                                                                                                                                                  | notes                                                                |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| A. Nature          | `tree-leafy`, `tree-pine` (4 growth stages each + felled stump, seasons), `bush`, `rock` (small), `stone-outcrop` (quarry source, 4 depletion stages), `grass-tuft`, `flowers`, `reeds` | north biomes need pines and bare winter trees                        |
| B. Goods           | all 27 goods: one carried unit each + a `stack` rule for piles; icon renders                                                                                                            | each good its own hue family and silhouette                          |
| C. Settler         | base settler (skin/hair/body variants), sockets `carry`/`hat`/`tool`, professions by hat + tool, poses: idle, walk, carry, work                                                         | animation format agreed with the renderer thread                     |
| D. Core buildings  | `depot-0`, `depot-1`, `depot-2` (start depot = level 0 + HQ dressing?), `house-0`, `house-1`, `house-2`                                                                                 | depot and house levels grow visibly                                  |
| E. First producers | `sawmill`, `quarry`                                                                                                                                                                     | sawmill: saw-pit or water wheel readable; quarry: stone cutting yard |

## Batch 2: food and cloth (briefs: art/briefs/batch2.md)

| worker                 | assets                                                              |
| ---------------------- | ------------------------------------------------------------------- |
| F. Water, fish, fields | `well`, `fisher`, `farm`, `field-wheat-0..3`, `field-wheat-stubble` |
| G. Bakery and brewing  | `mill`, `bakery`, `brewery`, `smokehouse`, `salt-works`             |
| H. Animals and cloth   | `pig-farm`, `butcher`, `sheep-farm`, `weaver`, `tannery`            |

## Batch 3: industry and trade (briefs: art/briefs/batch3.md)

| worker              | assets                                               |
| ------------------- | ---------------------------------------------------- |
| I. Earth and fire   | `clay-pit`, `kiln`, `charcoal-burner`                |
| J. Mines and metal  | `coal-mine`, `iron-mine`, `smelter`                  |
| K. Smiths and trade | `toolsmith`, `weaponsmith`, `trade-house`, `caravan` |

## Later

`builders-hut`: done (mast crane with a hanging roof truss; replaced the woodworker stand-in).

Military / supply-warfare buildings and units, path-wear ground decals, UI icons for buildings, map-zoom building icons, compressed exports, LODs.

## Polish follow-ups

- ~~`coal-mine`: make the black seam bands stronger so they read at game zoom.~~ Done in batch 4 (O): darker, wider bands in the rock face, bigger coal lumps.
- ~~`coal-mine`, `iron-mine`: the seam and rust slabs float on bare rock at construction stages 0-1; tie them to the finished rock or show them only from stage 2.~~ Done in batch 4 (O): lumps show from stage 2.
- ~~`iron-mine`: the ore stamp reads as a slatted crate from above; give it a visible stamp beam or cam.~~ Done in batch 4 (O): tall stamp stems through a guide beam with iron bands, cams on the shaft; stamps pound in turn.
- ~~`trade-house`: the wagon bay roof reads weakly from the game camera; give it a stronger colour or pitch.~~ Done in batch 4 (O): steeper pitch, and always the other material from the main roof (thatch next to tile, tile next to thatch).
- `weaponsmith`: tall enough that its review sheet rows overlap; give tall buildings more row spacing in render_sheet.
