"""Weaver extension "Second loom": a smaller floor loom under an open lean-to in the weaver's roof
style, teal cloth on its front roll and the warp shining pale behind. The beater swings back and forth
along y (hub_0, pump), like the parent's loom. A basket of wool skeins beside it. Front = -y.
"""
import math
import kit
from kit import C, mix
from parts import crafts as cr
from parts import life

META = {
    "id": "weaver.extra-workplace",
    "kind": "building",
    "size": "extension",
    "variants": 4,
    "name": "Second loom",
    "no_windows": True,
    "effects": {"hub_0": {"motion": "pump", "speed": 0.8, "amount": 0.06}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    roof = ("plank", "thatch", "tile", "thatch")[v % 4]
    a.mirror = v % 2 == 1

    p.stage = 1
    p.box((1.38, 1.1, .06), loc=(0, .08, .03), colour=C["plank_dark"], bevel=.012, wobble=.01)   # boarded floor
    p.stage = 2
    cr.back_shelter(p, 1.36, .9, .2, 1.16, .9, roof)
    p.stage = 3   # half-height boarded back wall
    for i in range(2):
        p.box((1.26, .04, .2), loc=(0, .62, .17 + i * .21), rot=(.05, 0, 0),
              colour=mix(C["plank_dark"], C["plank"], .3 + .25 * (i % 2)), wobble=.005)
    p.stage = 5
    lx = r.uniform(-.12, -.05)
    hub = cr.loom_small(p, lx, .12, w=.86, move=1, h=.98,
                        cloth=C["cloth"] if v % 3 != 2 else C["cloth_dark"])
    a.socket("hub_0", hub, yaw=0.0)            # swings along kit y
    a.socket("work_0", (lx, -.5, .06), yaw=math.pi)
    # basket of wool skeins and a bobbin rack
    p.cyl(.15, .12, .15, loc=(.55, -.35, .13), seg=10, colour=C["thatch_dark"])
    for k in range(3):
        p.sphere(.06, loc=(.51 + k * .045, -.35 + (k % 2) * .04, .22), u=6, vv=4, colour=C["wool"])
    if v % 2 == 0:
        p.box((.05, .05, .5), loc=(.58, .35, .31), colour=C["beam"], wobble=0)
        for k in range(3):
            p.cyl(.03, .03, .1, loc=(.58, .3, .2 + k * .12), rot=(math.pi / 2, 0, 0), seg=6,
                  colour=(C["cloth"], C["wool"], C["au_light"])[k])
