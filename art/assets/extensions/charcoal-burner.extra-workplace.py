"""Charcoal burner extension "Second kiln mound": a smaller twin of the clamp, a turf-and-earth dome
over a stack of logs on a charred floor, soot vents round the crown and embers glowing at its foot, a
rake lying by it. Front = -y. Batch 9, worker Z2."""
import math
from kit import C
from parts import extfire as X
from parts import earthfire as EF

META = {
    "id": "charcoal-burner.extra-workplace",
    "kind": "building",
    "size": "extension",
    "variants": 4,
    "name": "Second kiln mound",
    "no_windows": True,
    "effects": {"smoke_0": {"kind": "soot", "rate": .8}, "glow_0": {"radius": .6}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    a.mirror = v % 2 == 1
    R = r.uniform(.5, .54)
    crown = X.small_clamp(a, -.05, .05, R=R, H=r.uniform(.46, .52), seed=v, vents=5 + v % 2)
    a.socket("smoke_0", crown)
    a.socket("glow_0", (-.05 + math.cos(-1.5) * R, .05 + math.sin(-1.5) * R - .15, 0))
    p.stage = 5
    if v % 2 == 0:
        EF.shovel(p, .6, -.25, lean=(-.15, .18), yaw=.3)
    else:
        EF.shovel(p, .6, -.2, lean=(.1, .2))
    if v >= 2:
        X.bucket(p, -.62, -.45)
