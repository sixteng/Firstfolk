"""Smelter extension "Bellows": a big pear-shaped leather bellows on a trestle under a plank pent roof, its nozzle
pointing out of the side (towards the furnace when it stands beside it). The top board and handle pump
while the smelter works. Front = -y. Batch 9, worker Z2."""
import math
from kit import C
from parts import extfire as X
from parts import mining as MN

META = {
    "id": "smelter.better-gear",
    "kind": "building",
    "size": "extension",
    "variants": 4,
    "name": "Bellows",
    "no_windows": True,
    "effects": {"hub_0": {"motion": "pump", "axis": "up", "speed": .7, "amount": .07}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    a.mirror = v % 2 == 1
    X.pad(p, 1.45, 1.2)
    # a low windbreak of boards behind the bellows on two posts
    X.posts(p, (-.6, .5), (.4,), .78, .78)
    p.stage = 3
    p.box((1.1, .05, .5), loc=(-.05, .42, .4), colour=X.wood, bevel=.008)
    p.stage = 5
    hub = X.pear_bellows(p, -.05, .0, L=.9, W=.62, open_=.24, move=1)
    a.socket("hub_0", hub)
    X.billets(p, .45, .3, L=.3, rows=2, yaw=0, seed=v) if v >= 2 else None
