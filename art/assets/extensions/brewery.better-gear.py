"""Brewery extension "Mash tun": a wide, low stave tub with iron hoops on a stone ring, a mash rake
standing in the steaming grain, a half lid, a copper tap running into a little underback trough, and a
grain sack. Front = -y. Batch 9, worker Z2."""
import math
import kit
from kit import C
from parts import extfire as X

META = {
    "id": "brewery.better-gear",
    "kind": "building",
    "size": "extension",
    "variants": 4,
    "name": "Mash tun",
    "no_windows": True,
    "effects": {"smoke_0": {"kind": "steam", "rate": .5}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    a.mirror = v % 2 == 1
    X.pad(p, 1.4, 1.2)
    rr = r.uniform(.48, .52)
    X.mash_tun(p, -.05, .12, r=rr, h=r.uniform(.46, .52), lid=v != 2, seed=v)
    a.socket("smoke_0", (-.05, .02, .7))
    p.stage = 2   # a step for the brewer on the right
    p.box((.3, .4, .26), loc=(.6, .05, .13), colour=X.wood, bevel=.012)
    p.stage = 5
    kit.sack(p, (.58, -.38, .0), s=.75, yaw=.4)
    if v == 1:
        kit.sack(p, (.62, .45, .0), s=.65, yaw=-.3)
