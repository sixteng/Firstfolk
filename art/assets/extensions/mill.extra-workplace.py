"""Mill extension "Second millstone": a hand quern under a little lean-to beside the mill.

Job prop: a round stone quern on a stone plinth, its runner stone turned by a long pole whose top sits
in a hole in the shelter's front beam (the classic pole-driven quern). Stone and pole spin about the
vertical axis through the quern (hub_0, axis up), so the pole's top stays put while its foot circles.
A flour tray at the spout and a sack beside it. Roof in the mill's cap style (thatch or tile).
Front = -y.
"""
import math
import kit
from kit import C, mix, mul
from parts import crafts as cr
from parts import food as fd
from parts import life

META = {
    "id": "mill.extra-workplace",
    "kind": "building",
    "size": "extension",
    "variants": 4,
    "name": "Second millstone",
    "no_windows": True,
    "effects": {"hub_0": {"motion": "spin", "axis": "up", "speed": 0.35}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    roof = ("thatch", "tile", "thatch")[v % 3]
    plinth = ("stone", "plaster", "plank")[v % 3]
    a.mirror = v % 2 == 1

    qx, qy = r.uniform(-.12, -.05), -.12
    p.stage = 1
    cr.ground_pad(p, 1.4, 1.2)
    # the quern's plinth: round dry stone, plastered drum, or a plank-boxed base
    if plinth == "stone":
        p.cyl(.42, .45, .36, loc=(qx, qy, .18), seg=12, colour=fd.stone_col, smooth_shade=False, bevel=.02)
    elif plinth == "plaster":
        p.cyl(.42, .44, .36, loc=(qx, qy, .18), seg=12, smooth_shade=False, bevel=.02,
              colour=lambda co, n: mix(C["dirt"], C["plaster"], kit.smooth(.02, .2, co.z)))
    else:
        p.box((.8, .8, .36), loc=(qx, qy, .18), colour=C["plank_dark"], bevel=.02)
        for k in (-1, 1):
            p.box((.84, .06, .06), loc=(qx, qy + k * .38, .3), colour=C["beam"], wobble=0)
    p.stage = 2   # shelter posts + the bed stone (still)
    yb = cr.back_shelter(p, 1.36, .8, .26, 1.12, .82, roof)
    p.cyl(.36, .36, .07, loc=(qx, qy, .395), seg=14, colour=mul(C["stone"], .9), smooth_shade=False)
    # spout and flour tray at the front of the quern
    p.box((.12, .14, .05), loc=(qx + .05, qy - .42, .34), colour=C["plank_dark"], bevel=.01)
    p.stage = 3
    p.box((.34, .24, .08), loc=(qx + .05, qy - .58, .04), colour=C["plank"], bevel=.01)
    p.box((.28, .18, .03), loc=(qx + .05, qy - .58, .085), colour=C["flour"], wobble=.005)
    # the runner stone and its pole: the moving part
    zr = .49
    with life.moving(p, 1):
        cr.millstone(p, (qx, qy, zr), (0, 0, r.uniform(0, 1)), r=.34, t=.12)
        p.cyl(.07, .05, .05, loc=(qx, qy, zr + .07), seg=8, colour=C["plank_dark"])      # wooden feed collar
        hx = qx + .24
        p.limb((hx, qy, zr + .05), (qx, yb + .02, 1.06), .025, .022, seg=5, colour=C["plank_dark"])
        p.cyl(.03, .03, .1, loc=(hx, qy, zr + .1), seg=6, colour=C["beam"])              # peg in the stone
    a.socket("hub_0", (qx, qy, zr), yaw=0.0)
    p.box((.12, .1, .06), loc=(qx, yb + .02, 1.04), colour=C["beam"], wobble=0)         # pole block on the beam
    a.socket("work_0", (qx + .45, qy - .35, 0), yaw=math.pi * .8)

    p.stage = 5   # sacks and a scoop under the roof
    kit.sack(p, (.48, .38, 0), s=r.uniform(.85, .95), yaw=r.uniform(-.5, .5))
    if v != 2:
        kit.sack(p, (.22, .48, 0), s=.8, yaw=r.uniform(-.5, .5))
    p.box((.3, .1, .2), loc=(-.48, .45, .1), colour=C["plank_dark"], bevel=.01)          # grain bin
    p.box((.26, .08, .03), loc=(-.48, .45, .2), colour=C["grain"], wobble=0)
