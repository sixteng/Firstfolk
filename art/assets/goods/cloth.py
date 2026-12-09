"""Cloth: woven cloth folded into a neat stack of three, two shades of teal, a ribbon round it."""
from kit import C, mix
from parts.goods import carried, stack

META = {"id": "cloth", "kind": "good", "name": "Cloth",
        "stack": stack(1, 2, (0, .34, .17), 10)}


def build(a):
    p, r = a.p, a.rng
    with carried():
        for k, c in enumerate((C["cloth"], C["cloth_dark"], C["cloth"])):
            p.box((.42 - k * .015, .3, .05), loc=(r.uniform(-.01, .01), r.uniform(-.01, .01), .026 + k * .052),
                  rot=(0, 0, r.uniform(-.04, .04)), colour=c, bevel=.018, wobble=0)
        p.box((.035, .315, .165), loc=(.1, 0, .079), colour=C["sack"], wobble=0)
