"""Charcoal burner extension "Turf cover": a neat stack of cut turf sods (grass up, earth sides) on a
board, laid against a woven wattle windbreak, with a turf spade and a rake. Better cover makes a cleaner
burn. Front = -y. Batch 9, worker Z2."""
import math
from kit import C, mix
from parts import extfire as X
from parts import earthfire as EF

META = {
    "id": "charcoal-burner.better-gear",
    "kind": "building",
    "size": "extension",
    "variants": 4,
    "name": "Turf cover",
    "no_windows": True,
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    a.mirror = v % 2 == 1
    X.pad(p, 1.4, 1.15, colour=lambda co, n: mix(C["dirt_dark"], C["grass_dark"], .3))
    X.hurdle(p, -.65, .65, .42, h=r.uniform(.68, .78), bow=.07)
    p.stage = 1
    p.box((1.02, .5, .04), loc=(-.05, .02, .04), colour=C["plank_dark"], bevel=.006)
    X.turf_stack(p, -.05, .02, cols=3, rows=2, layers=3 if v % 2 == 0 else 2, seed=v)
    p.stage = 5
    EF.shovel(p, .58, -.32, lean=(.12, .2))
    X.turf_sod(p, .48, -.48, 0, yaw=.5, seed=v)   # a fresh-cut sod on the ground
    if v >= 2:
        X.turf_sod(p, -.55, -.45, 0, yaw=-.3, seed=v + 3)
