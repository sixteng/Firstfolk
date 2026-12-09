"""Pigs: a live pig, walked or carried to the butcher. No stacking: animals stand spread out."""
import math
from kit import C, mix, mul
from parts.goods import carried, stack

META = {"id": "pigs", "kind": "good", "name": "Pigs",
        "stack": stack(3, 2, (.6, .48, 0), 6, spread=True)}


def build(a):
    p, r = a.p, a.rng
    pink, dark = C["pig"], mul(C["pig"], .8)
    with carried():
        # body along y, snout to the front (-y)
        p.sphere(.17, loc=(0, .02, .22), scale=(.82, 1.45, .8), u=10, vv=7,
                 colour=lambda co, n: mix(dark, pink, .5 + .5 * n.z))
        for sx in (-1, 1):
            for sy in (-1, 1):
                p.cyl(.035, .03, .12, loc=(sx * .075, .02 + sy * .14, .06), seg=5, colour=dark)
        p.sphere(.1, loc=(0, -.22, .27), scale=(.95, 1, .9), u=8, vv=6, colour=pink)
        p.cyl(.05, .045, .06, loc=(0, -.32, .25), rot=(math.pi / 2, 0, 0), seg=8,
              colour=lambda co, n: dark if co.y < -.34 else pink)
        for sx in (-1, 1):
            p.cyl(.04, .005, .07, loc=(sx * .06, -.21, .37), rot=(-.6, sx * .5, 0), seg=3, colour=dark,
                  smooth_shade=False)
            p.box((.018, .012, .018), loc=(sx * .04, -.305, .3), colour=C["eye"], wobble=0)
        p.limb((0, .26, .27), (.03, .31, .3), .012, .008, seg=4, colour=dark)
