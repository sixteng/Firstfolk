"""Butcher: pigs in, meat out, hides as a byproduct.

Silhouette: a cottage with a wide shop opening in the front wall whose shutter is propped out as an
awning over a counter. Job props: a gallows hook rack beside the shop with a ham and a string of
sausages, a fat chopping block with a cleaver, and a hanging shop sign in the player colour. A small
holding pen for the incoming pigs on the left. Cosy, no gore. Front = -y.
"""
import math
import kit
from kit import C, mix
from parts import settlement as st, farmyard as fy
from parts import backs as B

META = {
    "id": "butcher",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Butcher",
    # life effects (ASSET_SPEC): hearth smoke from the cottage chimney while working (no visible fire)
    "effects": {"smoke_0": {"kind": "hearth", "rate": .9}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    walls = ("timber", "plank", "stone", "timber", "plank", "timber")[v % 6]
    roof = ("tile", "thatch", "tile", "thatch", "tile", "thatch")[v % 6]
    flap = (C["plank_dark"], C["plank"], C["plank_dark"], C["plaster_shade"], C["plank"], C["plank_dark"])[v % 6]
    a.mirror = v % 2 == 1

    cx, cy = .05, .75
    w, d = r.uniform(2.35, 2.55), r.uniform(1.6, 1.75)
    hgt, pitch = r.uniform(1.15, 1.25), r.uniform(.85, .95)
    door_x = cx - w / 2 + .45
    shop_x = cx + r.uniform(.3, .4)

    p.stage = 1
    chim = (cx - .55, cy + .35) if v % 3 != 2 else (cx + .7, cy + .3)
    z0 = fy.cottage(a, cx, cy, w, d, hgt, pitch, walls, roof, door_x, z0=.26, windows=[("right", .2)], chimney=chim)
    a.socket("smoke_0", (chim[0], chim[1], z0 + hgt + pitch * .5 + 1.0 - .18))   # top of st.chimney
    fy.counter_shutter(a, shop_x, cy - d / 2, z0, w=r.uniform(1.0, 1.15), flap_col=flap)

    p.stage = 5
    fy.hanging_sign(p, cx - w / 2 - .02, cy - d / 2 + .05, z0 + hgt + .05, C["p_blue"], out=(-1, 0))
    fy.hook_rack(p, cx + w / 2 - .1, -.95, yaw=-.12, L=1.05, h=1.55, hams=1 + v % 2, seed=v)
    bx, by = cx - .35 + r.uniform(-.1, .1), -1.0
    fy.chopping_block(p, bx, by)
    a.socket("work_0", (bx + .1, by - .5, 0), yaw=0)

    # a little wattle holding pen for the pigs, against the left gable
    px0, px1 = cx - w / 2 - 1.05, cx - w / 2 - .12
    py0, py1 = cy - .55, cy + d / 2 + .05
    fy.mud(p, (px0 + px1) / 2, (py0 + py1) / 2, .42, .55, seed=v + 2, puddles=1)
    fy.wattle_fence(p, [(px1, py0), (px0, py0), (px0, py1), (px1, py1)], h=.45, bevel=0)   # batch 6: tri budget
    a.socket("in_0", ((px0 + px1) / 2, (py0 + py1) / 2, 0), yaw=0)
    # meat out on the counter side, hides out behind the right gable
    a.socket("out_0", (shop_x + .05, -1.55, 0), yaw=0)
    a.socket("out_1", (cx + w / 2 + .45, cy + .75, 0), yaw=math.pi / 2)

    kit.banner(p, cx + w / 2 + .15, cy + d / 2 + .1, 0, C["p_blue"], h=r.uniform(1.3, 1.5))
    extras = ["barrel", "bucket", "stump"]
    r.shuffle(extras)
    for e in extras[:1 + (v % 3 == 0)]:
        if e == "barrel":
            st.barrel(p, cx + w / 2 + .35, cy - .05)
        elif e == "bucket":
            fy.bucket(p, bx - .45, by + .15)
        elif e == "stump":
            kit.stump(p, cx - w / 2 - .55, -.75, s=.85)

    # batch 6, the back: a back door to the yard, a roofed rack of hams and sausages curing in the air,
    # and a ridge pennant
    p.stage = 3
    B.back_door(a, cx + .35, cy + d / 2, z0)
    p.stage = 5
    B.smoke_rack(p, cx - .55, cy + d / 2 + .5, L=1.1, h=1.3, hams=2 + v % 2)
    B.ridge_pennant(p, cx + w / 2 - .2, cy, z0 + hgt + pitch + .08)

    a.socket("door", (door_x, cy - d / 2 - .3, 0))
    a.socket("entry", (door_x, cy - d / 2 - 1.25, 0))
    st.site(p, w, d, z0, hgt + pitch, cx=cx, cy=cy, planks_at=(cx - w / 2 - .7, cy - d / 2 - .4),
            stones_at=(cx + .2, cy - d / 2 - .85))


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
