"""Clay: a shallow wooden tub of wet clay, two cut slabs standing up out of it, grey-brown sheen."""
from kit import C, mix, smooth
from parts.goods import carried, stack, ring

META = {"id": "clay", "kind": "good", "name": "Clay",
        "stack": stack(2, 2, (.44, .44, .17), 8)}


def build(a):
    p, r = a.p, a.rng
    wet = mix(C["clay_wet"], C["stone_dark"], .3)          # grey-brown, wet
    sheen = lambda co, n: mix(C["clay_wet"], C["clay"], .25 + .45 * smooth(.6, 1, n.z))
    with carried():
        p.cyl(.17, .2, .12, loc=(0, 0, .06), seg=12, smooth_shade=False,
              colour=lambda co, n: wet if n.z > .9 else C["plank_dark"])
        ring(p, .205, .095, C["iron"], h=.02, seg=12)
        for i, (x, y, yaw) in enumerate(((-.06, .01, .3), (.07, -.02, -.25))):
            p.box((.17, .075, .16), loc=(x, y, .17), rot=(r.uniform(-.25, .25), 0, yaw + r.uniform(-.1, .1)),
                  colour=sheen, bevel=.02, wobble=.01)
