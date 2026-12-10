"""Weaver: wool in, cloth out.

Silhouette: a small cottage with a wide open lean-to on its right side, high at the front so the
camera looks in. Job props: a big floor loom under the lean-to with teal cloth on its front roll,
and a drying rail in the front yard with long lengths of teal cloth hanging over it. Teal is the cloth
good's hue: nothing else in the village uses it. Front = -y.
"""
import math
import kit
from kit import C, mix
from parts import settlement as st, farmyard as fy
from parts import backs as B

META = {
    "id": "weaver",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Weaver",
    # life effects: the loom's beater swings while the weaver works
    "effects": {"hub_0": {"motion": "pump", "speed": 0.8, "amount": 0.07}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    walls = ("timber", "plank", "timber", "stone", "plank", "timber")[v % 6]
    roof = ("thatch", "tile", "thatch", "thatch", "tile", "thatch")[v % 6]
    shed_roof = ("plank", "thatch", "thatch", "plank", "thatch", "tile")[v % 6]
    a.mirror = v % 2 == 1

    cx, cy = -.78, .45
    w, d = r.uniform(2.0, 2.15), r.uniform(1.6, 1.7)
    hgt, pitch = r.uniform(1.1, 1.2), r.uniform(.85, .95)
    door_x = cx + r.uniform(.3, .45)
    lw, ld = r.uniform(1.4, 1.5), d + .1
    lx = cx + w / 2 + lw / 2 + .05

    p.stage = 1
    p.box((lw, ld, .08), loc=(lx, cy, .04), colour=C["plank_dark"], bevel=.015, wobble=.01)   # boarded floor
    z0 = fy.cottage(a, cx, cy, w, d, hgt, pitch, walls, roof, door_x, z0=.26,
                    windows=[("front", -.45), ("left", .1)],
                    chimney=(cx - .5, cy + .4) if v % 2 == 0 else None)

    p.stage = 2   # the lean-to: posts and a mono roof, high at the front
    fy.shelter(p, lx, cy, lw, ld, z0 + hgt + .1, z0 + hgt - .3, kind=shed_roof)
    p.stage = 3
    for i in range(3):   # boarded back wall, half height
        p.box((lw - .1, .05, .2), loc=(lx, cy + ld / 2 - .05, .2 + i * .21), rot=(.05, 0, 0),
              colour=mix(C["plank_dark"], C["plank"], .3 + .2 * (i % 2)), wobble=.005)   # no bevel: tri budget (batch 6)

    p.stage = 5
    a.socket("hub_0", fy.loom(p, lx, cy + .1, yaw=0, w=lw - .35, move=1), yaw=0.0)   # swings along kit y
    a.socket("work_0", (lx, cy - .6, .08), yaw=math.pi)

    # drying rail in the front yard, left of the path
    cl = [(-.5, .36, 1.0, C["cloth"]), (-.05, .34, .8, C["cloth_dark"]), (.42, .38, .95, C["cloth"])]
    n = 2 + v % 2
    fy.drying_rail(p, cx - .55, -1.45, yaw=r.uniform(-.08, .08), L=1.45, h=1.35, cloths=cl[:n], seed=v)

    a.socket("in_0", (cx - w / 2 - .5, cy + .2, 0), yaw=math.pi / 2)
    a.socket("out_0", (lx + .1, -.9, 0), yaw=0)

    kit.banner(p, lx + lw / 2 + .12, cy - ld / 2 - .1, 0, C["p_blue"], h=r.uniform(1.3, 1.55))
    extras = ["barrel", "bench", "basket"]
    r.shuffle(extras)
    for e in extras[:1 + (v % 3 == 0)]:
        if e == "barrel":
            st.barrel(p, lx + lw / 2 + .2, cy + .45)
        elif e == "bench":
            st.bench(p, cx - .55, cy - d / 2 - .38, L=.6)
        elif e == "basket":   # a spinning wheel's worth of yarn: a low basket of wool skeins
            p.cyl(.2, .16, .18, loc=(lx - .45, cy - .55, .17), seg=10, colour=C["thatch_dark"])
            for k in range(3):
                p.sphere(.07, loc=(lx - .5 + k * .06, cy - .55 + (k % 2) * .05, .28), u=6, vv=4, colour=C["wool"])

    # batch 6, the back: dye vats and a line of freshly dyed skeins behind the cottage, a back window,
    # and a ridge pennant
    p.stage = 3
    B.back_window(a, cx - .3, cy + d / 2, z0 + hgt * .62, shutter=False, bar=False)
    p.stage = 5
    by = cy + d / 2 + .5
    B.dye_vat(p, cx - .55, by, r=.28, liquid=C["cloth"])
    B.dye_vat(p, cx + .1, by + .1, r=.25, liquid=C["au"])
    if v % 3 != 1:   # (the other variants are at the tri budget: vats only)
        B.washing_line(p, cx + .45, by - .15, cx + 1.45, by - .05, h=1.05,
                       items=[(.25, .16, .5, C["cloth"]), (.55, .16, .45, C["au_light"]), (.8, .16, .5, C["cloth_dark"])],
                       seed=v)

    B.ridge_pennant(p, cx - w / 2 + .2, cy, z0 + hgt + pitch + .08)

    a.socket("door", (door_x, cy - d / 2 - .3, 0))
    a.socket("entry", (door_x, cy - d / 2 - 1.25, 0))
    st.site(p, w + lw, d, z0, hgt + pitch, cx=cx + lw / 2, cy=cy, planks_at=(cx - w / 2 - .6, cy - d / 2 - .4),
            stones_at=(cx + .9, cy - d / 2 - .85), n_stones=6)


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
