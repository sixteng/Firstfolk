# Performance

How fast Firstfolk's simulation and renderer run, how to measure them, and what has been made faster.

## Measuring

- **In game:** press F3 (or Settings → Graphics → Performance) for the performance overlay. It shows:
  - FPS and frame time;
  - render CPU time by part (terrain, buildings, settlers, effects, overlays, submit);
  - time spent applying snapshots;
  - draw calls and triangles;
  - tick time per module, which the worker measures only while the overlay is shown and never hashes;
  - snapshot and hash cost, and how long a snapshot takes to reach the main thread.

  Firefox rounds `performance.now()` to whole milliseconds, so single readings there are coarse. Averages over a second still mean something.

- **Simulation, headless:** `npm run bench`. It plays a stress town, made with construction off and cheat stock, at three sizes:

  | Scale  | Depot grid | Settlers |
  | ------ | ---------- | -------- |
  | small  | radius 1   | 20       |
  | medium | radius 3   | 150      |
  | large  | radius 5   | 600      |

  It warms up for six days, then times 600 ticks. Options: `--scale small|medium|large`, `--ticks`, `--warmup`, `--seed`, `--json`.

- **Renderer:** `debug.html?stress=500&standin=1` draws a dense town of stand-in models. `gallery.bench()` in its console measures frame and render CPU time.

## Simulation (npm run bench, seed 3, ms per tick)

|                         | small before | small after | medium before | medium after |  large before | large after |
| ----------------------- | -----------: | ----------: | ------------: | -----------: | ------------: | ----------: |
| buildings / depots      |       54 / 9 |      54 / 9 |      230 / 41 |     230 / 41 |      510 / 89 |    510 / 89 |
| **step**                |    **0.099** |   **0.082** |     **0.723** |    **0.341** | **16.4–25.4** |   **1.661** |
| slowest step            |              |       0.959 |               |        1.785 |          41.0 |       5.584 |
| logistics               |        0.049 |       0.046 |         0.593 |        0.244 |     16.1–25.2 |       1.392 |
| production              |        0.043 |       0.030 |         0.117 |        0.087 |         0.275 |       0.249 |
| snapshot build          |        0.026 |       0.019 |          0.06 |        0.042 |         0.112 |       0.104 |
| copy to the main thread |        0.225 |       0.198 |         0.823 |        0.762 |         1.705 |       1.666 |
| hash (every 10th tick)  |        0.076 |       0.073 |         0.101 |        0.097 |         0.188 |       0.176 |

Notes:

- "Before" is main at b499900 with the profiling hooks added. Two runs of the large town gave 16.4 and 25.4 ms for the step.
- "After" includes the B1/B2 fixes. They change how much cheat stock a depot takes, so the towns are not quite the same game, but they are the same size.

What changed:

1. **Relay paths from a cached link graph.**
   - Before: logistics found the best relay route to each depot with a shortest-path search. Every step of that search recomputed each depot-to-depot link: the area radius, the hex distance (which allocated memory) and two field lookups. It repeated this for every target depot.
   - Now: each network has one matrix of link costs, and the search runs over plain arrays. It visits depots in the same order and breaks ties the same way, so the state hash is unchanged.
   - Large town: 25.4 → 3.5 ms per tick.
2. **Cached paths survive a remade cost field.**
   - Worn paths remake depot cost fields often. Each remake used to throw away every cached path.
   - Now only the remade depot's links are updated in place. Cached paths are dropped only if one of those links actually changed.
   - Hash unchanged. Large town: logistics 2.5 → 1.4 ms per tick.

Both changes were checked with `npm run determinism`: same hashes as before the change, in Node, the worker, Chrome and Edge.

What is left:

- **Copying the snapshot to the main thread** now costs as much as the whole step in the large town: 1.7 ms for 226 KB. Sending only what changed, or more typed arrays as transferables, would cut it.
- **Logistics `assignJobs`** still builds per-tick arrays and sorts. This is about 1.9 s of a 15 s profile, warmup included.
- **Remaking cost fields** after building footprints change mostly happens while towns are being built.

## Renderer (debug.html?stress=500&standin=1, Firefox, WebGPU, 1280×843)

|                                            | render CPU (ms) | frame (ms) | draw calls | triangles |
| ------------------------------------------ | --------------: | ---------: | ---------: | --------: |
| before                                     |           28.38 |         31 |        626 |    20.8 M |
| standing buildings laid out only on change |           13.79 |      22.67 |            |           |
| plus view culling                          |            7.58 |       28.8 |        290 |     3.0 M |
| final (window in front)                    |            6.44 |       16.8 |        290 |     3.0 M |

What changed (renderer commit 46b7426):

- **One draw path for every building kind.** Production buildings, houses, depots, the HQ and trade houses are drawn the same way. Their looks come from one table, `standing.ts`.
- **Standing buildings are laid out only when something changes.** That means a snapshot, the ground, the art, the season, the map, the field stage, or the view moving by 8 tiles. Before, they were laid out every frame. Only workers, builders, walkers and life effects are placed per frame.
- **Buildings off screen are skipped.** The view is padded by a margin of 8 tiles.

Most of what remains is `submit`, the time WebGPU takes to accept the frame: about 5–6 ms in Firefox, for about 290 draw calls. The frame-time rows differ because of the GPU and whether the window was in front. With the window in front, the frame runs at the display's 60 Hz.

## Forest views: shadows and nature draw calls (claude/render-shadows)

Measured in game with the F3 overlay. The scene is seed 3 with the camera over the forest north-east of the start. Firefox, WebGPU, 1280×843, window in front.

