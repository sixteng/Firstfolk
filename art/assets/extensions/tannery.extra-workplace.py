"""Tannery extension "Second tanning pit": open tan vats sunk in a stone-lined pit, like the parent's
yard of vats. Two sunk vats of dark liquor (one stronger, one weaker), a third standing vat beside
them, a paddle in the dark one, and a drying rail of hides behind. No roof: the vats stay open to the
sky. A wisp of steam rises from the stirred vat (smoke_0, steam). Front = -y.
"""
import math
import kit
from kit import C, mix, mul
from mathutils import noise
from parts import crafts as cr
from parts import farmyard as fy
from parts import food as fd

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
    a.mirror = v % 2 == 1

    p.stage = 1
    fy.patch(p, 0, -.05, .72, .6, C["dirt_dark"], C["dirt"], seed=v * 5 + 2, f=2.5)
    # the stone-lined pit: a low dry-stone ring with a dark floor, the sunk vats in it
    px, py = -.15, -.18
    p.box((1.02, .66, .03), loc=(px, py, .02), colour=mix(C["mud"], C["coal"], .5), wobble=0)
    for i in range(14):   # kerb stones round the rim
        t = i / 14 * 2 * math.pi
        x, y = px + math.cos(t) * .53, py + math.sin(t) * .35
        p.box((.16, .12, .09), loc=(x, y, .045), rot=(0, 0, t + math.pi / 2 + r.uniform(-.2, .2)),
              colour=fd.stone_col, bevel=.02)
    p.stage = 2   # drying rail posts at the back
    for u in (-1, 1):
        p.box((.07, .07, .95), loc=(u * .55, .45, .475), colour=C["beam"], bevel=.01)
        p.limb((u * .55, .3, 0), (u * .55, .44, .5), .02, .02, seg=4, colour=C["beam"])
    p.stage = 3   # the vats: two sunk in the pit, one standing beside it
    dark, weak = mix(C["mud"], C["coal"], .7), mix(C["hide"], C["mud"], .55)
    rr = r.uniform(.21, .23)
    fy.vat(p, px - .24, py, r=rr, h=.42, liquid=dark, sunk=True)
    fy.vat(p, px + .24, py + .02, r=rr * .95, h=.42, liquid=weak, sunk=True)
    fy.vat(p, .5, -.25 + r.uniform(-.04, .04), r=.2, h=.48, liquid=dark if v % 2 else weak)
    a.socket("smoke_0", (px - .24, py, .25))
    p.limb((px - .2, py + .02, .14), (px - .45, py - .3, .78), .018, .018, seg=4, colour=C["plank_dark"])   # paddle
    a.socket("work_0", (px - .3, py - .58, 0), yaw=math.pi)
    p.stage = 5   # hides over the rail, a hide over the standing vat's rim
    p.limb((-.65, .45, .95), (.65, .45, .95), .025, .025, seg=5, colour=C["plank_dark"])
    hc = mix(C["hide"], C["sack"], .35)
    hides = [(-.3, .36, .55, C["hide"]), (.12, .34, .48, hc), (.45, .26, .5, mul(C["hide"], .85))]
    for u, w, drop, col in hides[:2 + (v % 3 != 1)]:
        for side in (-1, 1):
            dz = drop * (1.0 if side < 0 else .75)
            p.box((w, .02, dz), loc=(u, .45 + side * .03, .95 - dz / 2), rot=(side * .06, 0, 0),
                  colour=lambda co, n, c=col: mix(mul(c, .85), c, .5 + .5 * noise.noise(co * 4)), bevel=.004, wobble=.02)
    p.sphere(1, loc=(.5, -.42, .42), scale=(.2, .16, .025), rot=(-.9, 0, .2), ico=2, jitter=.15, seed=v,
             colour=lambda co, n: mix(mul(hc, .85), hc, .5 + .5 * noise.noise(co * 5)))
    cr.bark_heap(p, .5, .2, r=.13, seed=v)
