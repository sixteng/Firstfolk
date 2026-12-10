"""Woodworker extension: Second bench.

A second open plank workshop like the one on the woodworker's cottage: a lean-to with a plank roof
(thatch or tile to match the parent's shed roof), a workbench with a wooden leg vice and a lathe bed,
a shaving horse in front, pale shavings, and finished handles leaning on the side. Front = -y.
"""
import kit
from kit import C, mix
from parts import extensions as X

META = {
    "id": "woodworker.extra-workplace",
    "kind": "building",
    "size": "extension",
    "variants": 4,  # brief says 3; build.py wants at least 4 for buildings
    "name": "Second bench",
    "no_windows": True,
}


def shavings(p, x, y, r=.25):
    p.sphere(r, loc=(x, y, 0), scale=(1, .8, .18), ico=1, jitter=.2, seed=int(x * 13 + y * 7), smooth_shade=True,
             colour=lambda co, n: mix(C["log_end"], C["plank"], .3 + .4 * kit.noise.noise(co * 5)))


def build(a):
    p, r, v = a.p, a.rng, a.variant
    roof = ("plank", "plank", "thatch", "tile")[v]          # the woodworker's shed roof is mostly plank
    a.mirror = v % 2 == 1
    w, d = r.uniform(1.26, 1.3), r.uniform(1.02, 1.06)
    X.floor(p, w, d)
    yb = X.lean_to(a, w, d, r.uniform(1.04, 1.08), r.uniform(.8, .84), roof=roof, right=True, side_h=.6)
    bx, by = -.12, yb - .22
    X.workbench(p, bx, by, L=.95, top=C["plank"])
    p.box((.42, .08, .08), loc=(bx + .08, by - .05, .63), colour=C["plank_dark"], wobble=0)          # lathe bed
    p.box((.28, .07, .04), loc=(bx - .28, by + .05, .61), rot=(0, 0, .3), colour=C["log_end"], bevel=.005)
    for k in range(3):                                                                              # chisels on the wall
        p.box((.03, .02, .24), loc=(bx - .32 + k * .14, yb - .03, .74), rot=(0, .15 * (k - 1), 0),
              colour=C["plank_dark"], wobble=0)
    # shaving horse at the open front
    hx, hy = -.15, -d / 2 + .3
    p.box((.8, .13, .06), loc=(hx, hy, .36), rot=(0, -.08, 0), colour=C["plank"], bevel=.01)
    for kx in (-.32, .28):
        for ky in (-1, 1):
            p.limb((hx + kx, hy + ky * .07, 0), (hx + kx, hy, .35), .024, .024, seg=4, colour=C["plank_dark"])
    p.box((.22, .15, .11), loc=(hx + .12, hy, .45), rot=(0, -.2, 0), colour=C["plank_dark"], bevel=.01)
    p.box((.05, .05, .46), loc=(hx + .05, hy, .5), rot=(0, .35, 0), colour=C["beam"], wobble=0)
    shavings(p, hx + .3, hy - .02, r=.26)
    X.back_dressing(p, ("planks", "firewood", "planks", "firewood")[v], 0, d / 2, h=.78)
    shavings(p, bx + .2, by - .32, r=.22)
    # finished handles leaning on the side boards
    for k in range(2 + v % 2):
        ly = -d / 2 + .3 + k * .13
        p.limb((w / 2 - .28, ly, 0), (w / 2 - .08, ly + .02, .7), .016, .014, seg=4, colour=C["log_end"])
