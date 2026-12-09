"""Preserved food: a fat earthenware crock with a sacking cover tied over the mouth."""
from kit import C, mix, mul, smooth
from parts.goods import carried, stack

META = {"id": "preserved-food", "kind": "good", "name": "Preserved food",
        "stack": stack(3, 2, (.31, .31, 0), 6)}


def build(a):
    p, r = a.p, a.rng
    glaze = lambda co, n: mul(C["crock"], .78) if abs(co.z - .17) < .018 else mix(mul(C["crock"], .9), C["crock"], smooth(-.4, .6, n.z))
    with carried():
        p.cyl(.095, .14, .14, loc=(0, 0, .07), seg=10, colour=glaze)
        p.cyl(.14, .09, .12, loc=(0, 0, .2), seg=10, colour=glaze)
        p.cyl(.1, .1, .03, loc=(0, 0, .275), seg=10, colour=mul(C["crock"], .85))
        p.sphere(.11, loc=(0, 0, .29), scale=(1, 1, .32), u=10, vv=4, colour=C["sack"])
        p.cyl(.105, .105, .02, loc=(0, 0, .272), seg=10, colour=C["sack_tie"])
