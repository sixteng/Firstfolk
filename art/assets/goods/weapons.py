"""Weapons: two spears and a sword bundled on a round wooden shield."""
import math
from kit import C, mix, smooth
from parts.goods import carried, stack, rope_x

META = {"id": "weapons", "kind": "good", "name": "Weapons",
        "stack": stack(1, 2, (0, .42, .16), 6)}


def build(a):
    p, r = a.p, a.rng
    with carried():
        rim = lambda co, n: C["iron"] if (co.x ** 2 + co.y ** 2) > .17 ** 2 else C["plank_dark"]
        p.cyl(.19, .19, .03, loc=(0, 0, .015), seg=12, colour=rim, smooth_shade=False)
        p.sphere(.05, loc=(0, 0, .03), scale=(1, 1, .5), u=8, vv=4, colour=C["iron_bar"])
        for i, y in enumerate((-.06, .06)):
            x0, x1 = -.42, .3
            p.limb((x0, y, .075), (x1, y, .075), .015, .015, seg=5, colour=C["plank"])
            p.cyl(.03, 0, .12, loc=(x1 + .06, y, .075), rot=(0, math.pi / 2, 0), seg=4,
                  colour=C["iron_light"], smooth_shade=False)
        # sword: blade, crossguard, grip, pommel
        p.box((.42, .045, .012), loc=(.06, 0, .1), colour=C["iron_light"], wobble=0)
        p.box((.025, .14, .025), loc=(-.16, 0, .1), colour=C["iron"], wobble=0)
        p.limb((-.27, 0, .1), (-.17, 0, .1), .014, .014, seg=5, colour=C["leather"])
        p.box((.03, .03, .03), loc=(-.285, 0, .1), colour=C["iron"], wobble=0)
        for x in (-.1, .18):
            p.box((.03, .17, .07), loc=(x, 0, .07), colour=C["leather"], wobble=0)
