"""Hides: two raw pelts folded flat, the leg flaps hanging at the corners, hairy side up."""
import math
from kit import C, mix, mul
from parts.goods import carried, stack

META = {"id": "hides", "kind": "good", "name": "Hides",
        "stack": stack(1, 2, (0, .42, .07), 10)}

# pelt outline (x, y) with four leg flaps
OUT = [(-.26, -.06), (-.34, -.17), (-.2, -.13), (-.06, -.18), (.08, -.16), (.2, -.13), (.33, -.19),
       (.26, -.05), (.28, .07), (.34, .18), (.19, .13), (.04, .17), (-.1, .16), (-.21, .13), (-.33, .19), (-.27, .05)]


def build(a):
    p, r = a.p, a.rng
    with carried():
        for k in range(2):
            rot = r.uniform(-.12, .12) + k * .25
            c, s = math.cos(rot), math.sin(rot)
            pts = [(x * c - y * s, x * s + y * c, k * .035) for x, y in OUT]
            top = mix(C["hide"], C["bark"], .25 * k)
            p.prism(pts, (0, 0, .03), colour=lambda co, n, t=top: t if n.z > .5 else mul(C["hide"], .75))
        p.sphere(.09, loc=(.03, .01, .07), scale=(1.8, 1.1, .45), u=8, vv=5, colour=C["hide"])
