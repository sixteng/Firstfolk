"""Iron ore: three heavy angular chunks of rusty ore, no container."""
from kit import C
from parts.goods import carried, stack, lump, speckle

META = {"id": "iron-ore", "kind": "good", "name": "Iron ore",
        "stack": stack(2, 2, (.36, .32, .2), 10)}


def build(a):
    p, r = a.p, a.rng
    col = speckle(C["ore"], C["ore_rust"], f=6, t=.3)
    with carried():
        lump(p, .13, (-.07, 0, .085), (1.1, .9, .7), col, seed=2, jitter=.3)
        lump(p, .11, (.1, .03, .075), (1, .9, .75), col, seed=4, jitter=.3)
        lump(p, .085, (.01, -.02, .19), (1, 1, .8), speckle(C["ore_rust"], C["ore"], f=8, t=.3), seed=7, jitter=.3)
