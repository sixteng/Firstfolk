"""Weaponsmith: iron + fuel in, weapons out.

Silhouette: a tall, narrow, all-stone forge hall with its gable turned to the camera (the toolsmith
shows its long timber side) and a massive square stone chimney stack built up the outside of the
right wall, the tallest thing on the building. The forge glows through a barred opening beside the
door. Job props: an A-frame rack of spears with round shields (player-colour bosses) and a straw
practice dummy in the yard. Darker, heavier stone than any other building so it reads stern.
Front = -y.
"""
import math
import kit
from kit import C, mix, mul, smooth
from parts import settlement as st
from parts import producers as pr
from parts import farmstead as fs
from parts import smithy as sm
from parts import yards as Y

META = {
    "id": "weaponsmith",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Weaponsmith",
    # life effects (ASSET_SPEC): the barred forge opening flickers and lights the yard, sparks spit out
    # through the bars, hearth smoke from the big stack (the forge is inside: no bellows to show)
    "effects": {"smoke_0": {"kind": "hearth", "rate": 1.2}, "glow_0": {"radius": 1.1},
                "spark_0": {"rate": .8}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    roof = ("tile", "plank", "tile", "thatch", "tile", "plank")[v % 6]
    stack = ("stepped", "plain", "buttressed")[v % 3]
    yard = ("dummy", "dummy", "target")[(v // 2) % 3]
    a.mirror = v % 2 == 1
    w, d = r.uniform(1.95, 2.1), r.uniform(2.3, 2.5)
    hgt, rise = r.uniform(1.4, 1.5), r.uniform(1.0, 1.15)
    cx = -.3
    xl, xr = cx - w / 2, cx + w / 2
    z0 = .32

    p.stage = 1
    st.plinth(p, w + .3, d + .3, z0, cx=cx)
    door_x = cx - .42
    p.box((.66, .32, .12), loc=(door_x, -d / 2 - .26, .06), colour=C["stone"], bevel=.03)

    p.stage = 2   # quoins (inside the helper), rubble walls at 3
    sm.stone_walls(p, w, d, hgt, z0, cx=cx, seed=v)
    p.stage = 3
    for y in (-d / 2 + .02, d / 2 - .08):
        fs.gable_tri_y(p, w - .02, z0 + hgt, rise - .05, y, sm.dark_stone, cx=cx, thick=.06)
    st.door(a, door_x, -d / 2, z0, w=.5, h=.86, colour=mul(C["door"], .85))
    p.box((.66, .1, .1), loc=(door_x, -d / 2 - .05, z0 + .93), colour=C["stone"], bevel=.02)   # lintel stone
    # the forge opening: a deep glowing hole behind iron bars, a sooty lintel above
    fx = cx + .45
    a.fire.box((.5, .05, .42), loc=(fx, -d / 2 - .02, z0 + .62),                  # live forge fire (_FIRE)
               colour=lambda co, n: mix(C["fire"], C["ember"], smooth(z0 + .45, z0 + .83, co.z)))
    a.socket("glow_0", (fx, -d / 2 - .45, 0))
    a.socket("spark_0", (fx, -d / 2 - .12, z0 + .55))
    for i in range(4):
        p.box((.03, .04, .46), loc=(fx - .18 + i * .12, -d / 2 - .06, z0 + .62), colour=C["iron"], wobble=0)
    p.box((.66, .1, .1), loc=(fx, -d / 2 - .05, z0 + .89), colour=C["soot"], bevel=.02)
    p.box((.62, .16, .06), loc=(fx, -d / 2 - .08, z0 + .38), colour=C["stone"], bevel=.015)    # sill
    p.mark()
    p.box((.66, .02, .55), loc=(fx, -d / 2 - .01, z0 + 1.15), colour=sm.dark_stone, wobble=0)   # soot plume
    fd_soot = p.since()
    from parts import food as fd
    fd.soot_paint(p, fd_soot, lambda co: .75 * smooth(z0 + 1.45, z0 + .9, co.z))
    # a small loft window high in the gable
    st.window(a, cx, -d / 2, z0 + hgt + .35, "front", shutter=False, w=.2, h=.24)

    p.stage = 4
    fs.gable_roof_y(p, w, d, rise, z0 + hgt, oh=r.uniform(.2, .26), kind=roof, cx=cx)

    # the big chimney stack up the outside of the right wall (4.5: above the eaves part)
    p.stage = 3
    sx, sy = xr + .3, r.uniform(-.05, .25)
    sw, sd_ = .62, .82
    top = z0 + hgt + rise + r.uniform(.75, .95)

    def stk(co, n):
        c = mix(sm.dark_stone(co, n), C["stone"], .2 * max(0.0, n.z))
        return mix(c, C["soot"], .75 * smooth(top - .6, top, co.z))
    zb = z0 + hgt * .6
    p.box((sw + .14, sd_ + .14, zb), loc=(sx + .05, sy, zb / 2), colour=stk, bevel=.03)   # broad base
    if stack == "buttressed":
        p.prism([(sx + .05 + (sw + .14) / 2, sy - .2, 0), (sx + .05 + (sw + .14) / 2 + .35, sy - .2, 0),
                 (sx + .05 + (sw + .14) / 2, sy - .2, zb)], (0, .4, 0), stk)
    p.stage = 4.5
    zm = z0 + hgt + .35
    p.box((sw, sd_, zm - zb + .05), loc=(sx, sy, (zm + zb) / 2), colour=stk, bevel=.03)
    if stack == "stepped":
        p.box((sw + .1, sd_ + .1, .1), loc=(sx, sy, zm), colour=sm.stone_col, bevel=.02)
        sw2, sd2 = sw - .12, sd_ - .18
    else:
        sw2, sd2 = sw - .04, sd_ - .06
    p.box((sw2, sd2, top - zm), loc=(sx, sy, (top + zm) / 2), colour=stk, bevel=.03)
    p.box((sw2 + .12, sd2 + .12, .1), loc=(sx, sy, top), colour=C["soot"], bevel=.02)
    for k in (-1, 1):   # two flue pots
        p.cyl(.08, .07, .22, loc=(sx, sy + k * sd2 * .22, top + .14), seg=6, colour=C["soot"], smooth_shade=False)
    a.socket("smoke_0", (sx, sy - sd2 * .22, top + .3))   # the front pot smokes

    p.stage = 5
    # the yard: the weapon rack (job prop) on the left, the dummy or a butt target on the right
    rx_, ry_ = xl + .15, -d / 2 - .7
    sm.weapon_rack(p, rx_, ry_, L=1.15, yaw=r.uniform(-.12, .05), spears=5, shields=2, seed=v)
    if yard == "dummy":
        sm.practice_dummy(p, xr + .4, -d / 2 - .8, yaw=r.uniform(-.3, .3))
    else:   # straw butt target on a trestle, with a spear stuck in it
        tx, ty = xr + .4, -d / 2 - .8
        for k in (-1, 1):
            p.limb((tx + k * .25, ty + .2, 0), (tx + k * .2, ty, .85), .03, .03, seg=4, colour=C["beam"])
        p.cyl(.36, .36, .22, loc=(tx, ty - .05, .72), rot=(math.pi / 2 - .15, 0, 0), seg=10,
              colour=lambda co, n: mix(C["thatch"], C["thatch_dark"], .3 + .3 * kit.noise.noise(co * 8)), smooth_shade=False)
        keep, p.player = p.player, True
        p.cyl(.12, .12, .02, loc=(tx, ty - .17, .74), rot=(math.pi / 2 - .15, 0, 0), seg=8, colour=C["p_blue"],
              smooth_shade=False)
        p.player = keep
        p.limb((tx + .05, ty - .1, .7), (tx + .2, ty - .55, .98), .014, .012, seg=4, colour=C["plank"])
    Y.ridge_pennant(p, cx, d / 2 - .02, z0 + hgt + rise - .08, C["p_blue"], h=.6)   # batch 6: colour from every side
    kit.banner(p, xl - .1, d / 2 - .2, 0, C["p_blue"], h=r.uniform(1.6, 1.85))
    # a grinding stone for edges, by the chimney
    pr.grindstone(p, sx + .15, sy - .85)
    sm.quench_tub(p, xr + .35, d / 2 - .05)

    a.socket("in_0", (xl - .55, .35, 0), yaw=math.pi / 2)              # iron by the left wall
    a.socket("in_1", (xr + .55, d / 2 + .45, 0), yaw=0)               # fuel behind, at the stack
    a.socket("out_0", (cx + .45, -d / 2 - .75, 0), yaw=0)                # weapons out front, between door and dummy
    a.socket("door", (door_x, -d / 2 - .3, 0))
    a.socket("entry", (door_x, -d / 2 - 1.3, 0))
    pr.construction_site_at(p, cx, w, d, z0, hgt)


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
