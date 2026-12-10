"""Tannery extension "Second tanning pit": a plank-lined pit sunk in the yard, split in two, with dark
tan liquor in one half and browner ooze in the other, a hide half pulled out over the rim, and a
stirring paddle. Behind it a low lean-to in the tannery's roof style shelters a rail of hides. A wisp
of steam rises off the liquor (smoke_0, steam), like the parent's stirred vat. Front = -y.
"""
import math
import kit
from kit import C, mix, mul
from mathutils import noise, Vector
from parts import crafts as cr

META = {
    "id": "tannery.extra-workplace",
    "kind": "building",
    "size": "extension",
    "variants": 4,
    "name": "Second tanning pit",
    "no_windows": True,
    "effects": {"smoke_0": {"kind": "steam", "rate": 0.4}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    roof = ("thatch", "tile", "thatch", "tile")[v % 4]
    a.mirror = v % 2 == 1

    py, pw, pd = -.2, 1.2, .62
    p.stage = 1
    cr.ground_pad(p, 1.45, 1.25)
    # the pit: a raised plank kerb round a dark liquor surface, split by a middle board
    liquor = (mix(C["mud"], C["coal"], .75), mix(C["moss"], C["coal"], .55))
    for i, k in enumerate((-1, 1)):
        p.box((pw / 2 - .06, pd - .1, .02), loc=(k * pw / 4, py, .1), colour=liquor[i], smooth_shade=True, wobble=0)
    p.stage = 2
    for k in (-1, 1):
        p.box((pw + .08, .08, .16), loc=(0, py + k * pd / 2, .08), colour=C["plank"], bevel=.012)
        p.box((.08, pd, .16), loc=(k * pw / 2, py, .08), colour=C["plank"], bevel=.012)
    p.box((.06, pd, .14), loc=(0, py, .07), colour=C["beam"], wobble=0)
    cr.back_shelter(p, 1.36, .5, .38, .98, .78, roof)
    a.socket("smoke_0", (-pw / 4, py, .2))
    p.stage = 3   # a hide pulled half out over the front kerb, dripping
    hx = pw / 4 + r.uniform(-.06, .06)
    hc = mix(C["hide"], C["sack"], .35)
    p.sphere(1, loc=(hx, py - pd / 2 + .02, .14), scale=(.26, .24, .03), rot=(-.75, 0, r.uniform(-.2, .2)), ico=2,
             jitter=.15, seed=v, colour=lambda co, n: mix(mul(hc, .8), hc, .5 + .5 * noise.noise(co * 5)))
    # paddle leaning in the dark half
    p.limb((-pw / 4 + .1, py + .05, .1), (-pw / 4 - .15, py - .35, .82), .02, .02, seg=4, colour=C["plank_dark"])
    p.box((.1, .03, .18), loc=(-pw / 4 + .12, py + .07, .13), rot=(.5, .3, 0), colour=C["plank_dark"], wobble=0)
    a.socket("work_0", (-pw / 4 - .2, py - .55, 0), yaw=math.pi)
    p.stage = 5   # hides over a rail under the lean-to, a bark sack, a bucket
    p.limb((-.55, .38, .62), (.55, .38, .62), .025, .025, seg=5, colour=C["beam"])
    for k, u in enumerate((-.3, .18)[:1 + (v % 3 != 1)]):
        col = C["hide"] if k == 0 else mul(C["hide"], .85)
        for side in (-1, 1):
            dz = .42 if side < 0 else .3
            p.box((.34, .02, dz), loc=(u, .38 + side * .03, .62 - dz / 2), rot=(side * .06, 0, 0),
                  colour=lambda co, n, c=col: mix(mul(c, .85), c, .5 + .5 * noise.noise(co * 4)), bevel=.004, wobble=.02)
    cr.bark_heap(p, .52, .42, r=.16, seed=v)
    p.cyl(.09, .08, .18, loc=(-.6, -.52, .09), seg=8,
          colour=lambda co, n: C["iron"] if abs(co.z - .13) < .02 else C["plank_dark"])
