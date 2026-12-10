"""Kiln extension "Second kiln": a smaller brick bottle kiln beside the big one, same brick courses,
iron hoops and sooty neck, with its own glowing firebox porch at the front and a few fuel billets.
Front = -y. Batch 9, worker Z2."""
import math
from kit import C
from parts import extfire as X

META = {
    "id": "kiln.extra-workplace",
    "kind": "building",
    "size": "extension",
    "variants": 4,
    "name": "Second kiln",
    "no_windows": True,
    "effects": {"smoke_0": {"kind": "soot", "rate": .7}, "glow_0": {"radius": .8}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    a.mirror = v % 2 == 1
    X.pad(p, 1.4, 1.25)
    mouth, top = X.small_bottle_kiln(a, -.1, .1, r=r.uniform(.44, .48), h=r.uniform(1.12, 1.2), neck=.15)
    a.socket("smoke_0", top)
    a.socket("glow_0", (-.1, mouth - .25, 0))
    p.stage = 5
    X.billets(p, .55, .05, L=.42, rows=2 + v % 2, yaw=math.pi / 2, seed=v)
    if v >= 2:
        X.bucket(p, -.6, -.4)
