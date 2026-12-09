"""Caravan: the pack donkey that walks between trade houses, carrying up to 6 goods.

A chunky donkey with big ears and a pale muzzle, a wooden pack saddle on a player-colour blanket
(the only player colour), and two panniers hanging on its flanks. The goods themselves are not
baked: the game puts real goods on the six carry sockets (two on top of each pannier, two on the
saddle). Led by nobody: the leading settler is drawn separately at the `lead` socket (halter).
Static walk pose for now (diagonal legs forward); animation comes later with the renderer.
Front = -y. About 1.0 m tall at the ears next to a 1.0 m settler.
"""
import math
from kit import C, mix, mul
from mathutils import noise

META = {
    "id": "caravan",
    "kind": "prop",
    "variants": 4,
    "name": "Caravan (pack donkey)",
    "carry": 6,
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    coat = (mix(C["hair_grey"], C["stone_dark"], .45), mix(C["hide"], C["bark"], .45),
            mix(C["sand"], C["hide"], .55), mix(C["hair_dark"], C["bark"], .35))[v % 4]
    pale = mix(C["fat"], C["plaster_shade"], .4)
    dark = mul(coat, .6)
    pannier = ("wicker", "box", "wicker", "box")[(v + 1) % 4]
    s = r.uniform(.96, 1.04)
    a.mirror = v % 2 == 1

    def coat_col(co, n):   # pale belly, darker back stripe
        c = mix(pale, coat, .35 + .65 * min(1.0, max(0.0, (co.z - .38 * s) / (.2 * s))))
        return mix(c, dark, .5 * max(0.0, n.z) ** 6)

    # body
    bz = .5 * s
    p.sphere(.27 * s, loc=(0, .02, bz), scale=(.82, 1.55, .85), u=10, vv=7, colour=coat_col)
    # legs in a walk pose: front-left and back-right forward
    for sx, fy, fwd in ((-1, -.27, 1), (1, -.27, -1), (-1, .3, -1), (1, .3, 1)):
        hx, hy = sx * .12 * s, fy * s
        foot = (hx, hy - fwd * .09 * s, .04)
        knee = (hx, hy - fwd * .03 * s, .22 * s)
        p.limb((hx, hy, bz - .05), knee, .07 * s, .05 * s, seg=6, colour=coat)
        p.limb(knee, foot, .05 * s, .042 * s, seg=6, colour=lambda co, n: mix(pale, coat, .55 + .45 * min(1.0, co.z / .2)))
        p.cyl(.048 * s, .05 * s, .06, loc=(foot[0], foot[1], .03), seg=6, colour=C["eye"], smooth_shade=False)
    # neck and head, carried low and forward
    nb, nt = (0, -.33 * s, bz + .08), (0, -.5 * s, bz + .36 * s)
    p.limb(nb, nt, .12 * s, .085 * s, seg=7, colour=coat_col)
    p.box((.04, .32 * s, .07), loc=(0, -.43 * s, bz + .3 * s), rot=(-.95, 0, 0), colour=C["hair_dark"], wobble=0)  # mane
    hx, hy, hz = 0, -.62 * s, bz + .38 * s
    p.sphere(.11 * s, loc=(hx, hy, hz), scale=(.85, 1.45, .9), rot=(.45, 0, 0), u=8, vv=6, colour=coat)
    p.sphere(.075 * s, loc=(hx, hy - .14 * s, hz - .07 * s), scale=(1, 1.1, .9), u=8, vv=5, colour=pale)   # muzzle
    for sx in (-1, 1):
        p.cyl(.04 * s, .012, .2 * s, loc=(hx + sx * .06 * s, hy + .08 * s, hz + .13 * s), rot=(-.35, sx * .45, 0), seg=5,
              colour=lambda co, n: mix(coat, C["eye"], .2), smooth_shade=False)    # long ears
        p.box((.022, .022, .022), loc=(hx + sx * .075 * s, hy - .05 * s, hz + .04 * s), colour=C["eye"], wobble=0)
    # halter: a leather band round the nose and a lead ring
    p.cyl(.085 * s, .085 * s, .03, loc=(hx, hy - .1 * s, hz - .04 * s), rot=(math.pi / 2 - .45, 0, 0), seg=8,
          colour=C["leather"], smooth_shade=False)
    p.cyl(.025, .025, .012, loc=(hx, hy - .2 * s, hz - .1 * s), rot=(0, math.pi / 2, 0), seg=6, colour=C["iron"])
    a.socket("lead", (hx, hy - .22 * s, hz - .1 * s), yaw=0)
    # tail with a dark tuft
    p.limb((0, .42 * s, bz + .08), (0, .5 * s, bz - .22 * s), .025, .02, seg=5, colour=coat)
    p.sphere(.04, loc=(0, .5 * s, bz - .26 * s), scale=(1, 1, 1.6), u=6, vv=4, colour=C["hair_dark"])

    # player-colour saddle blanket, wooden pack saddle (sawbuck) on top
    top = bz + .22 * s
    keep, p.player = p.player, True
    p.box((.5 * s, .44 * s, .03), loc=(0, .02, top - .03), colour=C["p_blue"], bevel=.01)
    p.player = keep
    for k in (-1, 1):   # the two crossed-stick frames of the sawbuck
        yy = .02 + k * .16 * s
        p.limb((-.15, yy, top - .02), (.05, yy, top + .17), .02, .02, seg=4, colour=C["plank_dark"])
        p.limb((.15, yy, top - .02), (-.05, yy, top + .17), .02, .02, seg=4, colour=C["plank_dark"])
    p.box((.11, .42 * s, .035), loc=(0, .02, top + .1), colour=C["plank"], bevel=.008)   # bar between the bucks
    p.limb((-.25 * s, -.02, bz - .2 * s), (.25 * s, -.02, bz - .2 * s), .015, .015, seg=4, colour=C["leather"])  # girth
    if v % 2:   # crupper strap back to the tail
        p.limb((0, .3 * s, top - .06), (0, .4 * s, bz - .02), .014, .014, seg=4, colour=C["leather"])

    # panniers on the flanks
    for sx in (-1, 1):
        px, pz = sx * .33 * s, bz - .04
        if pannier == "wicker":
            p.box((.2, .52 * s, .3), loc=(px, .02, pz), bevel=.04,
                  colour=lambda co, n: mix(C["thatch_dark"], C["thatch"], .35 + .35 * noise.noise(co * 14)))
            p.box((.22, .54 * s, .035), loc=(px, .02, pz + .13), colour=C["plank_dark"], wobble=0)   # rim
        else:
            p.box((.2, .52 * s, .3), loc=(px, .02, pz), colour=C["plank_dark"], bevel=.015)
            for k in (-1, 1):
                p.box((.215, .04, .31), loc=(px, .02 + k * .2 * s, pz), colour=C["beam"], wobble=0)
        p.limb((px * .55, .02, top + .05), (px, .02, pz + .14), .012, .012, seg=4, colour=C["leather"])   # strap
        for k, name in ((-1, 0), (1, 1)):
            idx = (0 if sx < 0 else 2) + name
            a.socket(f"carry_{idx}", (px, .02 + k * .13 * s, pz + .16), yaw=0)
    a.socket("carry_4", (0, .02 - .12 * s, top + .12), yaw=0)
    a.socket("carry_5", (0, .02 + .14 * s, top + .12), yaw=0)