| Forest view, zoom 0.72 (shadows on) | before | after |
| ----------------------------------- | -----: | ----: |
| FPS                                 |     34 |    60 |
| frame (ms)                          |   29.0 |  16.7 |
| draw calls                          |   1134 |   181 |
| triangles                           | 22.4 M | 5.7 M |
| panning, median frame (ms)          |   32.0 |  17.0 |
| panning, 90th percentile frame (ms) |   35.0 |  19.0 |

At the start view the numbers move the same way:

| Start view | draw calls | triangles       | FPS        |
| ---------- | ---------- | --------------- | ---------- |
| Zoom 1.0   | 548 → 164  | 10.5 M → 2.75 M | 52–58 → 60 |
| Zoom 1.8   | 512 → 152  | 8.7 M → 1.5 M   | 48 → 59    |

What changed:

1. **Nature is drawn from one pool per model, filled with what is in and round the view.**
   - Before, each chunk had its own instanced mesh per model variant. That made hundreds of draw calls per pass.
   - Each mesh was culled only by a bounding sphere the size of its whole chunk. So the shadow pass, with its own larger box, drew nearly every loaded tree a second time.
   - Now each chunk keeps its instances as matrices. The shared pools are refilled only when the view moves by 6 world units or the chunks change, and they keep only the instances within 14 units of the view.
2. **The shadow map fits the view as the sun sees it.** It used to be a square 1.25 times the view's width. The sun shadow map is now sharper too.
3. **Low nature casts no shadow:** grass, flowers, small bushes, stones and stumps (under 0.3 world units). Shadow-casting is decided from each model's height, so new art follows the same rule.

The step 3 idea, simpler trees far away, isn't needed. The camera is orthographic, so no part of the view is "far", and the view now holds 60 fps at every zoom that has shadows.

## Wheat fields (2026-12-09)

A small town (21 buildings, 5 depots) ran at 28 fps with 400 ms hitches. The cause was the fields that follow the ground (each farm's fields draped over the terrain as one model):

- **Every farm was draped again whenever any map chunk changed** (a tree grew, a path wore in, a pad was levelled anywhere on the map), about once a second in a living town. Draping a farm took about 190 ms.
- Now a farm's fields are draped again only when their own layout, models or the heights under them change. At most one farm is draped per frame; the others keep their last fields until their turn.
- Draping is about 7× faster (190 → 27 ms per farm in headless Chrome): `groundAt` keeps the heights of the last tile it read instead of looking up and allocating them on every call, and the slope for each vertex's normal takes two extra samples instead of four. `groundAt` also serves every settler, tree and pile, so those got cheaper too.

Still the biggest share of the triangles: mature trees (700–1,100 triangles each, about 1,300 on screen in a forested view, drawn twice with the shadow pass).

## An empty map at the start (2026-12-30)

Emuel saw 26 fps before placing the headquarters. Nothing had been built, so everything measured here is land, trees, weather and light.

Frames per second in Chrome with its frame cap off (`--disable-gpu-vsync --disable-frame-rate-limit`), WebGPU, 1920×950, RTX 3070, seed 3 at 17:30. Repeated runs differ by about 3 %.

| Version                               | zoom 1.8 | zoom 1.0 | zoom 0.72 |
| ------------------------------------- | -------: | -------: | --------: |
| 7a8065f (21 December, before weather) |      367 |      215 |       157 |
| 1757d5b (27 December, before weather) |      362 |      213 |       155 |
| 979915a (27 December, with weather)   |      251 |      158 |       117 |
| 8070072 (before this work)            |      247 |      155 |       116 |
| now                                   |      378 |      267 |       210 |

In Firefox at zoom 0.72, per frame:

|                                                   |   before |          now |
| ------------------------------------------------- | -------: | -----------: |
| buffers written to the graphics card              |      660 |           25 |
| data written                                      |     1 MB |       0.2 KB |
| `submit` on the main thread (ms)                  |      9.0 | about 4 to 5 |
| processor time in Firefox's graphics process (ms) | 11 to 14 |      6 to 10 |

What changed. Nothing was removed or simplified on screen:

1. **Uniforms are shared.** Plain `uniform()` gives every object its own copy, written again for every object in every pass. The weather added a dozen of them to every material. `sharedUniform()` in `uniforms.ts` writes each once per frame.
2. **Trees are uploaded only when they change.** three writes a buffer marked `DynamicDrawUsage` again every frame, whether it changed or not. The pools now upload the part in use, and only when they are refilled.
3. **Objects that didn't change are not looked over again.** three goes through every binding of any object with a node material, in every pass. `steady()` in `uniforms.ts` tells it that only the object's place, buffers and material matter.
4. **Models share their vertices.** `weld()` in `models.ts` joins vertices that are the same to the last bit: a conifer goes from 960 to 261. The triangles are the same.
5. **Plants have a lighter material**, without the construction stages, glow and moving parts they never use. Cloud shadows, fog, rain rings, puddles and snow are worked out only while there are any.

Rules that follow, for anything drawn in the world:

- Use `sharedUniform()`, never plain `uniform()`. A material wrapped in `steady()` breaks with a plain one.
- Don't mark buffers `DynamicDrawUsage`. Set `needsUpdate` when they change.

Compared before and after with the clock held still: 14 game views, 14 gallery views and 14 views of a small town, over all seasons and weathers, day and night. They differ no more than two runs of the old version do, because clouds never drift exactly alike. One old fault went away: flags did not always follow the fog as it came and went.

**Reading the fps:** a browser can hold a page below 60 fps by itself. While this was measured, Firefox on the test PC ran an empty page at 37 to 41 fps, and the game, before and after, could not go above that. Check an empty page first, or measure with the cap off.
