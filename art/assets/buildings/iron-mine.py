"""Iron mine: iron ore from a mountain seam.

Same family as the coal mine (rock mound, adit, rails, spoil) but told apart at a glance: the rock
face bleeds rust, the timber is pale planking, the spoil tip is rusty red-brown, and instead of a
tall headframe there is a low windlass over the shaft and a square ore stamp (three heavy stamps
over a stone mortar) as the job prop. Front = -y.
"""
import math
import random
import kit
from kit import C
from parts import mining as mn

META = {
    "id": "iron-mine",           # = building id in mods/base/production.json
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Iron mine",
    # life effects: windlass turns; the three stamps pound in turn, driven by the turning cam shaft;
    # the adit lantern flickers
    "effects": {"hub_0": {"motion": "spin", "speed": 0.25},
                "hub_1": {"motion": "pump", "axis": "up", "speed": 0.6, "amount": 0.3, "phase": 0.0},
                "hub_2": {"motion": "pump", "axis": "up", "speed": 0.6, "amount": 0.3, "phase": 0.33},
                "hub_3": {"motion": "pump", "axis": "up", "speed": 0.6, "amount": 0.3, "phase": 0.67},
                "hub_4": {"motion": "spin", "speed": 0.6},
                "glow_0": {"radius": 0.8}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    wood = ("plank", "plank", "bark", "plank", "bark", "plank")[v % 6]
    portal = ("timber", "stone", "timber", "timber", "stone", "timber")[v % 6]
    roof = ("tile", "none", "plank", "thatch", "plank", "tile")[v % 6]
    bench = v % 2 == 1
    a.mirror = v % 2 == 1

    ax, face = .3, .35
    p.stage = 0      # the mountain is there before anyone digs
    mw, mh = r.uniform(3.2, 3.4), r.uniform(1.6, 1.8)
    mn.mountain(p, 0, 1.15, mw, 1.9, mh, seed=v * 17 + 5, seam="iron", face_y=face)

    # every side counts: the back of the mound is a second front (rust streaks, a vent shaft with a
    # spoil chute down the slope to a little rusty heap); its own random stream so the front stays
    rb = random.Random(v * 37 + 11)
    mn.back_seams(p, 0, 1.15, mw, 1.9, mh, "iron", seed=v * 5 + 3)
    vang = -.65 + rb.uniform(-.15, .15)
    (vx, vy, vz), nrm = mn.vent(p, 0, 1.15, mw, 1.9, mh, vang, .7, wood, roof if roof != "none" else "plank")
    (fx, fy, _), _n = mn._on_mound(0, 1.15, mw, 1.9, mh, vang - .35, 1.1, sink=1.0)
    mn.spoil_chute(p, (vx + nrm[0] * .25, vy + nrm[1] * .25, vz + .25), (fx, fy, .25), wood)
    p.stage = 5
    mn.spoil_tip(p, fx + (fx - 0) * .08, fy + (fy - 1.15) * .12, .38, .32, .26, "iron", seed=v * 7 + 9)

    p.stage = 2      # the rust seam lumps show once the face is dug (they floated on bare rock at 0-1)
    for k, zz in enumerate((r.uniform(.45, .55), r.uniform(.85, .95))):
        mn.seam(p, ax - 1.15 + .15 * k, ax - .58, zz, face, "iron", seed=v * 11 + k)
        mn.seam(p, ax + .58, ax + 1.05 - .15 * k, zz + .05, face, "iron", seed=v * 11 + k + 5)

    p.stage = 1      # rust-stained trodden ground in front of the mouth
    mn.ground_patch(p, ax - .3, -.6, 1.2, .85,
                    lambda co, n: kit.mix(C["dirt_dark"], C["ore"], .3 + .2 * max(0, n.z)), seed=v + 20)
    oh = r.uniform(.95, 1.05)
    top = mn.adit(a, ax, face, .72, oh, wood, portal)
    if roof != "none":
        mn.hood(p, ax, face - .05, 1.35, .75, top, roof)
    end = (ax + r.uniform(.8, .95), -1.35)
    mn.rails(p, (ax, face - .1), end)

    wx, wy = 1.5, -.05
    mn.shaft_collar(p, wx, wy, .62, wood)
    a.socket("hub_0", mn.windlass(p, wx, wy, wood, move=1), yaw=math.pi / 2)    # axis = kit x
    stx, sty = -1.15, -1.1
    for k, h in enumerate(mn.ore_stamp(p, stx, sty, wood, move=2)):
        a.socket(f"hub_{k + 1}", h, yaw=math.pi / 2)    # stamps pump up (axis in META), cam shaft along x

    p.stage = 5
    t = r.uniform(.35, .65)
    mn.mine_cart(p, ax + (end[0] - ax) * t, face - .1 + (end[1] - face + .1) * t,
                 math.atan2(end[1] - face, end[0] - ax), wood)
    mn.spoil_tip(p, end[0] + .5, end[1] + .15, r.uniform(.55, .66), r.uniform(.45, .55), r.uniform(.38, .46), "iron", seed=v * 7 + 4)
    if bench:
        mn.sorting_bench(p, -.25, -1.65, r.uniform(-.2, .1), wood, seed=v)
    a.socket("work_0", (stx, sty - .6, 0), yaw=math.pi)
    if v % 3 != 1:
        mn.pick_and_shovel(p, ax + .65, face - .12)
    kit.banner(p, ax - .8, face - .15, 0, C["p_blue"], h=r.uniform(1.35, 1.55))

    a.socket("out_0", (ax - .1, -1.75, 0) if not bench else (ax + .1, -1.85, 0), yaw=0)   # ore stacks on the trodden ground
    a.socket("door", (ax, face - .35, 0))
    a.socket("entry", (ax, face - 1.35, 0))
    mn.site(p, ax, face - .4, 1.4, .8, seed=v + 50)


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
