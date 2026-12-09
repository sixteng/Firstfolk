"""Water: a wooden bucket with iron hoops and a rope handle, full to the brim."""
import math
from kit import C
from parts.goods import carried, stack, ring

META = {"id": "water", "kind": "good", "name": "Water",
        "stack": stack(3, 2, (.34, .34, 0), 6)}


def build(a):
    p, r = a.p, a.rng
    with carried():
        h = .26
        p.cyl(.115, .145, h, loc=(0, 0, h / 2), seg=10, smooth_shade=False,
              colour=lambda co, n: C["water"] if n.z > .9 else C["plank"])
        for z, rr in ((.045, .126), (.21, .144)):
            ring(p, rr, z, C["iron"])
        # handle arc over the top
        pts = [(-.15, 0, h - .02), (-.11, 0, h + .1), (0, 0, h + .15), (.11, 0, h + .1), (.15, 0, h - .02)]
        for p0, p1 in zip(pts, pts[1:]):
            p.limb(p0, p1, .011, .011, seg=4, colour=C["iron"])
