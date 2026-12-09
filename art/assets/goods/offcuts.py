"""Offcuts: a small bundle of slabs and short ends from the sawmill, bark still on some faces."""
from kit import C, mix
from parts.goods import carried, stack

META = {"id": "offcuts", "kind": "good", "name": "Offcuts",
        "stack": stack(2, 2, (.42, .32, .12), 8)}


def build(a):
    p, r = a.p, a.rng
    with carried():
        z = 0.0
        for layer in range(2):
            for i in range(3):
                L = r.uniform(.22, .36)
                bark = (i + layer) % 2 == 0
                col = (lambda co, n: C["bark"] if n.z > .7 else C["plank_dark"]) if bark else \
                      (lambda co, n: C["log_end"] if abs(n.x) > .8 else mix(C["plank_dark"], C["plank"], .4))
                p.box((L, .085, .05), loc=(r.uniform(-.06, .06), (i - 1) * .095, z + .026),
                      rot=(r.uniform(-.06, .06), 0, r.uniform(-.25, .25)), colour=col, bevel=.006, wobble=0)
            z += .052
        p.box((.03, .3, .11), loc=(0, 0, .05), colour=C["sack_tie"])
