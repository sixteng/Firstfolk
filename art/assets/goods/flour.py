"""Flour: a pale, dusty sack with its mouth open and folded down, a heap of white flour showing."""
from kit import C, mix
from parts.goods import carried, stack

META = {"id": "flour", "kind": "good", "name": "Flour",
        "stack": stack(2, 2, (.34, .29, .27), 12)}


def build(a):
    p, r = a.p, a.rng
    body = mix(C["sack"], C["flour"], .6)
    with carried():
        p.sphere(.17, loc=(0, 0, .15), scale=(1.05, .85, .95), u=10, vv=7, jitter=.05, seed=3,
                 colour=lambda co, n: mix(body, C["flour"], max(0, n.z) * .8))
        p.cyl(.12, .13, .06, loc=(0, 0, .29), seg=8, colour=C["sack_tie"])  # rolled-down rim
        p.sphere(.1, loc=(0, 0, .315), scale=(1, 1, .45), u=8, vv=4, colour=C["flour"])
