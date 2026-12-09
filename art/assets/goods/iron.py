"""Iron: smelted bars, three below and two crosswise on top."""
import math
from kit import C, mix, smooth
from parts.goods import carried, stack

META = {"id": "iron", "kind": "good", "name": "Iron",
        "stack": stack(2, 2, (.34, .34, .11), 12)}


def bar(p, x, y, z, yaw, L=.3):
    c, s = math.cos(yaw), math.sin(yaw)
    pts = [(-.05, 0), (.05, 0), (.035, .05), (-.035, .05)]  # trapezoid in (across, up)
    q = [(x - L / 2 * c - u * s, y - L / 2 * s + u * c, z + h) for u, h in pts]
    p.prism(q, (L * c, L * s, 0), colour=lambda co, n: mix(C["iron_bar"], C["iron_light"], smooth(.3, 1, n.z)))


def build(a):
    p, r = a.p, a.rng
    with carried():
        for i in (-1, 0, 1):
            bar(p, 0, i * .105, 0, r.uniform(-.03, .03))
        for i in (-1, 1):
            bar(p, i * .07, 0, .05, math.pi / 2 + r.uniform(-.05, .05), L=.3)
