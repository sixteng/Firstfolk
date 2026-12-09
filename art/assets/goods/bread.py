"""Bread: three round loaves in a shallow basket."""
from kit import C, mix, smooth
from parts.goods import carried, stack, ring

META = {"id": "bread", "kind": "good", "name": "Bread",
        "stack": stack(2, 2, (.44, .44, .15), 8)}


def build(a):
    p, r = a.p, a.rng
    crust = lambda co, n: mix(C["bread"], C["log_end"], smooth(.75, .98, n.z)) if n.z > 0 else mix(C["bread"], C["bark"], .5)
    with carried():
        p.cyl(.18, .21, .07, loc=(0, 0, .035), seg=12, colour=C["thatch_dark"])
        ring(p, .212, .06, C["plank_dark"], h=.018, seg=12)
        for i, (x, y) in enumerate(((-.08, -.06), (.09, -.04), (0, .09))):
            p.sphere(.095, loc=(x, y, .1), scale=(1.15, .9, .58), u=8, vv=6, colour=crust, jitter=.04, seed=i)
