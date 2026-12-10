"""Sawmill extension "Second saw pit": a plank-lined saw pit in the yard with a log laid across it on
two bearers and a pit saw standing in the cut, and a narrow lean-to at the back over a rack of fresh
boards. The saw (blade, tiller and box handle) pumps up and down (hub_0, axis up), like the sawmill's
own trestle saw. Roof in the sawmill's style (plank, tile or thatch). Front = -y.
"""
import math
import kit
from kit import C, mix, mul
from parts import crafts as cr
from parts import producers as pr
from parts import life

META = {
    "id": "sawmill.extra-workplace",
    "kind": "building",
    "size": "extension",
    "variants": 4,
    "name": "Second saw pit",
    "no_windows": True,
    "effects": {"hub_0": {"motion": "pump", "axis": "up", "speed": 0.7, "amount": 0.14}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    roof = ("plank", "tile", "thatch", "plank")[v % 4]
    a.mirror = v % 2 == 1

    py = -.2                      # pit centre
    pw, pd = 1.3, .5
    p.stage = 1
    cr.ground_pad(p, 1.45, 1.25)
    # the pit: a dark hollow with sawdust at the bottom, framed by planks on edge
    p.box((pw - .1, pd - .1, .02), loc=(0, py, .045), colour=mix(C["mud"], C["coal"], .35), wobble=0)
    pr.sawdust(p, .1, py + .02, r=.2, pale=True)
    for k in (-1, 1):
        p.box((pw, .07, .1), loc=(0, py + k * pd / 2, .06), colour=C["plank_dark"], bevel=.01)
        p.box((.07, pd, .1), loc=(k * pw / 2, py, .06), colour=C["plank_dark"], bevel=.01)
    p.stage = 2   # bearers across the pit, back shelter posts
    for bx in (-.42, .42):
        p.box((.12, pd + .2, .1), loc=(bx, py, .16), colour=C["beam"], bevel=.012)
    cr.back_shelter(p, 1.36, .52, .38, 1.0, .8, roof)
    p.stage = 3   # the log on the bearers, sawn along its right half
    zl, lr = .33, .13
    kit.log_x(p, (0, py, zl), length=1.32, r=lr)
    cut = r.uniform(-.08, .02)
    p.box((.6 - cut, lr * 1.4, .03), loc=(cut + (.6 - cut) / 2 + .02, py, zl + lr * .8), colour=C["log_end"], wobble=0)
    p.box((.56 - cut, .2, .04), loc=(cut + (.56 - cut) / 2 + .05, py + .02, zl + lr + .03), rot=(0, -.08, .05),
          colour=lambda co, n: C["log_end"] if n.z > .5 else C["plank"], bevel=.01)   # a board peeling off
    for k in (-1, 1):   # iron dogs holding the log to the bearers
        p.box((.03, .03, .16), loc=(k * .42, py - lr - .02, zl - .02), rot=(.4, 0, 0), colour=C["iron"], wobble=0)
    # the pit saw: blade through the cut into the pit, tiller on top, box handle below
    with life.moving(p, 1):
        b0, b1 = .07, .92
        p.box((.2, .03, b1 - b0), loc=(cut, py - .01, (b0 + b1) / 2), colour=C["iron_light"], bevel=.006)
        for k in range(4):
            p.box((.035, .032, .035), loc=(cut - .11, py - .01, b0 + .15 + k * .2), rot=(0, .78, 0), colour=C["iron_light"])
        p.box((.05, .4, .05), loc=(cut, py - .01, b1 + .03), colour=C["plank_dark"], bevel=.008)   # tiller
        p.box((.045, .045, .14), loc=(cut, py - .01, b1 + .1), colour=C["plank_dark"], wobble=0)
        p.box((.04, .3, .04), loc=(cut, py - .01, b0 + .01), colour=C["plank_dark"], wobble=0)       # box handle
    a.socket("hub_0", (cut, py - .01, zl), yaw=0.0)
    a.socket("work_0", (cut + .25, py - .5, 0), yaw=0.0)
    p.stage = 5   # fresh boards racked under the lean-to, offcuts, a chalk line reel
    for i in range(3 + v % 2):
        p.box((1.05, .16, .04), loc=(-.02 + (i % 2) * .04, .42 + (i % 2) * .03, .1 + i * .05),
              rot=(0, 0, .02 * (i - 1.5)), colour=C["plank"] if i % 2 else mix(C["plank"], C["log_end"], .5), bevel=.008)
    for k in (-1, 1):
        p.box((.12, .3, .08), loc=(k * .42, .42, .04), colour=C["beam"], wobble=0)
    if v % 2 == 0:
        p.box((.3, .08, .07), loc=(.52, -.55, .035), rot=(0, 0, .5), colour=C["log_end"], bevel=.008)    # offcut
    else:
        kit.stump(p, -.55, -.52, s=.55)
