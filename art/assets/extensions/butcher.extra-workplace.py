"""Butcher extension: Second block.

A second fat chopping block with its cleaver under a little roof (tile or thatch like the butcher's
cottage), a small gallows rack with a ham and sausages behind it, a bucket and a scrubbed board.
Cosy, no gore. Front = -y.
"""
import math
from kit import C
from parts import extensions as X, farmyard as F

META = {
    "id": "butcher.extra-workplace",
    "kind": "building",
    "size": "extension",
    "variants": 4,  # brief says 3; build.py wants at least 4 for buildings
    "name": "Second block",
    "no_windows": True,
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    roof = ("tile", "thatch", "tile", "thatch")[v]            # like the butcher's cottage
    a.mirror = v % 2 == 1
    w, d = r.uniform(1.22, 1.26), r.uniform(.98, 1.02)
    X.floor(p, w, d, "stone")
    yb = X.lean_to(a, w, d, r.uniform(1.04, 1.08), r.uniform(.82, .86), roof=roof, back=False, left=True,
                   side_h=.5)
    # the gallows rack stands along the back, under the low eave
    F.hook_rack(p, w / 2 - .14, .02, yaw=math.pi / 2, L=.62, h=.92, hams=1, seed=v)   # along the open side
    F.chopping_block(p, -.12 + r.uniform(-.05, .05), -.08)
    F.bucket(p, w / 2 - .5, -d / 2 + .2)
    if v != 1:
        p.box((.42, .26, .04), loc=(-w / 2 + .32, yb - .2, .3), rot=(0, 0, .2), colour=C["plank"], bevel=.006)
        for k in (-1, 1):
            p.box((.05, .22, .28), loc=(-w / 2 + .32 + k * .15, yb - .2, .14), colour=C["plank_dark"], wobble=0)
