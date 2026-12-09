"""Charcoal: a shallow open crate of black charred sticks, ends showing ashy grey."""
import math
from kit import C, mix
from parts.goods import carried, stack, crate

META = {"id": "charcoal", "kind": "good", "name": "Charcoal",
        "stack": stack(2, 2, (.44, .3, .17), 8)}


def build(a):
    p, r = a.p, a.rng
    with carried():
        top = crate(p, .42, .28, .12, C["plank"])
        ash = mix(C["charcoal"], C["stone_dark"], .6)
        for i in range(7):
            y = (i % 4 - 1.5) * .06 + r.uniform(-.01, .01)
            z = top - .02 + (i // 4) * .045
            L = r.uniform(.38, .5)
            yaw = r.uniform(-.15, .15)
            p0 = (-L / 2 * math.cos(yaw), y - L / 2 * math.sin(yaw), z)
            p1 = (L / 2 * math.cos(yaw), y + L / 2 * math.sin(yaw), z + r.uniform(-.02, .03))
            p.limb(p0, p1, .026, .022, seg=5,
                   colour=lambda co, n, d=(p1[0] - p0[0]): ash if abs(n.x) > .85 else C["charcoal"])
