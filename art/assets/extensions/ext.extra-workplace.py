"""Generic extension: Extra workplace (any workshop without its own model).

A neutral covered workbench: a lean-to boarded at the back and one side, a workbench with a vice, a
board of tools on the back wall, a stool and a bucket. Front = -y.
"""
from kit import C
from parts import extensions as X, farmyard as F

META = {
    "id": "ext.extra-workplace",
    "kind": "building",
    "size": "extension",
    "variants": 4,  # brief says 3; build.py wants at least 4 for buildings
    "name": "Extra workplace",
    "no_windows": True,
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    roof = X.ROOFS[(v + 2) % 3]
    a.mirror = v % 2 == 1
    w, d = r.uniform(1.24, 1.28), r.uniform(1.0, 1.04)
    X.floor(p, w, d)
    yb = X.lean_to(a, w, d, r.uniform(1.04, 1.08), r.uniform(.8, .84), roof=roof, right=True, side_h=.55)
    X.workbench(p, -.05, -.02, L=.95)   # forward, so it shows under the front eave
    # tools on the back boards, above the bench
    yf = X.peg_board(p, -.05, yb - .01, .9, .6, .2)
    for i, k in enumerate(("saw", "hammer", "axe", "chisels")):
        X.bright_tool(p, k, -.4 + i * .23, yf - .03, .8, s=.7)
    # a part on the bench, a stool in front, a bucket by the post
    p.box((.32, .1, .07), loc=(-.25, -.0, .62), rot=(0, 0, .25), colour=C["log_end"], bevel=.006)
    X.stool(p, -.42 + r.uniform(-.05, .05), -d / 2 + .2)
    p.box((.24, .1, .05), loc=(.15, .02, .62), rot=(0, 0, -.2), colour=C["iron_light"], wobble=0)   # a plane / blade on the bench
    F.bucket(p, w / 2 - .22, -d / 2 + .22)
    X.back_dressing(p, ("tools", "planks", "tools", "firewood")[v], 0, d / 2, h=.78)
