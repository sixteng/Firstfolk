"""Coal: a round wicker basket heaped with black, glinting lumps."""
from kit import C, mix
from parts.goods import carried, stack, lump, ring, speckle

META = {"id": "coal", "kind": "good", "name": "Coal",
        "stack": stack(2, 2, (.37, .37, .27), 8)}


def build(a):
    p, r = a.p, a.rng
    with carried():
        p.cyl(.12, .165, .19, loc=(0, 0, .095), seg=10, colour=C["thatch_dark"], smooth_shade=True)
        for z in (.06, .135):
            ring(p, .12 + .045 * z / .19 + .006, z, C["plank_dark"], h=.02)
        col = speckle(C["coal"], mix(C["coal"], C["iron"], .8), f=11, t=.35)
        lump(p, .15, (0, 0, .2), (1.15, 1.15, .6), col, seed=5, jitter=.22)
        for i in range(4):
            lump(p, .05, (r.uniform(-.09, .09), r.uniform(-.09, .09), .24 + r.uniform(0, .03)),
                 (1, 1, .8), col, seed=i + 9)
