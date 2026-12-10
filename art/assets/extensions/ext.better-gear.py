"""Generic extension: Better gear (any workshop without its own model).

"This place got better": a little roofed rack of bright new tools (pale new handles, shining iron),
an iron-banded gear chest standing open in front of it, and a grindstone to keep the edges keen.
Front = -y.
"""
from kit import C
from parts import extensions as X, producers as pr

META = {
    "id": "ext.better-gear",
    "kind": "building",
    "size": "extension",
    "variants": 4,  # brief says 3; build.py wants at least 4 for buildings
    "name": "Better gear",
    "no_windows": True,
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    roof = X.ROOFS[(v + 1) % 3]
    a.mirror = v % 2 == 1
    w, d, cy = r.uniform(1.18, 1.24), .5, .36
    X.floor(p, 1.3, 1.16, "stone" if v != 1 else "plank")
    # a shallow rack roof on four posts with new-wood boards at the back
    yb = X.lean_to(a, w, d, r.uniform(1.06, 1.1), r.uniform(.9, .94), roof=roof, cy=cy)
    yf = X.peg_board(p, 0, yb - .01, w - .16, .2, .62, wood=X.NEW_WOOD)
    kinds = ("axe", "saw", "hammer", "tongs", "pick", "saw", "adze")
    n = 5
    for i in range(n):
        X.bright_tool(p, kinds[(i + v) % len(kinds)], -(w - .3) / 2 + i * (w - .3) / (n - 1), yf - .03, .76, s=.95)
    # the open gear chest in front, a second closed one, and the grindstone
    X.iron_chest(p, -.22, -.2, w=.46, d=.3, h=.26, yaw=r.uniform(-.15, .15))
    for k in range(3):       # new tools sticking up out of the open chest, bright heads on top
        tx = -.34 + k * .12
        p.limb((tx, -.22, .15), (tx + .02, -.24, .44 + .04 * (k % 2)), .015, .015, seg=4, colour=X.NEW_WOOD)
        p.box((.13 if k != 1 else .06, .035, .06), loc=(tx + .02, -.24, .46 + .04 * (k % 2)), colour=C["iron_light"],
              wobble=0)
    pr.grindstone(p, .4, -.25)
    X.back_dressing(p, ("planks", "rope", "planks", "rope")[v], 0, cy + d / 2, h=.86)
    if v == 2:
        X.iron_chest(p, .4, .05, w=.4, d=.28, h=.24, lid_open=False)
