"""Smelter extension "Additional furnace": a smaller round bloomery stack on a plinth beside the big one,
same coursed, soot-topped stone and iron bands, the tap hole and the throat glowing, a molten runnel
and a basket of ore. Front = -y. Batch 9, worker Z2."""
import math
from kit import C
from parts import extfire as X

META = {
    "id": "smelter.extra-workplace",
    "kind": "building",
    "size": "extension",
    "variants": 4,
    "name": "Additional furnace",
    "no_windows": True,
    "effects": {"smoke_0": {"kind": "soot", "rate": .9}, "glow_0": {"radius": .9}, "spark_0": {"rate": .6}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    a.mirror = v % 2 == 1
    X.pad(p, 1.4, 1.25, colour=lambda co, n: X.stone_col(co, n) if v % 2 else
          __import__("kit").mix(C["dirt_dark"], C["soot"], .3))
    tap, throat = X.small_furnace(a, -.12, .14, h=r.uniform(.9, .98), r0=.42, r1=.25, seg=8 if v < 2 else 6, seed=v)
    a.socket("smoke_0", throat)
    a.socket("glow_0", (tap[0], tap[1] - .35, 0))
    a.socket("spark_0", tap)
    p.stage = 5
    X.ore_basket(p, .52, -.3, seed=v)
    X.billets(p, .55, .3, L=.36, rows=2, yaw=math.pi / 2, seed=v)
    if v >= 2:
        X.bucket(p, -.62, -.42)
