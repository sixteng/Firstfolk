"""Bricks: eight fired bricks stacked crosswise in four courses."""
import math
from kit import C
from parts.goods import carried, stack

META = {"id": "bricks", "kind": "good", "name": "Bricks",
        "stack": stack(3, 2, (.25, .25, .29), 18)}


def build(a):
    p, r = a.p, a.rng
    L, W, H = .23, .11, .07
    with carried():
        for k in range(4):
            for i in (-1, 1):
                off = i * (W / 2 + .003)
                loc = (0, off, H / 2 + k * (H + .002)) if k % 2 == 0 else (off, 0, H / 2 + k * (H + .002))
                rot = (0, 0, 0 if k % 2 == 0 else math.pi / 2)
                c = C["brick"] if (k + (i > 0)) % 2 else C["brick_dark"]
                p.box((L, W, H), loc=loc, rot=(0, 0, rot[2] + r.uniform(-.04, .04)), colour=c, bevel=.006,
                      wobble=0)
