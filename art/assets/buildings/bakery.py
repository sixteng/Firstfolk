"""Bakery: flour + water + fuel in, bread out.

Silhouette: a low cottage with a big domed clay bread oven built onto its right side, the oven
mouth facing the camera and glowing (_EMIT), a sooty flue on the dome and a chimney on the cottage.
The dome is the job prop: no other building has one (the kiln, later, should be a taller
brick bottle shape). A baker's peel leans by the oven. Front = -y.
"""
import math
import kit
from kit import C, mix, smooth
from parts import food as fd
from parts import settlement as st
from parts import producers as pr
from parts import backs as B

META = {
    "id": "bakery",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Bakery",
    # life effects (ASSET_SPEC): hearth smoke from the cottage chimney, light from the oven mouth
    "effects": {"smoke_0": {"kind": "hearth", "rate": 1.0}, "glow_0": {"radius": 1.0}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    walls = ("timber", "stone", "plank", "timber", "timber", "stone")[v % 6]
    roof = ("thatch", "tile", "thatch", "tile", "thatch", "thatch")[v % 6]
    canopy = v % 3 == 1          # a plank lean-to for fuel behind the oven
    a.mirror = v % 2 == 1
    w, d = r.uniform(2.05, 2.25), r.uniform(1.7, 1.85)
    hgt, pitch = r.uniform(1.1, 1.25), r.uniform(.8, .95)
    cx = -.62
    orad = r.uniform(.76, .82)
    ox, oy = cx + w / 2 + orad + .12, r.uniform(.0, .15)

    p.stage = 1
    st.plinth(p, w + .3, d + .3, .3, cx=cx)
    z0 = .3
    door_x = cx + r.uniform(-.45, -.25)
    p.box((.66, .3, .12), loc=(door_x, -d / 2 - .25, .06), colour=C["stone"], bevel=.03)

    p.stage = 2
    if walls == "plank":
        kit.plank_walls(p, w, d, hgt, z0, cx=cx)
    else:
        kit.timber_walls(p, w, d, hgt, z0, cx=cx, braces=r.random() < .6)
    p.stage = 3
    if walls == "stone":
        kit.stone_socle(p, w, d, .55, z0, cx=cx)
    kit.gable_end(p, w, d, pitch, z0 + hgt, C["plaster"] if walls != "plank" else C["plank"], cx=cx)
    st.door(a, door_x, -d / 2, z0, w=.48, h=.8)
    st.window(a, door_x + .85, -d / 2, z0 + .68, "front", box=v % 2 == 0)
    st.window(a, cx - w / 2, r.uniform(-.3, .3), z0 + .68, "left")

    # the oven: base at 1, dome at 3, flue at 4.5 (inside the helper)
    my = fd.bread_oven(a, ox, oy, r=orad)

    p.stage = 4
    kit.gable_roof(p, w, d, pitch, z0 + hgt, oh=r.uniform(.26, .32), kind=roof, cx=cx)
    p.stage = 4.5
    st.chimney(p, cx + w / 2 - .35, .3, z0 + hgt + .25, 1.05)
    a.socket("smoke_0", (cx + w / 2 - .35, .3, z0 + hgt + .25 + 1.05 - .25 + .07))
    a.socket("glow_0", (ox, my - .45, 0))

    p.stage = 5
    if canopy:   # a low plank lean-to behind the oven, over the fuel pile
        fy = oy + orad + .55
        for sx in (-1, 1):
            p.box((.07, .07, .9), loc=(ox + sx * .45, fy + .35, .45), colour=C["beam"], wobble=0)
        p.box((1.1, .8, .05), loc=(ox, fy, .95), rot=(.3, 0, 0), colour=C["plank_dark"], bevel=.01)
    fd.peel(p, ox + orad + .15, oy - .25, lean=.22, yaw=.3)
    kit.banner(p, cx - w / 2 - .15, -d / 2 - .25, 0, C["p_blue"], h=r.uniform(1.25, 1.5))
    # a bench in front: bread cools here (socket), plus small clutter
    a.socket("out_0", (door_x + .95, -d / 2 - .6, 0), yaw=0)
    a.socket("in_0", (cx - w / 2 - .5, .45, 0), yaw=math.pi / 2)       # flour sacks on the left side
    a.socket("in_1", (cx - w / 2 - .45, -d / 2 - .55, 0), yaw=0)       # water
    a.socket("in_2", (ox, oy + orad + .55, 0), yaw=0)             # fuel behind the oven
    a.socket("work_0", (ox + orad * .9, my - .45, 0), yaw=math.pi * 1.25)   # beside the oven mouth, not in front of the fire
    extras = ["barrel", "trough", "stump"]
    r.shuffle(extras)
    for e in extras[:r.randint(1, 2)]:
        if e == "barrel":
            st.barrel(p, cx + .55, d / 2 + .75)
        elif e == "trough":   # kneading trough on trestles by the back wall
            p.box((.8, .35, .2), loc=(cx - .45, d / 2 + .85, .45), colour=C["plank"], bevel=.015)
            for k in (-1, 1):
                p.box((.06, .3, .36), loc=(cx - .45 + k * .3, d / 2 + .85, .18), colour=C["plank_dark"], wobble=0)
        else:
            kit.stump(p, ox + .75, my - .3, s=.8)

    # batch 6, the back: the baker's firewood stacked against the back wall under a little roof, a back
    # window and a ridge pennant (the oven flue already shows over the roof)
    p.stage = 3
    B.back_window(a, cx + .45, d / 2, z0 + .68, shutter=False)
    p.stage = 5
    B.firewood_stack(p, cx - .35, d / 2 + .3, L=1.1, h=.6, dep=.34)
    B.ridge_pennant(p, cx - w / 2 + .2, 0, z0 + hgt + pitch + .08)

    a.socket("door", (door_x, -d / 2 - .3, 0))
    a.socket("entry", (door_x, -d / 2 - 1.2, 0))
    pr.construction_site_at(p, cx, w, d, z0, hgt)


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
