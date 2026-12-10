"""Weaver extension "Flying shuttle": the new loom gear and the cloth it turns out. In front, on a low
trestle bench, the long sley (batten) of a fly-shuttle loom with a shuttle box at each end, the
pointed boat shuttle racing between them (hub_0 pump along x) and the picking stick with its cords
above. Behind it, under a lean-to in the weaver's style, a rack of teal cloth bolts on two shelves.
No warp frame, so it reads apart from the second loom: rolled bolts and a long bright shuttle race.
Front = -y.
"""
import math
import kit
from kit import C, mix, mul
from parts import crafts as cr
from parts import life

META = {
    "id": "weaver.better-gear",
    "kind": "building",
    "size": "extension",
    "variants": 4,
    "name": "Flying shuttle",
    "no_windows": True,
    "effects": {"hub_0": {"motion": "pump", "speed": 1.2, "amount": 0.24}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    roof = ("thatch", "tile", "plank", "tile")[v % 4]
    a.mirror = v % 2 == 1

    p.stage = 1
    cr.ground_pad(p, 1.4, 1.2)
    p.box((1.2, .42, .06), loc=(0, .36, .03), colour=C["plank_dark"], bevel=.01)
    p.stage = 2
    cr.back_shelter(p, 1.34, .56, .34, 1.1, .88, roof, posts_front=False)
    p.stage = 3   # the bolt rack: two shelves on four uprights, full of cloth bolts
    for sx in (-1, 1):
        for sy in (.18, .5):
            p.box((.05, .05, .8), loc=(sx * .55, sy, .4), colour=C["beam"], wobble=0)
    for z in (.12, .44):
        p.box((1.16, .38, .04), loc=(0, .34, z), colour=C["plank"], bevel=.008)
    cols = (C["cloth"], C["cloth_dark"], C["cloth"], C["wool"], C["cloth"], C["cloth_dark"], C["au_light"])
    k = 0
    for z, n in ((.14, 3), (.46, 2 + v % 2)):
        for i in range(n):
            u = (i - (n - 1) / 2) * .36
            cr.bolt(p, u + r.uniform(-.02, .02), .34 + r.uniform(-.03, .03), z, L=.3, r=.08,
                    colour=cols[(k + v) % len(cols)])
            k += 1
    p.stage = 5   # the fly-shuttle sley on its bench in front
    ty = -.32
    for k2 in (-1, 1):
        p.box((.08, .32, .34), loc=(k2 * .5, ty, .17), colour=C["plank_dark"], bevel=.01)
    p.box((1.22, .16, .06), loc=(0, ty, .37), colour=C["plank"], bevel=.01)            # the race board
    p.box((1.22, .04, .14), loc=(0, ty + .08, .46), colour=C["plank_dark"], bevel=.006)  # the reed behind it
    for k2 in (-1, 1):   # shuttle boxes at both ends
        p.box((.2, .18, .12), loc=(k2 * .52, ty, .46), colour=C["beam"], bevel=.012)
    # the picking stick on a peg above the middle, cords out to the pickers in the boxes
    p.box((.05, .05, .5), loc=(0, ty + .12, .65), colour=C["beam"], wobble=0)
    p.box((.04, .04, .22), loc=(0, ty - .02, .82), rot=(.6, 0, 0), colour=C["plank"], wobble=0)
    for k2 in (-1, 1):
        p.limb((0, ty - .06, .74), (k2 * .48, ty, .5), .008, .008, seg=3, colour=C["sack_tie"])
    with life.moving(p, 1):   # the boat shuttle: pointed, iron-tipped, a cop of teal yarn in it
        sx0 = r.uniform(-.1, .1)
        p.sphere(1, loc=(sx0, ty, .43), scale=(.17, .05, .035), u=8, vv=4, colour=C["plank"])
        for k2 in (-1, 1):
            p.cyl(.02, .0, .06, loc=(sx0 + k2 * .19, ty, .43), rot=(0, k2 * math.pi / 2, 0), seg=5, colour=C["iron_light"])
        p.box((.12, .035, .025), loc=(sx0, ty, .46), colour=C["cloth"], wobble=0)
    a.socket("hub_0", (sx0, ty, .43), yaw=math.pi / 2)     # facing = kit x: the shuttle flies sideways
    a.socket("work_0", (0, ty - .45, 0), yaw=0.0)
    if v % 2 == 0:   # a bolt on the bench end, just finished
        cr.bolt(p, .5, -.62, 0, L=.32, r=.07, colour=C["cloth"], yaw=.3)
