"""Meat: a cured haunch with a fat rind and the bone sticking out."""
from kit import C, mix, smooth
from parts.goods import carried, stack

META = {"id": "meat", "kind": "good", "name": "Meat",
        "stack": stack(2, 2, (.4, .26, .17), 8)}


def build(a):
    p, r = a.p, a.rng
    bone = mix(C["fat"], C["log_end"], .3)
    with carried():
        col = lambda co, n: mix(C["meat"], C["fat"], smooth(-.02, .1, -co.x - .1))
        p.sphere(.13, loc=(-.04, 0, .095), scale=(1.45, 1, .72), u=10, vv=7, colour=col, jitter=.04, seed=2)
        p.limb((.12, 0, .1), (.27, 0, .12), .032, .026, seg=6, colour=bone)
        p.sphere(.035, loc=(.28, 0, .122), scale=(1, 1.3, 1), u=6, vv=4, colour=bone)
        p.cyl(.08, .08, .025, loc=(.1, 0, .1), rot=(0, 1.5708, 0), seg=8, colour=C["sack_tie"])
