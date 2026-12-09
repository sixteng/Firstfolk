"""Fish: three fish strung on a cord through the gills, lying on their sides."""
from kit import C, mix, mul, smooth
from parts.goods import carried, stack

META = {"id": "fish", "kind": "good", "name": "Fish",
        "stack": stack(2, 2, (.36, .22, .06), 12)}


def build(a):
    p, r = a.p, a.rng
    back, belly = mix(C["fish"], C["water_deep"], .5), mix(C["fish"], C["salt"], .5)
    with carried():
        for i, cy in enumerate((-.08, 0, .08)):
            x0 = r.uniform(-.03, .03)
            z = .03 + (i == 1) * .02
            p.sphere(.06, loc=(x0, cy, z), scale=(2.3, 1, .5), u=8, vv=6,
                     colour=lambda co, n, cy=cy: mix(belly, back, smooth(-.05, .05, co.y - cy)))
            p.prism([(x0 + .12, cy, z), (x0 + .22, cy - .055, z), (x0 + .22, cy + .055, z)], (0, 0, .012),
                    colour=back)
        p.limb((-.13, -.11, .045), (-.13, .11, .045), .008, .008, seg=4, colour=C["sack_tie"])
