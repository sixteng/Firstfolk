"""Generic extension: Storage shed (any workshop without its own model).

An open-fronted lean-to, boarded at the back and on one side, with a few crates, sacks and a barrel
under it: more room for the workshop's goods. Front = -y. Fits 1.5 x 1.3 kit metres, 1.2 tall.
"""
import kit
from kit import C
from parts import extensions as X, yards as Y, settlement as S

META = {
    "id": "ext.storage-shed",
    "kind": "building",
    "size": "extension",
    "variants": 4,  # brief says 3; build.py wants at least 4 for buildings
    "name": "Storage shed",
    "no_windows": True,
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    roof = X.ROOFS[v % 3]
    a.mirror = v % 2 == 1
    w, d = r.uniform(1.22, 1.26), r.uniform(1.0, 1.04)
    X.floor(p, w, d, "stone" if v == 2 else "plank")
    yb = X.lean_to(a, w, d, r.uniform(1.0, 1.04), r.uniform(.74, .78), roof=roof, left=True)
    # stage 5: the stored stuff
    Y.crate_stack(p, -w / 2 + .38, yb - .5, r, n=4 if v != 1 else 3)
    kit.sack(p, (.3, yb - .2, 0), s=.95, yaw=r.uniform(-.4, .4))
    kit.sack(p, (.5, yb - .32, 0), s=.85, yaw=r.uniform(-.6, .6))
    kit.sack(p, (.38, yb - .25, .2), s=.75, yaw=r.uniform(-.6, .6))
    S.barrel(p, w / 2 - .2, -d / 2 + .28, s=.95)
    X.back_dressing(p, ("rope", "planks", "rope", "planks")[v], 0, d / 2, h=.72)
    if v != 1:
        Y.crate(p, .08, -d / 2 + .3, s=.34, yaw=r.uniform(-.3, .3), dark=True)
