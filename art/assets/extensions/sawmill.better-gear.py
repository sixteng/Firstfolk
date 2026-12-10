"""Sawmill extension "Frame saw": an upright frame saw (a gang saw) between two tall guide posts under
a little cap roof. The sash, a timber frame holding three bright blades, rides up and down in the
guides (hub_0 pump, axis up) through a log fed end-on on a roller carriage, so the camera sees the
blades face on with the log's end grain between them and sawn boards coming out at the back. A crank
wheel on the side says "machine". Roof in the sawmill's style. Front = -y.
"""
import math
import kit
from kit import C, mix, mul
from parts import crafts as cr
from parts import producers as pr
from parts import life

META = {
    "id": "sawmill.better-gear",
    "kind": "building",
    "size": "extension",
    "variants": 4,
    "name": "Frame saw",
    "no_windows": True,
    "effects": {"hub_0": {"motion": "pump", "axis": "up", "speed": 0.9, "amount": 0.1}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    roof = ("tile", "plank", "thatch", "plank")[v % 4]
    a.mirror = v % 2 == 1

    gx = .36                       # guide posts at +-gx
    H = 1.08
    p.stage = 1
    cr.ground_pad(p, 1.4, 1.3)
    for k in (-1, 1):   # sill beams under the guides
        p.box((.2, .5, .1), loc=(k * gx, 0, .05), colour=C["beam"], bevel=.015)
    p.stage = 2   # guide posts, top beam, the carriage rails along y
    for k in (-1, 1):
        p.box((.12, .12, H), loc=(k * gx, 0, H / 2), colour=C["beam"], bevel=.015)
        p.limb((k * gx, -.22, 0), (k * gx, -.04, .5), .035, .03, seg=5, colour=C["beam"])    # raking struts
        p.limb((k * gx, .22, 0), (k * gx, .04, .5), .035, .03, seg=5, colour=C["beam"])
    p.box((2 * gx + .22, .14, .12), loc=(0, 0, H - .02), colour=C["beam"], bevel=.015)
    for k in (-1, 1):
        p.box((.07, 1.22, .08), loc=(k * .16, 0, .24), colour=C["plank_dark"], bevel=.01)
        for yy in (-.5, .5):
            p.box((.07, .07, .2), loc=(k * .16, yy, .1), colour=C["beam"], wobble=0)
    for yy in (-.36, .36):   # rollers
        p.cyl(.04, .04, .36, loc=(0, yy, .3), rot=(0, math.pi / 2, 0), seg=6, colour=C["plank"])
    p.stage = 3   # the log, fed end on: whole at the front, boards out at the back
    zl, lr = .48, .15
    kit.log_x(p, (0, -.3, zl), length=.6, r=lr, yaw=math.pi / 2)
    for i, dx in enumerate((-.1, 0, .1)):
        p.box((.07, .56, 2 * lr * (.75 if i != 1 else .95)), loc=(dx, .3, zl), colour=lambda co, n: C["log_end"] if abs(n.x) > .5 else C["plank"],
              bevel=.008)
    # the sash: two stiles, two rails, three blades through the log; it rides in the guides
    with life.moving(p, 1):
        z0, z1 = .2, .92
        for k in (-1, 1):
            p.box((.07, .09, z1 - z0 + .08), loc=(k * (gx - .1), 0, (z0 + z1) / 2), colour=C["plank_dark"], bevel=.01)
        for zz in (z0, z1):
            p.box((2 * (gx - .1) + .07, .09, .07), loc=(0, 0, zz), colour=C["plank_dark"], bevel=.01)
        for dx in (-.1, 0, .1):
            p.box((.02, .08, z1 - z0 - .04), loc=(dx + .05, -.01, (z0 + z1) / 2), colour=C["iron_light"], wobble=0)
        p.box((.04, .04, .22), loc=(0, .02, z1 + .13), colour=C["iron"], wobble=0)   # pitman eye at the top
    a.socket("hub_0", (0, 0, zl), yaw=0.0)
    p.stage = 4   # the cap roof over the top beam
    pr.lean_to_roof(p, 0, .02, 2 * gx + .3, .5, H + .1, H + .02, oh=.08, th=.06, kind=roof)
    p.stage = 5   # crank wheel on the right post, sawdust, a wedge box
    wx = gx + .12
    p.cyl(.24, .24, .05, loc=(wx, 0, .6), rot=(0, math.pi / 2, 0), seg=12, colour=C["plank"], smooth_shade=False)
    for k in range(3):
        p.box((.03, .44, .04), loc=(wx + .01, 0, .6), rot=(k * math.pi / 3, 0, 0), colour=C["beam"], wobble=0)
    p.limb((wx + .04, .16, .6 - .1), (wx + .18, .16, .6 - .1), .025, .025, seg=5, colour=C["plank_dark"])   # crank handle
    pr.sawdust(p, -.05, -.02, r=.28, pale=True)
    if v % 2 == 0:
        p.box((.22, .18, .12), loc=(-.56, -.45, .06), colour=C["plank_dark"], bevel=.01)
        for k in range(3):
            p.box((.05, .14, .03), loc=(-.6 + k * .05, -.45, .135), rot=(.3, 0, 0), colour=C["log_end"], wobble=0)
    else:
        kit.log_x(p, (-.55, .35, .1), length=.55, r=.1, yaw=math.pi / 2)
