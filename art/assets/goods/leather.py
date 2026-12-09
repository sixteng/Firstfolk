"""Leather: a tanned roll standing on end, the spiral showing on top, two thongs round it."""
import math
from kit import C, mul
from parts.goods import carried, stack

META = {"id": "leather", "kind": "good", "name": "Leather",
        "stack": stack(3, 2, (.21, .21, .4), 12)}


def build(a):
    p, r = a.p, a.rng
    R, H = .095, .36
    def roll(co, n):
        if n.z > .9:   # rings of the rolled hide on the top
            d = math.hypot(co.x, co.y)
            return mul(C["leather"], .55) if int(d / .022) % 2 else mul(C["leather"], 1.1)
        return C["leather"]
    with carried():
        p.cyl(R, R, H, loc=(0, 0, H / 2), seg=10, colour=roll)
        p.box((.012, .1, H * .9), loc=(R * .7, -R * .7, H * .45), rot=(0, 0, -.8), colour=mul(C["leather"], .9), wobble=0)
        for z in (.09, .27):
            p.cyl(R + .008, R + .008, .025, loc=(0, 0, z), seg=10, colour=mul(C["leather"], .45))
