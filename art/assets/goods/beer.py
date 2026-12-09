"""Beer: a small keg lying on its side, golden amber staves and iron hoops, a tap in front."""
import math
from kit import C, mix
from parts.goods import carried, stack, barrel

META = {"id": "beer", "kind": "good", "name": "Beer",
        "stack": stack(1, 3, (0, .32, .26), 6, taper=True)}


def build(a):
    p, r = a.p, a.rng
    with carried():
        cz = barrel(p, .42, .12, .15, mix(C["plank_dark"], C["beer"], .3), C["iron"], C["beer"], lying=True)
        p.cyl(.02, .02, .05, loc=(0, -.15, cz + .03), rot=(math.pi / 2, 0, 0), seg=6, colour=C["beer"])
        p.box((.035, .05, .03), loc=(0, -.17, cz + .0), colour=C["plank_dark"], wobble=0)
