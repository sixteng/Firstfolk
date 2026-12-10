"""Weaver extension "Flying shuttle": the weaver's new gear and the cloth it turns out, with no loom in
sight (so it never reads as the "Second loom"). Behind, under a small lean-to in the weaver's style, an
open rack stacked high with bright bolts of teal, dyed and undyed cloth. In front, an upright warping
frame with pegs down both sides and coloured yarn zigzagging between them, and a basket full of new
iron-tipped boat shuttles. No moving parts. Front = -y.
"""
import math
import kit
from kit import C, mix, mul
from parts import crafts as cr

META = {
    "id": "weaver.better-gear",
    "kind": "building",
    "size": "extension",
    "variants": 4,
    "name": "Flying shuttle",
    "no_windows": True,
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    roof = ("thatch", "tile", "plank", "thatch")[v % 4]
    a.mirror = v % 2 == 1

    p.stage = 1
    cr.ground_pad(p, 1.4, 1.2)
    p.box((1.26, .46, .06), loc=(0, .38, .03), colour=C["plank_dark"], bevel=.01)
    p.stage = 2
    cr.back_shelter(p, 1.36, .58, .36, 1.05, .85, roof, posts_front=False)
    p.stage = 3   # the open rack: three shelves full of bolts
    for sx in (-1, 0, 1):
        p.box((.05, .05, .8), loc=(sx * .58, .5, .4), colour=C["beam"], wobble=0)
    shelves = (.1, .36, .62)
    for z in shelves:
        p.box((1.22, .34, .035), loc=(0, .4, z), colour=C["plank"], bevel=.006)
    cols = (C["cloth"], C["cloth_dark"], C["wool"], C["au_light"], C["cloth"], C["p_blue"], C["cloth_dark"],
            C["au"], C["cloth"], C["wool"])
    k = v * 3
    for si, z in enumerate(shelves):
        n = (4, 4, 3 + v % 2)[si]
        for i in range(n):
            u = (i - (n - 1) / 2) * .28
            c = cols[k % len(cols)]
            if c == C["p_blue"]:          # no player colour on goods: swap for a dyed ochre
                c = C["au_light"]
            cr.bolt(p, u + r.uniform(-.02, .02), .4 + r.uniform(-.04, .03), z + .018, L=.24, r=.075, colour=c)
            k += 1
        if si == 0:   # a second layer of bolts on the bottom shelf
            for i in range(3):
                cr.bolt(p, (i - 1) * .28 + .14, .42, z + .17, L=.24, r=.07, colour=cols[(k + i) % 4])
    p.stage = 5   # the warping frame, front left, turned a little to the camera
    fx, fy_, yaw = -.34, -.3, r.uniform(.2, .32)
    at = cr._at(fx, fy_, yaw)
    W, H = .62, .9
    for u in (-1, 1):
        p.box((.06, .06, H), loc=at(u * W / 2, 0, H / 2), rot=(0, 0, yaw), colour=C["beam"], bevel=.008)
        p.box((.06, .3, .05), loc=at(u * W / 2, 0, .03), rot=(0, 0, yaw), colour=C["beam"], wobble=0)   # feet
    for z in (.15, H - .04):
        p.box((W + .08, .06, .06), loc=at(0, 0, z), rot=(0, 0, yaw), colour=C["beam"], wobble=0)
    pegs = [.28, .42, .56, .7]
    for u in (-1, 1):
        for z in pegs:
            p.box((.03, .08, .03), loc=at(u * (W / 2 - .02), -.04, z), rot=(0, 0, yaw), colour=C["plank"], wobble=0)
    yarn = (C["cloth"], C["au_light"], C["wool"])
    for j, col in enumerate(yarn[:2 + v % 2]):   # each warp colour zigzags between the pegs
        off = j * .025
        for i in range(len(pegs) - 1):
            u0, u1 = (-1, 1) if i % 2 == 0 else (1, -1)
            p.limb(at(u0 * (W / 2 - .03), -.07 - off, pegs[i] + off), at(u1 * (W / 2 - .03), -.07 - off, pegs[i + 1] + off),
                   .009, .009, seg=3, colour=col)
    # basket of new boat shuttles, front right
    bx, by = .44, -.38
    p.cyl(.17, .14, .18, loc=(bx, by, .09), seg=10, colour=C["thatch_dark"])
    p.cyl(.15, .15, .02, loc=(bx, by, .17), seg=10, colour=mul(C["thatch_dark"], .8))
    for i in range(4):
        ang = i * 1.3 + v
        sx0, sy0 = bx + math.cos(ang) * .05, by + math.sin(ang) * .05
        p.sphere(1, loc=(sx0, sy0, .24), scale=(.13, .035, .03), rot=(0, .5 + .2 * (i % 2), ang), u=8, vv=4,
                 colour=C["plank"])
        p.box((.07, .025, .02), loc=(sx0, sy0, .26), rot=(0, .5, ang), colour=yarn[i % 3], wobble=0)
    p.box((.04, .04, .04), loc=(bx + .2, by - .05, .02), colour=C["iron_light"], wobble=0)   # a dropped tip
    a.socket("work_0", (fx + .45, fy_ - .35, 0), yaw=0.0)
