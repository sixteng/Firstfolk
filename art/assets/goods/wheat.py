"""Wheat: a sheaf of grain lying across the arms, tied at the waist, ears fanned out at one end."""
import math
from kit import C, mix
from parts.goods import carried, stack, rope_x

META = {"id": "wheat", "kind": "good", "name": "Wheat",
        "stack": stack(1, 3, (0, .22, .17), 9)}


def build(a):
    p, r = a.p, a.rng
    stalk = mix(C["grain"], C["thatch"], .45)
    cz = .09
    with carried():
        # stalks: cut ends to the left, flaring towards the ears on the right
        p.cyl(.06, .075, .26, loc=(-.2, 0, cz), rot=(0, math.pi / 2, 0), seg=7, colour=lambda co, n: C["thatch_dark"] if n.x < -.9 else stalk)
        p.cyl(.075, .1, .18, loc=(.02, 0, cz + .005), rot=(0, math.pi / 2, 0), seg=7, colour=stalk)
        rope_x(p, -.09, 0, cz, .07, colour=C["sack_tie"])
        for i in range(7):
            t = i / 7 * 2 * math.pi
            y, z = math.cos(t) * .07, math.sin(t) * .055 + cz + .01
            p.sphere(.03, loc=(.17 + r.uniform(0, .05), y * 1.25, z), scale=(2.6, 1, 1), u=6, vv=4,
                     colour=C["grain"])
