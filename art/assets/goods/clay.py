"""Clay: two big, smooth, wet lumps of clay on a carrying board."""
from kit import C, mix, smooth
from parts.goods import carried, stack

META = {"id": "clay", "kind": "good", "name": "Clay",
        "stack": stack(2, 2, (.46, .33, .2), 8)}


def build(a):
    p, r = a.p, a.rng
    with carried():
        p.box((.44, .3, .04), loc=(0, 0, .02), colour=C["plank_dark"], bevel=.008, wobble=0)
        for x in (-.2, .2):
            p.box((.04, .32, .03), loc=(x, 0, .055), colour=C["plank_dark"], wobble=0)
        col = lambda co, n: mix(C["clay_wet"], C["clay"], .55 * smooth(.6, 1, n.z))
        for i, (x, s) in enumerate(((-.085, 1.0), (.1, .85))):
            p.sphere(.12 * s, loc=(x, r.uniform(-.02, .02), .04 + .07 * s), scale=(1.0, 1.05, .62), u=10, vv=6,
                     colour=col, jitter=.07, seed=i * 3 + 1)
