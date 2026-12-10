"""Smokehouse extension "Second smoke room": a narrow soot-black plank smoke chamber with a vented ridge
cap, its door hooked open on hanging fish and a ham, and a low stone fire pit smouldering beside it.
Front = -y. Batch 9, worker Z2."""
import math
from kit import C
from parts import extfire as X

META = {
    "id": "smokehouse.extra-workplace",
    "kind": "building",
    "size": "extension",
    "variants": 4,
    "name": "Second smoke room",
    "no_windows": True,
    "effects": {"smoke_0": {"kind": "hearth", "rate": 1.0}, "glow_0": {"radius": .5}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    a.mirror = v % 2 == 1
    roof = ("thatch", "tile", "tile", "thatch")[v]
    X.pad(p, 1.4, 1.2)
    vent = X.smoke_room(a, -.18, .12, w=r.uniform(.74, .8), d=r.uniform(.64, .7), hgt=r.uniform(.68, .74),
                        pitch=.3, roof=roof, walls="daub" if v == 2 else "plank", seed=v)
    a.socket("smoke_0", vent)
    p.stage = 3
    X.firebox(a, .45, -.12)
    a.socket("glow_0", (.45, -.42, 0))
    p.stage = 5
    X.billets(p, .48, .35, L=.34, rows=2, yaw=0, seed=v)
