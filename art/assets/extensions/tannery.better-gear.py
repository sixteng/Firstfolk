"""Tannery extension "Bark mill": an edge-runner mill that crushes oak bark for the tan liquor. A
round stone bed with a raised kerb, full of bark chips; a stout centre post with a little cap roof in
the tannery's style; and an upright runner stone on an axle from the post, pushed round by a bar.
Runner, axle, bar and the collar on the post turn about the post (hub_0, spin, axis up). A heap of bark
slabs waits beside it. Front = -y.
"""
import math
import kit
from kit import C, mix, mul
from mathutils import noise, Vector
from parts import crafts as cr
from parts import food as fd
from parts import life

META = {
    "id": "tannery.better-gear",
    "kind": "building",
    "size": "extension",
    "variants": 4,
    "name": "Bark mill",
    "no_windows": True,
    "effects": {"hub_0": {"motion": "spin", "axis": "up", "speed": 0.2}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    cap = ("thatch", "tile", "thatch", "tile")[v % 4]
    a.mirror = v % 2 == 1

    bx, by, R = .1, -.02, .5
    p.stage = 1
    cr.ground_pad(p, 1.4, 1.25)
    # the bed: a low stone drum with a kerb, its trough full of crushed bark
    p.cyl(R, R + .03, .16, loc=(bx, by, .08), seg=16, colour=fd.stone_col, smooth_shade=False, bevel=.02)
    p.stage = 2
    p.cyl(R + .02, R + .02, .08, loc=(bx, by, .2), seg=16, colour=mul(C["stone"], .92), smooth_shade=False)
    p.cyl(R - .06, R - .06, .02, loc=(bx, by, .24), seg=16, smooth_shade=True,
          colour=lambda co, n: mix(C["bark_dark"], C["bark"], .4 + .6 * noise.noise(co * 9)))
    p.cyl(.16, .16, .04, loc=(bx, by, .25), seg=10, colour=C["stone"], smooth_shade=False)    # hub stone
    p.cyl(.07, .07, 1.0, loc=(bx, by, .5), seg=8, colour=C["beam"], smooth_shade=False)       # centre post
    p.stage = 3   # the runner, its axle, the push bar and the collar: one moving part
    wr, wt = .2, .12
    with life.moving(p, 1):
        p.cyl(.1, .1, .1, loc=(bx, by, .42), seg=8, colour=C["plank_dark"], smooth_shade=False)   # collar
        p.limb((bx, by, .42), (bx + .62, by, .42), .03, .03, seg=6, colour=C["beam"])          # axle + push bar
        p.cyl(wr, wr, wt, loc=(bx + .3, by, .25 + wr), rot=(0, math.pi / 2, 0), seg=14,
              colour=fd.stone_col, smooth_shade=False, bevel=.015)
        p.cyl(.05, .05, wt + .03, loc=(bx + .3, by, .25 + wr), rot=(0, math.pi / 2, 0), seg=6, colour=C["iron"])
        p.box((.05, .05, .22), loc=(bx + .6, by, .5), colour=C["plank_dark"], wobble=0)          # hand grip
    a.socket("hub_0", (bx, by, .42), yaw=0.0)
    a.socket("work_0", (bx + .2, by - .7, 0), yaw=0.0)
    p.stage = 4   # little cap roof on the post
    if cap == "plank":
        for k in range(6):
            ang = k * math.pi / 3
            p.box((.2, .14, .03), loc=(bx + math.cos(ang) * .1, by + math.sin(ang) * .1, 1.04),
                  rot=(0, -.5, ang), colour=mix(C["plank_dark"], C["plank"], (k % 3) / 2), bevel=.006)
    else:
        lo, hi = (C["thatch_dark"], C["thatch"]) if cap == "thatch" else (C["roof_tile_dark"], C["roof_tile"])
        p.cyl(.26, .03, .24, loc=(bx, by, 1.08), seg=10, colour=lambda co, n: mix(lo, hi, kit.smooth(.96, 1.2, co.z)))
    p.stage = 5   # bark slabs waiting, a basket of crushed bark
    cr.bark_heap(p, -.5, .35, r=.22, seed=v + 2)
    if v % 2 == 0:
        cr.bark_heap(p, -.45, .02, r=.14, seed=v + 7)
    p.cyl(.15, .12, .16, loc=(-.52, -.42, .08), seg=10, colour=C["thatch_dark"])
    p.cyl(.12, .12, .02, loc=(-.52, -.42, .155), seg=10, colour=C["bark"])
