"""Planks: three sawn boards tied together."""
from kit import C
from parts.goods import carried, stack, rope_x

META = {"id": "planks", "kind": "good", "name": "Planks",
        "stack": stack(1, 2, (0, .22, .135), 10)}


def build(a):
    p, r = a.p, a.rng
    with carried():
        for i in range(3):
            p.box((.8, .19, .04), loc=(r.uniform(-.02, .02), r.uniform(-.008, .008), .022 + i * .042),
                  rot=(0, 0, r.uniform(-.02, .02)), colour=C["plank"] if i != 1 else C["plank_dark"], bevel=.008,
                  wobble=0)
        for x in (-.27, .27):
            p.box((.04, .21, .14), loc=(x, 0, .066), colour=C["sack_tie"], bevel=.0)
