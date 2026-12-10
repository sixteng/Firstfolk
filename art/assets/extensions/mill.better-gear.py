"""Mill extension "Dressed stones": spare millstones, freshly dressed, leaning in a timber rack under a
little lean-to, and one stone lying face up on a low trestle being dressed, with the mill bill (the
dressing pick) and a staff on it. The dark furrow harps on the stone faces say "millstones" from the
game camera; the rack and the work trestle say "kept and cared for". Roof in the mill's cap style.
No moving parts. Front = -y.
"""
import math
import kit
from kit import C, mix, mul
from parts import crafts as cr
from parts import food as fd

META = {
    "id": "mill.better-gear",
    "kind": "building",
    "size": "extension",
    "variants": 4,
    "name": "Dressed stones",
    "no_windows": True,
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    roof = ("thatch", "plank", "thatch", "plank")[v % 4]
    n_stones = (3, 2, 3, 2)[v % 4]
    a.mirror = v % 2 == 1

    p.stage = 1
    cr.ground_pad(p, 1.4, 1.2)
    p.box((1.2, .32, .1), loc=(0, .34, .05), colour=fd.stone_col, bevel=.02)       # stone sill for the rack
    p.stage = 2
    cr.back_shelter(p, 1.36, .62, .3, 1.08, .86, roof, posts_front=False)
    # the rack: a back rail the stones lean on, chocks on the sill
    for zz in (.42, .72):
        p.box((1.24, .07, .07), loc=(0, .5, zz), colour=C["beam"], bevel=.01)
    p.stage = 3   # the leaning stones, faces (furrows) to the front
    xs = {3: (-.43, 0, .43), 2: (-.28, .28)}[n_stones]
    for i, x in enumerate(xs):
        rr = r.uniform(.25, .27) if n_stones == 3 else r.uniform(.3, .33)
        lean = r.uniform(.2, .28)
        cr.millstone(p, (x + r.uniform(-.03, .03), .33, rr + .1), (math.pi / 2 - lean, 0, 0), r=rr, t=.1,
                     furrows=True)
        p.box((.12, .08, .06), loc=(x, .2, .13), colour=C["plank_dark"], wobble=0)  # chock
    p.stage = 5   # the dressing trestle in front, a stone face up on it
    tx, ty = r.uniform(-.12, .08), -.3
    for k in (-1, 1):
        p.box((.1, .5, .2), loc=(tx + k * .22, ty, .1), colour=C["beam"], bevel=.012)
    p.box((.62, .55, .05), loc=(tx, ty, .225), colour=C["plank_dark"], bevel=.01)
    cr.millstone(p, (tx, ty, .3), (0, 0, r.uniform(0, 1)), r=.3, t=.1)
    # mill bill: a wooden thrift (handle) with a steel bill wedged in its head
    p.box((.3, .04, .04), loc=(tx + .2, ty - .18, .37), rot=(0, 0, .5), colour=C["plank"], wobble=0)
    p.box((.04, .14, .035), loc=(tx + .32, ty - .1, .37), rot=(0, 0, .5), colour=C["iron_light"], wobble=0)
    # the staff (a straight-edge with red raddle) leaning on the trestle
    p.box((.46, .05, .03), loc=(tx - .44, ty + .05, .2), rot=(0, -.55, .2), colour=C["plank"], wobble=0)
    p.box((.38, .052, .01), loc=(tx - .44, ty + .05, .215), rot=(0, -.55, .2), colour=C["brick"], wobble=0)
    if v % 2 == 0:
        p.cyl(.07, .06, .14, loc=(.55, -.45, .07), seg=8, colour=C["plank_dark"])            # pot of raddle
        p.cyl(.055, .055, .01, loc=(.55, -.45, .145), seg=8, colour=C["brick_dark"])
