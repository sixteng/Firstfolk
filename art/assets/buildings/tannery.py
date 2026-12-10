"""Tannery: hides in, leather out.

Silhouette: a low, long workshop with a vented ridge louvre (tanneries need air), set to the back.
Job props, in the open yard in front: a cluster of round tanning vats with dark liquor on the left,
and on the right a hide stretched and laced in a leaning pole frame. A drying rail with hides hanging
over it stands along the right side. Brown hides and dark tubs: nothing teal (weaver) or pink (butcher).
Front = -y.
"""
import math
import kit
from kit import C, mix, mul
from parts import settlement as st, farmyard as fy
from parts import backs as B

META = {
    "id": "tannery",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Tannery",
    # life effects (ASSET_SPEC): thin hearth smoke from the ridge louvre, a wisp of steam off the
    # stirred vat (no visible fire)
    "effects": {"smoke_0": {"kind": "hearth", "rate": .6}, "smoke_1": {"kind": "steam", "rate": .5}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    walls = ("plank", "stone", "timber", "plank", "stone", "timber")[v % 6]
    roof = ("thatch", "tile", "thatch", "tile", "thatch", "thatch")[v % 6]
    n_vats = (3, 4, 3, 4, 3, 3)[v % 6]
    a.mirror = v % 2 == 1

    cx, cy = .3, .75
    w, d = r.uniform(2.2, 2.4), r.uniform(1.4, 1.55)
    hgt, pitch = r.uniform(1.0, 1.1), r.uniform(.7, .8)
    door_x = cx - r.uniform(.4, .6)

    # the yard: trodden, stained earth
    p.stage = 1
    fy.patch(p, -.3, -.95, 1.9, 1.05, C["dirt_dark"], C["dirt"], seed=v * 3 + 1, f=2.5)
    z0 = fy.cottage(a, cx, cy, w, d, hgt, pitch, walls, roof, door_x, z0=.26,
                    windows=[("front", .55), ("right", 0)])
    # ridge louvre: a little raised roof over a slatted vent along the ridge
    p.stage = 4.9
    zr = z0 + hgt + pitch
    lw = r.uniform(.7, .9)
    for sx in (-1, 1):
        p.box((.06, .06, .3), loc=(cx + sx * lw / 2, cy, zr + .12), colour=C["beam"], wobble=0)
    for i in range(3):
        p.box((lw, .32, .03), loc=(cx, cy, zr + .06 + i * .08), rot=(.4, 0, 0), colour=C["plank_dark"], wobble=0)
    p.box((lw + .2, .6, .05), loc=(cx, cy - .14, zr + .32), rot=(.45, 0, 0), colour=C["plank_dark"], bevel=.01)
    p.box((lw + .2, .6, .05), loc=(cx, cy + .14, zr + .32), rot=(-.45, 0, 0), colour=C["plank_dark"], bevel=.01)
    a.socket("smoke_0", (cx, cy, zr + .5))

    # finishing: vats, hide frame, drying rail
    p.stage = 5
    spots = [(-1.15, -.55, .4), (-.45, -1.35, .36), (-1.45, -1.4, .34), (-1.85, -.45, .3)]
    for i in range(n_vats):
        x, y, rr = spots[i]
        x, y = x + r.uniform(-.06, .06), y + r.uniform(-.06, .06)
        if i == 0:   # the vat being stirred steams a little
            a.socket("smoke_1", (x + .1, y + .05, .55 + .08))
        fy.vat(p, x, y, r=rr * r.uniform(.95, 1.05),
               h=.55 if i != 2 else .4,
               liquid=mix(C["mud"], C["coal"], .45) if i % 2 == 0 else mix(C["hide"], C["mud"], .55))
    p.limb((-1.0, -.5, .55), (-.75, -.85, 1.05), .02, .02, seg=4, colour=C["plank_dark"])   # stirring pole
    a.socket("work_0", (-.85, -.95, 0), yaw=math.pi * .75)

    fx, fyy = 1.25 + r.uniform(-.05, .05), -1.3
    fy.hide_frame(p, fx, fyy, yaw=r.uniform(-.2, .1), w=1.0, h=1.15, tilt=.25, seed=v)
    hides = [(-.38, .36, .7, C["hide"]), (.05, .34, .6, mul(C["hide"], .85)), (.45, .3, .66, C["hide"])]
    fy.drying_rail(p, cx - w / 2 - .85, cy + .35, yaw=0, L=1.3, h=1.25,
                   cloths=hides[:2 + v % 2], seed=v)

    # stock: hides in by the left gable, leather out right of the door
    a.socket("in_0", (cx + w / 2 + .55, cy + .75, 0), yaw=math.pi / 2)
    a.socket("out_0", (cx + .55, -.55, 0), yaw=0)

    kit.banner(p, cx + w / 2 + .2, cy - d / 2 - .15, 0, C["p_blue"], h=r.uniform(1.35, 1.6))
    extras = ["barrel", "bucket", "scraper"]
    r.shuffle(extras)
    for e in extras[:r.randint(1, 3)]:
        if e == "barrel":
            st.barrel(p, cx + w / 2 + .3, cy + .2)
        elif e == "bucket":
            fy.bucket(p, -.2, -.75)
        elif e == "scraper":  # fleshing beam: a sloping log on two legs
            p.limb((2.1, -.95, .15), (2.0, -.2, .7), .09, .08, seg=6, colour=C["bark"])
            p.limb((2.0, -.35, 0), (2.0, -.32, .62), .03, .03, seg=4, colour=C["beam"])

    # batch 6, the back: hides laced in stretching frames leaning on the back wall, a back window, and a
    # ridge pennant beside the louvre
    p.stage = 3
    B.back_window(a, cx + .55, cy + d / 2, z0 + hgt * .62, shutter=False)
    p.stage = 5
    for k, (hx, hw) in enumerate(((cx - .55, .85), (cx + .45, .75))[:1 + v % 2 + (v % 3 == 0)]):
        fy.hide_frame(p, hx, cy + d / 2 + .55, yaw=math.pi + .08 * (k - .5), w=hw, h=1.0, tilt=.22, seed=v + 5 * k)
    B.ridge_pennant(p, cx - w / 2 + .2, cy, z0 + hgt + pitch + .08)

    a.socket("door", (door_x, cy - d / 2 - .3, 0))
    a.socket("entry", (door_x, cy - d / 2 - 1.25, 0))
    st.site(p, w, d, z0, hgt + pitch, cx=cx, cy=cy, planks_at=(cx - w / 2 - .65, cy - d / 2 - .2),
            stones_at=(cx + .3, cy - d / 2 - .8))


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
