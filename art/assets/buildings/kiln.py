"""Kiln: clay + fuel in, bricks out.

Silhouette: a squat brick bottle kiln, round and tapering to a sooty neck, held by iron hoops. Nothing
else in the village is a round brick bottle. Job prop: the glowing firebox mouth in a brick hood on
its front. Beside it a small moulding shed, a drying hack of pale green (unfired) bricks under a low
roof, and an open fuel store. Front = -y.
"""
import math
import kit
from kit import C, mix, smooth
from parts import earthfire as ef
from parts import settlement as st
from parts import producers as pr

META = {
    "id": "kiln",
    "kind": "building",
    "size": "medium",
    "variants": 6,
    "name": "Kiln",
    # life effects (ASSET_SPEC): thick soot from the bottle's neck, the firebox lights the yard in front
    "effects": {"smoke_0": {"kind": "soot", "rate": 1.0}, "glow_0": {"radius": 1.3}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    walls = ("timber", "plank", "brick", "timber", "plank", "brick")[v % 6]
    roof = ("tile", "thatch", "tile", "thatch", "tile", "thatch")[v % 6]
    a.mirror = v % 2 == 1

    # ---- the bottle kiln
    kx, ky = .55, .45
    kr = r.uniform(1.0, 1.1)
    kh = r.uniform(2.9, 3.2)
    fx, fy = ef.bottle_kiln(a, kx, ky, r=kr, h=kh, neck=r.uniform(.33, .4))
    a.socket("work_0", (fx + .65, fy - .35, 0), yaw=math.pi * 1.25)   # beside the firebox, not in front of the fire
    a.socket("glow_0", (fx, fy - .2, 0))
    a.socket("smoke_0", (kx, ky, kh + .2))

    # ---- the moulding shed on the left
    sx_, sy_ = -1.75, .55
    w, d = r.uniform(1.3, 1.45), r.uniform(1.15, 1.3)
    hgt, pitch = r.uniform(1.0, 1.1), r.uniform(.7, .85)
    z0 = .22
    p.stage = 1
    st.plinth(p, w + .25, d + .25, z0, cx=sx_, cy=sy_)
    p.stage = 2
    if walls == "plank":
        kit.plank_walls(p, w, d, hgt, z0, cx=sx_, cy=sy_, boards=4)
    elif walls == "timber":
        kit.timber_walls(p, w, d, hgt, z0, cx=sx_, cy=sy_, braces=r.random() < .6)
    p.stage = 3
    if walls == "brick":
        st.brick_wall(p, w, d, hgt, z0, cx=sx_, cy=sy_)
    kit.gable_end(p, w, d, pitch, z0 + hgt, C["plaster"] if walls == "timber" else C["plank"], cx=sx_, cy=sy_)
    door_x = sx_ + r.uniform(-.25, -.1)
    st.door(a, door_x, sy_ - d / 2, z0, w=.46, h=.8)
    st.window(a, door_x + .52, sy_ - d / 2, z0 + .62, "front", w=.22, h=.22)
    st.window(a, sx_ - w / 2, sy_ + r.uniform(-.15, .15), z0 + .62, "left", w=.22, h=.22)
    p.stage = 4
    kit.gable_roof(p, w, d, pitch, z0 + hgt, cx=sx_, cy=sy_, oh=r.uniform(.22, .28), kind=roof)

    p.stage = 5
    # drying hack of green bricks, front left
    ef.green_brick_hack(p, -1.55, -1.2, L=r.uniform(1.15, 1.35), rows=3, seed=v)
    # fuel store on the right
    ef.fuel_rack(a, "in_1", 2.1, .55, w=.8, d=.85, yaw_sock=math.pi / 2)
    # clay comes in by the shed, bricks go out on a pallet by the kiln
    a.socket("in_0", (-.45, -.75, 0), yaw=0)
    st.pallet(a, "out_0", 1.75, -1.15, yaw=r.uniform(-.15, .15))
    # an iron poker and a fire rake leaning at the hood, a water barrel, sign
    ef.rake(p, fx + .62, fy + .2, lean=(.02, .25), yaw=0)
    if r.random() < .7:
        st.barrel(p, kx - kr - .1, ky + .55)
    kit.banner(p, sx_ + w / 2 + .1, sy_ + d / 2 + .05, 0, C["p_blue"], h=r.uniform(1.35, 1.55))
    if v % 3 == 1:
        ef.wheelbarrow(p, .95, -1.85, yaw=r.uniform(.2, .5))

    a.socket("door", (door_x, sy_ - d / 2 - .3, 0))
    a.socket("entry", (door_x, sy_ - d / 2 - 1.25, 0))
    st.site(p, 2 * kr, 2 * kr, .2, kh - .4, cx=kx, cy=ky, planks_at=(-1.6, -1.05), stones_at=(1.3, -1.5), n_planks=8,
            n_stones=8)


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
