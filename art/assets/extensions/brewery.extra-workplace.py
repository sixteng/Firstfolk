"""Brewery extension "Second copper": a smaller brew kettle on a round stone firebox, the stoke hole
glowing at the front, a domed lid with a swan neck steaming, a stirring paddle and a water bucket.
Front = -y. Batch 9, worker Z2."""
import math
from kit import C
from parts import extfire as X

META = {
    "id": "brewery.extra-workplace",
    "kind": "building",
    "size": "extension",
    "variants": 4,
    "name": "Second copper",
    "no_windows": True,
    "effects": {"smoke_0": {"kind": "steam", "rate": .9}, "glow_0": {"radius": .7}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    a.mirror = v % 2 == 1
    X.pad(p, 1.4, 1.2, colour=lambda co, n: X.stone_col(co, n))
    mouth, steam = X.small_kettle(a, -.08, .1, r=r.uniform(.34, .38), h=r.uniform(.34, .38))
    a.socket("smoke_0", steam)
    a.socket("glow_0", (-.08, mouth - .3, 0))
    p.stage = 5
    X.billets(p, .55, -.15, L=.4, rows=2, yaw=math.pi / 2, seed=v)
    p.limb((.42, .42, 0), (.3, .32, 1.0), .02, .018, seg=5, colour=C["plank"])       # stirring paddle
    p.box((.08, .03, .24), loc=(.42, .42, .14), rot=(0, -.1, 0), colour=C["plank"], wobble=0)
    if v != 2:
        X.bucket(p, -.6, -.35)
    else:
        X.basket(p, -.58, -.3, r=.12, h=.14, fill=lambda co, n: C["grain"])
