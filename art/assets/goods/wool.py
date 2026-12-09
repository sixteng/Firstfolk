"""Wool: a fluffy fleece bundle, three soft lumps tied with twine."""
from kit import C, mix, smooth
from parts.goods import carried, stack

META = {"id": "wool", "kind": "good", "name": "Wool",
        "stack": stack(2, 2, (.38, .32, .22), 8)}


def build(a):
    p, r = a.p, a.rng
    col = lambda co, n: mix(mix(C["wool"], C["sack"], .7), C["wool"], smooth(-.4, .7, n.z))
    with carried():
        for i, (x, s) in enumerate(((-.1, .95), (.1, 1.0), (0, .9))):
            z = .1 if i < 2 else .19
            p.sphere(.12 * s, loc=(x, 0, z), scale=(1.05, .95, .82), ico=2, jitter=.16, seed=i * 5, colour=col)
        p.cyl(.135, .135, .03, loc=(0, 0, .11), rot=(0, 1.5708, 0), seg=8, colour=C["sack_tie"])
