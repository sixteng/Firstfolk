"""Coal mine: coal from a mountain seam.

Reads from the camera as "into the mountain": a grey rock mound at the back whose cut face shows
black coal bands, a dark-timbered adit with a lantern, rails running out of the mouth onto a black
spoil tip, and a tall headframe with a sheave wheel over a shaft beside it (the job prop, and the
silhouette the iron mine and the quarry don't have). Front = -y.
"""
import math
import random
import kit
from kit import C
from parts import mining as mn

META = {
    "id": "coal-mine",           # = building id in mods/base/production.json
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Coal mine",
    # life effects: the head sheave and the winding drum turn while working, the adit lantern flickers
    "effects": {"hub_0": {"motion": "spin", "speed": 0.3}, "hub_1": {"motion": "spin", "speed": 0.2},
                "glow_0": {"radius": 0.8}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    wood = ("dark", "bark", "dark", "bark", "dark", "bark")[v % 6]
    portal = ("timber", "timber", "stone", "timber", "stone", "timber")[v % 6]
    roof = ("plank", "thatch", "none", "tile", "plank", "none")[v % 6]
    a.mirror = v % 2 == 1

    ax, face = -.2, .35
    p.stage = 0      # the mountain is there before anyone digs
    mw, mh = r.uniform(3.2, 3.4), r.uniform(1.65, 1.85)
    mn.mountain(p, 0, 1.15, mw, 1.9, mh, seed=v * 13 + 1, seam="coal", face_y=face)

    # every side counts: the back of the mound is a second front (seam bands, a vent shaft with a
    # ladder up the slope to it); its own random stream so the front stays as it was
    rb = random.Random(v * 31 + 7)
    mn.back_seams(p, 0, 1.15, mw, 1.9, mh, "coal", seed=v * 5 + 2)
    vang = .6 + rb.uniform(-.15, .15)
    (vx, vy, vz), nrm = mn.vent(p, 0, 1.15, mw, 1.9, mh, vang, .7, wood, roof if roof != "none" else "plank")
    (fx, fy, _), _n = mn._on_mound(0, 1.15, mw, 1.9, mh, vang + .25, 1.08, sink=1.0)
    mn.back_ladder(p, (fx, fy, 0), (vx + nrm[0] * .3, vy + nrm[1] * .3, vz + .2), wood)

    p.stage = 2      # the coal seam lumps show once the face is dug (they floated on bare rock at 0-1)
    for k, zz in enumerate((r.uniform(.45, .55), r.uniform(.85, .95))):
        mn.seam(p, ax - 1.15 + .15 * k, ax - .58, zz, face, "coal", seed=v * 11 + k)
        mn.seam(p, ax + .58, ax + 1.05 - .15 * k, zz + .05, face, "coal", seed=v * 11 + k + 5)

    p.stage = 1      # spoil-trodden ground in front of the mouth, a log doorstep
    mn.ground_patch(p, ax + .3, -.6, 1.1, .85, lambda co, n: kit.mix(C["dirt_dark"], C["coal"], .3 + .2 * max(0, n.z)), seed=v)
    oh = r.uniform(.95, 1.05)
    top = mn.adit(a, ax, face, .72, oh, wood, portal)
    if roof != "none":
        mn.hood(p, ax, face - .05, 1.35, .75, top, roof)
    end = (ax + r.uniform(.85, 1.0), -1.4)
    mn.rails(p, (ax, face - .1), end)

    sx, sy = -1.2, -.75
    mn.shaft_collar(p, sx + .36, sy, .62, wood)
    hub = mn.headframe(p, sx, sy, r.uniform(2.0, 2.3), wood, seed=v, drum=(sx - .75, sy - .45), move=1)
    a.socket("hub_0", hub, yaw=0.0)                  # sheave faces the camera: axis = kit y

    p.stage = 5
    t = r.uniform(.35, .65)
    mn.mine_cart(p, ax + (end[0] - ax) * t, face - .1 + (end[1] - face + .1) * t,
                 math.atan2(end[1] - face, end[0] - ax), wood)
    mn.spoil_tip(p, end[0] + .55, end[1] + .1, r.uniform(.6, .72), r.uniform(.48, .58), r.uniform(.4, .5), "coal", seed=v * 7 + 3)
    dx, dy = sx - .75, sy - .45
    a.socket("hub_1", mn.winding_drum(p, dx, dy, 0, wood, move=2), yaw=math.pi / 2)   # axis = kit x
    a.socket("work_0", (dx - .1, dy - .55, 0), yaw=math.pi)
    if v % 3 != 2:
        mn.pick_and_shovel(p, ax + .75, face - .12)
    kit.banner(p, ax - .75, face - .15, 0, C["p_blue"], h=r.uniform(1.35, 1.55))

    a.socket("out_0", (ax + .15, -1.75, 0), yaw=0)   # coal stacks by the rail end, on the trodden ground
    a.socket("door", (ax, face - .35, 0))
    a.socket("entry", (ax, face - 1.35, 0))
    mn.site(p, ax, face - .4, 1.4, .8, seed=v)


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
