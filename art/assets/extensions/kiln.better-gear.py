"""Kiln extension "Clay press": a heavy timber screw press over a mould box of pale clay (the block and
cross bar pump while working), a board of green bricks drying beside it and a lump of wet clay.
Front = -y. Batch 9, worker Z2."""
import math
from kit import C, mix
from parts import extfire as X
from parts import earthfire as EF

META = {
    "id": "kiln.better-gear",
    "kind": "building",
    "size": "extension",
    "variants": 4,
    "name": "Clay press",
    "no_windows": True,
    "effects": {"hub_0": {"motion": "pump", "axis": "up", "speed": .5, "amount": .06}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    a.mirror = v % 2 == 1
    X.pad(p, 1.4, 1.2)
    hub = X.clay_press(p, -.22, .15, seed=v, move=1)
    a.socket("hub_0", hub)
    p.stage = 5
    X.green_bricks(p, .42, -.25, n=3, rows=2 + v % 2, seed=v)
    EF.lump(p, .2, (.45, .32, 0), (1, .9, .8), lambda co, n: EF.wet_clay(co, n), seed=v)
    if v >= 2:
        EF.shovel(p, -.62, -.35, lean=(.05, .2))
