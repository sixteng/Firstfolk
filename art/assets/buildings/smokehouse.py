"""Smokehouse: meat or fish + salt or firewood in, preserved food out.

Silhouette: a tall, narrow, soot-darkened hut with a steep roof and a raised smoke vent along the
ridge (a second little roof on stubby posts, with smoke-black gaps). Job prop: a pent eave on the
front with a rail of fish and hams hanging under it. A small open log store on one side.
Nothing else in the village is this tall and thin except the mill. Front = -y.
"""
import math
import kit
from kit import C, mix, smooth
from mathutils import noise, Vector
from parts import food as fd
from parts import settlement as st
from parts import producers as pr
from parts import yards as Y

META = {
    "id": "smokehouse",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Smokehouse",
    # life effects (ASSET_SPEC): the job is smoke. Thick smoke from the ridge vent, and a thin wisp from
    # each gable vent (or from under the front eave on variants without); no visible fire (it smoulders inside)
    "effects": {"smoke_0": {"kind": "hearth", "rate": 1.6}, "smoke_1": {"kind": "hearth", "rate": .4},
                "smoke_2": {"kind": "hearth", "rate": .4}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    walls = ("plank", "stone", "plank", "timber", "stone", "plank")[v % 6]
    roof = ("thatch", "tile", "tile", "thatch", "thatch", "tile")[v % 6]
    hang = ("fish", "mix", "ham", "fish", "mix", "ham")[v % 6]
    vents = v % 2 == 0           # extra smoke holes in the gables
    a.mirror = v % 2 == 1
    w, d = r.uniform(1.5, 1.65), r.uniform(1.35, 1.5)
    hgt, pitch = r.uniform(1.95, 2.15), r.uniform(.95, 1.1)
    cx, cy = -.2, .3
    z0 = .25

    p.stage = 1
    st.plinth(p, w + .3, d + .3, z0, cx=cx, cy=cy)
    p.box((.6, .3, .1), loc=(cx - .2, cy - d / 2 - .25, .05), colour=C["stone"], bevel=.03)

    p.stage = 2
    p.mark()
    if walls == "timber":
        kit.timber_walls(p, w, d, hgt, z0, cx=cx, cy=cy, braces=True)
    else:
        kit.plank_walls(p, w, d, hgt, z0, cx=cx, cy=cy, boards=5)
    p.stage = 3
    if walls == "stone":
        p.box((w + .1, d + .1, hgt * .7), loc=(cx, cy, z0 + hgt * .35), bevel=.04, wobble=0,
              colour=lambda co, n: mix(fd.stone_col(co, n), fd.SOOT, .3 * smooth(z0, z0 + hgt, co.z)))
    # smoke stains: the upper walls darken toward soot under the eaves, in uneven vertical streaks
    zs0, zs1 = z0 + hgt * .3, z0 + hgt

    def wall_soot(co):
        streak = .6 + .4 * noise.noise(Vector(((co.x + co.y) * 5.0, v * 1.7, co.z * .4)))
        return .8 * smooth(zs0, zs1, co.z) * streak
    fd.soot_paint(p, p.since(), wall_soot)
    p.box((w + .06, d + .06, .14), loc=(cx, cy, z0 + hgt - .07), colour=fd.SOOT, wobble=0)   # black band under the eaves
    kit.gable_end(p, w, d, pitch, z0 + hgt, fd.SOOT if vents else C["plank_dark"], cx=cx, cy=cy)
    for k, sx in enumerate((-1, 1)):
        if vents:
            p.box((.06, .3, .16), loc=(cx + sx * (w / 2 + .01), cy, z0 + hgt + pitch * .45), colour=C["window"], wobble=0)
        # gable vents smoke thinly; without vents the wisp seeps out under the front eave
        a.socket(f"smoke_{k + 1}", (cx + sx * (w / 2 + .12), cy, z0 + hgt + pitch * .5) if vents else
                 (cx + sx * w * .3, cy - d / 2 - .38, z0 + hgt - .1))   # clear of the roof overhang
    st.door(a, cx - .2, cy - d / 2, z0, w=.46, h=.82, colour=fd.SOOT if v % 3 == 0 else None)
    st.window(a, cx + w / 2, cy + .1, z0 + 1.0, "right", w=.2, h=.2)

    p.stage = 4
    roh = r.uniform(.22, .28)
    p.mark()
    kit.gable_roof(p, w, d, pitch, z0 + hgt, oh=roh, kind=roof, cx=cx, cy=cy)
    # soot on the roof: darkest at the ridge where the vent smokes, running down the slopes in streaks,
    # and along the gable verges and the eaves
    z_top = z0 + hgt + pitch

    def roof_soot(co):
        streak = .7 + .3 * noise.noise(Vector((co.x * 4.5, v * 2.3, 0.0)))
        ridge = .95 * smooth(z_top - pitch * 1.25, z_top - pitch * .3, co.z) * streak
        verge = .55 * smooth(w / 2 + roh - .35, w / 2 + roh, abs(co.x - cx))
        eave = .45 * smooth(z0 + hgt + .05, z0 + hgt - .3, co.z)
        return max(ridge, verge, eave)
    fd.soot_paint(p, p.since(), roof_soot)
    # soot-black barge boards along both gable verges and a dark eave fascia: the roof edge reads smoky
    p.stage = 4.8
    oh_ = roh
    ang = math.atan2(pitch, d / 2)
    Lv = (d / 2 + oh_) / math.cos(ang)
    for sx in (-1, 1):
        for side in (-1, 1):
            yy = cy + side * (Lv / 2 * math.cos(ang))
            zz = z0 + hgt + pitch - Lv / 2 * math.sin(ang) + .2
            p.box((.07, Lv, .16), loc=(cx + sx * (w / 2 + oh_ + .02), yy, zz), rot=(-side * ang, 0, 0), colour=fd.SOOT, wobble=0)
    p.stage = 4.9  # the ridge vent: a raised mini roof on stubby posts, black gap below
    zr = z0 + hgt + pitch + .08
    a.socket("smoke_0", (cx, cy, zr + .5))
    vw = w * .7
    p.box((vw, .3, .2), loc=(cx, cy, zr + .02), colour=fd.SOOT, wobble=0)
    for sx in (-1, 0, 1):
        p.box((.06, .06, .28), loc=(cx + sx * (vw / 2 - .03), cy, zr + .1), colour=C["beam"], wobble=0)
    p.mark()
    st.lean_roof(p, vw + .1, .55, .18, zr + .22, oh=.1, kind="tile" if roof == "tile" else "thatch", cx=cx, cy=cy)
    fd.soot_paint(p, p.since(), lambda co: .7)      # the vent's little roof is smoked black

    p.stage = 5   # front pent eave with the hanging rail
    ez = z0 + hgt * .78
    ed = .6
    p.box((w + .3, ed + .1, .05), loc=(cx, cy - d / 2 - ed / 2, ez + .12), rot=(-.32, 0, 0), colour=C["plank_dark"], bevel=.01)
    for sx in (-1, 1):
        p.limb((cx + sx * (w / 2 + .05), cy - d / 2 - .02, ez - .25), (cx + sx * (w / 2 + .05), cy - d / 2 - ed + .05, ez - .02),
               .03, .03, seg=5, colour=C["beam"])
    rail_y = cy - d / 2 - ed + .12
    p.cyl(.025, .025, w + .2, loc=(cx, rail_y, ez - .05), rot=(0, math.pi / 2, 0), seg=5, colour=C["beam"])
    n = 5
    for i in range(n):
        x = cx - w / 2 + .05 + (w - .1) * (i + .5) / n
        kind = hang if hang != "mix" else ("fish" if i % 2 == 0 else "ham")
        if kind == "fish":
            fd.hanging_fish(p, x, rail_y, ez - .07)
        else:
            fd.hanging_ham(p, x, rail_y, ez - .07)

    # open log store on the left side (fuel), sockets
    lx = cx - w / 2 - .55
    for sy in (-1, 1):
        p.box((.07, .07, 1.05), loc=(lx - .3, cy + sy * .5, .52), colour=C["beam"], wobble=0)
    p.box((.85, 1.25, .05), loc=(lx, cy, 1.08), rot=(0, -.3, 0), colour=C["plank_dark"], bevel=.01)
    p.box((.7, 1.1, .05), loc=(lx, cy, .03), colour=C["plank_dark"], bevel=.01)
    a.socket("in_1", (lx, cy, .06), yaw=math.pi / 2)                       # salt / firewood under the log store
    a.socket("in_0", (cx + w / 2 + .55, cy - .1, 0), yaw=math.pi / 2)     # meat / fish on the right
    a.socket("out_0", (cx + .5, cy - d / 2 - 1.0, 0), yaw=0)              # preserved food in front
    Y.ridge_pennant(p, cx + w / 2 - .02, cy, z0 + hgt + pitch - .08, C["p_blue"], h=.6)   # batch 6: colour from every side
    kit.banner(p, cx + w / 2 + .15, cy + d / 2, 0, C["p_blue"], h=r.uniform(1.3, 1.5))
    if r.random() < .6:
        kit.stump(p, cx - w / 2 - .35, cy - d / 2 - .55, s=.8)
    if r.random() < .5:
        st.barrel(p, cx + w / 2 + .3, cy + d / 2 + .3)

    a.socket("door", (cx - .2, cy - d / 2 - .3, 0))
    a.socket("entry", (cx - .2, cy - d / 2 - 1.2, 0))
    pr.construction_site_at(p, cx, w, d, z0, hgt, cy=cy)


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
