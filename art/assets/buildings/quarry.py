"""Quarry: the stone cutter's yard. Stone comes from nearby stone-outcrop nature assets; this is where
the blocks are dressed.

Reads from the camera through a tall three-legged shear hoist with a rough block hanging from it,
a pale patch of chippings, and a mason's banker (bench) with a half-dressed block. A small
stone cutter's shed sits at the back left. Front = -y.
"""
import math
import kit
from kit import C, mix, smooth
from parts import producers as pr
from parts import yards as Y

META = {
    "id": "quarry",              # = building id in mods/base/production.json
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Quarry",
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    walls = ("stone", "plank", "timber", "stone", "timber", "plank")[v % 6]
    roof = ("thatch", "tile", "thatch", "thatch", "tile", "thatch")[v % 6]
    haul = ("sledge", "sledge", "rollers", "sledge", "rollers", "sledge")[v % 6]
    a.mirror = v % 2 == 1

    w, d = r.uniform(1.75, 1.95), r.uniform(1.45, 1.6)
    hgt, pitch = r.uniform(1.0, 1.12), r.uniform(.8, .95)
    hx, hy = -.7, .55

    p.stage = 1  # foundation: plinth, doorstep, and the trodden yard of chippings
    p.box((w + .25, d + .25, .26), loc=(hx, hy, .13), bevel=.04,
          colour=lambda co, n: mix(C["stone_dark"], C["stone"], .4 + .6 * max(0, n.z)))
    z0 = .26
    door_x = hx + r.uniform(-.25, .05)
    p.box((.6, .28, .1), loc=(door_x, hy - d / 2 - .22, .05), colour=C["stone"], bevel=.03)
    pr.chippings(p, .45, -.35, rx=1.25, ry=.95, seed=v)

    p.stage = 2
    if walls == "plank":
        kit.plank_walls(p, w, d, hgt, z0, cx=hx, cy=hy, boards=4)
    else:
        kit.timber_walls(p, w, d, hgt, z0, cx=hx, cy=hy, braces=r.random() < .5)
    p.stage = 3
    if walls == "stone":  # the stone cutter's own shed: stone up to the eaves on the lower half
        kit.stone_socle(p, w, d, .7, z0, cx=hx, cy=hy)
    kit.gable_end(p, w, d, pitch, z0 + hgt, C["plaster"] if walls == "timber" else C["plank"], cx=hx, cy=hy)
    p.box((.44, .08, .74), loc=(door_x, hy - d / 2 - .03, z0 + .37), colour=C["door"], bevel=.02)
    p.box((.05, .04, .05), loc=(door_x + .13, hy - d / 2 - .08, z0 + .39), colour=C["iron"])
    kit.window(p, a.wnd, hx - w / 2, hy + r.uniform(-.2, .2), z0 + .62, "side")
    if door_x < hx - .05:
        kit.window(p, a.wnd, door_x + .65, hy - d / 2, z0 + .62, "front")

    p.stage = 4
    kit.gable_roof(p, w, d, pitch, z0 + hgt, cx=hx, cy=hy, oh=r.uniform(.24, .3), kind=roof)

    # finishing: the hoist, the banker, hauling gear, tools
    p.stage = 5
    hox, hoy = r.uniform(1.05, 1.2), r.uniform(.35, .5)
    pr.shear_hoist(p, hox, hoy, h=r.uniform(2.45, 2.65), spread=.72, seed=v)
    bx, by = r.uniform(-.55, -.35), -.75
    pr.banker(p, bx, by, yaw=r.uniform(-.15, .15), seed=v + 3)
    a.socket("work_0", (bx, by - .55, 0), yaw=0)
    if haul == "sledge":
        pr.stone_sledge(p, r.uniform(.55, .75), -1.05, yaw=r.uniform(-.3, -.1))
    else:  # rollers and a lever bar
        for k in range(3):
            p.cyl(.07, .07, .8, loc=(.55 + k * .3, -1.0, .07), rot=(math.pi / 2, 0, .1), seg=7, colour=C["plank_dark"])
        p.limb((.25, -1.35, .03), (1.25, -1.15, .1), .03, .03, seg=4, colour=C["iron"])
    # broken spoil heaped against the shed side, a water bucket for the saw and dust
    pr.rough_stone(p, (hx + w / 2 + .3, hy + .55, .12), (.3, .25, .2), seed=v + 7)
    pr.rough_stone(p, (hx + w / 2 + .5, hy + .3, .08), (.2, .18, .14), seed=v + 9)
    if r.random() < .6:
        p.cyl(.12, .1, .22, loc=(bx + .85, by + .1, .11), seg=8, colour=C["plank_dark"])
    a.socket("out_0", (1.05, -.55, 0), yaw=0)        # dressed stone stacks here, by the hoist

    # ---- back (batch 6, every side counts): dressed blocks stacked behind the shed on skids, a back
    # window, a lean-to rack of crowbars and wedges; the hoist already pokes over the roof from most turns
    rr = Y.rng(a, 81)
    yb = hy + d / 2
    Y.back_window(a, hx + .3, yb, z0 + .62, w=.24, h=.22)
    sx0 = hx - w / 2 + .35
    for u in (-.05, .55):                                                   # skids under the stack
        p.box((1.2, .09, .08), loc=(sx0 + .45, yb + .42 + u, .04), colour=C["beam"], wobble=0)
    for i in range(4):
        for j in range(2):
            Y.block(p, (sx0 + i * .34, yb + .42 + j * .3, .08), yaw=rr.uniform(-.06, .06))
    for i in range(1 + v % 2 + 1):
        Y.block(p, (sx0 + .17 + i * .34, yb + .55, .3), yaw=rr.uniform(-.1, .1))
    rx = hx + w / 2 - .25                                                    # tool rack on the back wall
    p.box((.7, .05, .06), loc=(rx - .1, yb + .1, z0 + .75), colour=C["beam"], wobble=0)
    for k in range(3):
        p.limb((rx - .35 + k * .2, yb + .2, .02), (rx - .35 + k * .2 + .04, yb + .12, z0 + .8), .018, .016, seg=4,
               colour=C["iron"] if k != 1 else C["plank_dark"])
    pr.rough_stone(p, (rx + .15, yb + .55, .1), (.22, .2, .15), seed=v + 11)

    kit.banner(p, hx - w / 2 - .1, hy + d / 2 - .05, 0, C["p_blue"], h=r.uniform(1.2, 1.45))
    a.socket("door", (door_x, hy - d / 2 - .28, 0))
    a.socket("entry", (door_x, hy - d / 2 - 1.2, 0))
    pr.construction_site_at(p, hx, w, d, z0, hgt, cy=hy)


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
