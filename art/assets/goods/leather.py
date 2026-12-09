"""Leather: a tanned roll lying on its side, the pale hide edge showing at the ends and along the loose
flap, two dark thongs round it."""
import math
from kit import C, mix, mul
from parts.goods import carried, stack, rope_x

META = {"id": "leather", "kind": "good", "name": "Leather",
        "stack": stack(1, 3, (0, .2, .17), 9, taper=True)}


def build(a):
    p, r = a.p, a.rng
    R, L = .09, .46
    edge = mix(C["hide"], C["fat"], .35)                      # the lighter flesh-side edge
    with carried():
        p.cyl(R, R, L, loc=(0, 0, R), rot=(0, math.pi / 2, 0), seg=10, smooth_shade=True,
              colour=lambda co, n: edge if abs(n.x) > .9 else C["leather"])
        # loose outer layer lying flat in front: leather on top, pale edge around
        p.box((L * .96, .14, .02), loc=(0, -R - .05, .01), wobble=0,
              colour=lambda co, n: mul(C["leather"], 1.05) if n.z > .9 else edge)
        for x in (-.14, .14):
            rope_x(p, x, 0, R, R + .008, colour=mul(C["leather"], .45), w=.025)
