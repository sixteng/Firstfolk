"""Bakery extension "Proofing room": an open-fronted lean-to against a plastered back wall, its shelves
full of round wicker proofing baskets of pale risen dough, and a cloth-covered kneading trough in front.
Same plaster, beams and roof kinds as the bakery. Front = -y. Batch 9, worker Z2."""
import math
import kit
from kit import C, mix
from parts import extfire as X

META = {
    "id": "bakery.better-gear",
    "kind": "building",
    "size": "extension",
    "variants": 4,
    "name": "Proofing room",
    "no_windows": True,
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    a.mirror = v % 2 == 1
    roof = ("thatch", "tile", "thatch", "tile")[v]
    w, d = r.uniform(1.3, 1.4), r.uniform(.78, .86)
    yb, yf = d / 2 - .05, -d / 2 + .05
    X.pad(p, w + .12, d + .3, cy=-.08, colour=lambda co, n: mix(C["stone_dark"], C["stone"], .55))
    X.posts(p, (-w / 2, w / 2), (yf, yb), .9, 1.08)
    p.stage = 3
    if v % 3 == 2:
        for i in range(4):   # clapboard back wall
            p.box((w, .06, .25), loc=(0, yb + .03, .12 + i * .23), rot=(.06, 0, 0), bevel=.006,
                  colour=mix(C["plank_dark"], C["plank"], .35 + .2 * (i % 2)))
    else:
        p.box((w, .07, .9), loc=(0, yb + .03, .45), bevel=.01,
              colour=lambda co, n: mix(C["plaster_shade"], C["plaster"], kit.smooth(0, .9, co.z)))
        p.box((w + .04, .08, .07), loc=(0, yb + .03, .88), colour=C["beam"], bevel=.01)
    for sx in (-1, 1):   # half-height side boards
        p.box((.04, d - .1, .5), loc=(sx * w / 2, 0, .25), colour=C["plank_dark"], bevel=.006)
    X.proofing_shelves(p, 0, yb - .2, w - .2, levels=(.34, .66), seed=v)
    X.pent_roof(p, -w / 2, w / 2, yf, yb, 1.1, .92, roof)
    p.stage = 5
    X.dough_trough(p, -.1 + .1 * v, yf - .2, L=.62)
    X.basket(p, w / 2 - .12, yf - .22, r=.1, h=.09, fill=lambda co, n: mix(C["flour"], C["sack"], .3))
