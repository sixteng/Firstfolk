"""Bakery extension "Second oven": a smaller twin of the bakery's domed clay oven on its own base, the
mouth glowing at the front, a sooty flue on the dome, a short peel and a stack of oven wood beside it.
Front = -y. Batch 9, worker Z2 (see art/tools/parts/extfire.py)."""
import math
from kit import C
from parts import extfire as X

META = {
    "id": "bakery.extra-workplace",
    "kind": "building",
    "size": "extension",
    "variants": 4,
    "name": "Second oven",
    "no_windows": True,
    "effects": {"smoke_0": {"kind": "hearth", "rate": .8}, "glow_0": {"radius": .8}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    a.mirror = v % 2 == 1
    base = ("stone", "brick", "plaster", "stone")[v]
    X.pad(p, 1.45, 1.25, cy=-.02)
    my, flue = X.small_oven(a, -.12, .1, r=r.uniform(.43, .47), base=base)
    a.socket("smoke_0", flue)
    a.socket("glow_0", (-.12, my - .4, 0))
    p.stage = 5
    X.billets(p, .56, .16, L=.42, rows=2 + (v % 2), yaw=math.pi / 2, seed=v)   # oven wood along the right side
    X.peel(p, .5, -.4, L=.8, lean=.28, yaw=math.pi * .5)
    if v != 1:
        X.bucket(p, -.62, -.42)
