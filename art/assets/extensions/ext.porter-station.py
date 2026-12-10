"""Generic extension: Porter station (any workshop without its own model).

A porters' rest spot that rhymes with the porter lodge and the depot's porter bench: a bench under a
little roof, a pack frame and a carrying yoke on pegs on the back boards, the porter emblem over them,
a sack and boots by the bench, and a lantern post at the front corner. Front = -y.
Life: the lantern burns (a.fire(0.4), glow_0).
"""
import kit
from kit import C
from parts import extensions as X, depot_addons as D, settlement as S, life

META = {
    "id": "ext.porter-station",
    "kind": "building",
    "size": "extension",
    "variants": 4,  # brief says 3; build.py wants at least 4 for buildings
    "name": "Porter station",
    "no_windows": True,
    "effects": {"glow_0": {"radius": .5}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    roof = X.ROOFS[v % 3]
    a.mirror = v % 2 == 1
    w, d = r.uniform(1.2, 1.25), .66
    cy = .3                          # the roofed bench sits at the back; the front is the porters' standing room
    X.floor(p, 1.36, 1.2, "stone")
    yb = X.lean_to(a, w, d, r.uniform(1.0, 1.04), r.uniform(.8, .84), roof=roof, cy=cy)
    S.bench(p, -.05, yb - .2, L=.8)
    # pegs, two pack frames and the yoke on the back boards; the emblem above
    p.box((.9, .05, .05), loc=(0, yb - .02, .78), colour=C["beam"], wobble=0)
    D.pack_frame(p, -.32, yb - .01, .14, s=.95)
    D.pack_frame(p, .33, yb - .01, .16, s=.9, lean=.08)
    D.yoke(p, 0, yb - .08, .74, w=.5)
    D.emblem(p, 0, cy + d / 2 - .02, .6, C["p_blue"], facing=1, w=.46, h=.22)   # on the back face: seen when turned
    kit.sack(p, (.42, yb - .3, 0), s=.9, yaw=r.uniform(-.5, .5))
    D.boots(p, -.45, cy - d / 2 - .12, yaw=.3)
    # lantern post at the front corner
    lx, ly = .52, -.5
    p.stage = 2
    p.box((.08, .08, 1.0), loc=(lx, ly, .5), colour=C["beam"], bevel=.01)
    p.box((.2, .2, .1), loc=(lx, ly, .05), colour=C["stone"], bevel=.02)
    p.stage = 5
    life.lantern(a, lx - .04, ly, .98, "glow_0", out=(-1, 0), bracket=.16)
    if v == 2:
        S.barrel(p, -.5, -.38, s=.8)
