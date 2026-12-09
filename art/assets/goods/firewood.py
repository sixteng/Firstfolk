"""Firewood: split billets stacked crosswise in a small square crib, end grain showing on every side."""
import math
from kit import C
from parts.goods import carried, stack

META = {"id": "firewood", "kind": "good", "name": "Firewood",
        "stack": stack(2, 2, (.36, .36, .2), 12)}


def billet(p, x, y, z, along_x, L, flip, r):
    """a split quarter of a log, triangular cross section, bark on the outer face."""
    s = .07
    a, b = (s, 0), (0, s)
    tri = [(0, 0), a, b] if not flip else [(0, s * 1.1), (s, s * 1.1), (s * .5, 0)]
    if along_x:
        pts = [(x - L / 2, y + u - s / 2, z + h) for u, h in tri]
        h = (L, 0, 0)
    else:
        pts = [(x + u - s / 2, y - L / 2, z + h) for u, h in tri]
        h = (0, L, 0)
    ax = 0 if along_x else 1
    p.prism(pts, h, colour=lambda co, n: C["log_end"] if abs(n[ax]) > .9 else
            (C["bark"] if n.z > .3 and not flip else C["firewood"]))


def build(a):
    p, r = a.p, a.rng
    with carried():
        L = .3
        for k in range(3):
            for i in (-1, 0, 1):
                billet(p, (0 if k % 2 == 0 else i * .1), (i * .1 if k % 2 == 0 else 0), k * .075,
                       k % 2 == 0, L + r.uniform(-.02, .02), (i + k) % 2 == 1, r)
