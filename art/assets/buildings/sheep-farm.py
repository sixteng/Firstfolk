"""Sheep farm: wool from pasture.

Silhouette: a long, low sheepfold (stone walls almost to the eaves, a big low roof) across the back,
and in front of it a pen of grey dry-stone walls with green grass inside. Job props: a hay rack in
the pen, and a shearing bench beside the pen with a fresh fleece, shears and a tied woolpack.
Grey stone and green grass tell it apart from the pig farm's wooden fence and brown mud.
The pen is left empty: sheep come later as animals. Front = -y.
"""
import math
import kit
from kit import C, mix
from parts import settlement as st, farmyard as fy

META = {
    "id": "sheep-farm",
    "kind": "building",
    "size": "medium",
    "variants": 6,
    "name": "Sheep farm",
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    walls = ("stone", "stone", "plank", "stone", "timber", "stone")[v % 6]
    roof = ("thatch", "thatch", "thatch", "tile", "thatch", "tile")[v % 6]
    gate = v % 3          # 0: wooden hurdle gate, 1: open gap with a crook, 2: rails
    a.mirror = v % 2 == 1

    cx, cy = r.uniform(-.15, .05), 1.4
    w, d = r.uniform(3.6, 3.9), r.uniform(1.5, 1.6)
    hgt, pitch = r.uniform(.85, .92), r.uniform(.8, .9)
    door_x = cx + w / 2 - r.uniform(.4, .5)

    x0, x1 = -2.6, r.uniform(.8, .9)
    y0, y1 = r.uniform(-2.3, -2.15), cy - d / 2 - .25

    p.stage = 1
    fy.patch(p, (x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2 + .05, C["grass_light"], C["meadow_yellow"],
             seed=v + 5, f=2.0, h=.06)
    z0 = fy.cottage(a, cx, cy, w, d, hgt, pitch, walls, roof, door_x, z0=.2, oh=.32,
                    windows=[("right", 0)], socle_h=hgt - .1, gable_col=C["plank"])
    # a second, wide fold door opening into the pen
    p.stage = 3
    fx = cx - w * .25
    p.box((.85, .08, .72), loc=(fx, cy - d / 2 - .03, z0 + .36), colour=mix(C["beam"], C["window"], .5))
    for sx in (-1, 1):
        p.box((.1, .1, .8), loc=(fx + sx * .47, cy - d / 2 - .04, z0 + .4), colour=C["beam"], bevel=.01)
    p.box((1.05, .1, .1), loc=(fx, cy - d / 2 - .04, z0 + .8), colour=C["beam"], bevel=.01)

    p.stage = 2   # the pen's dry-stone walls are laid with the frame
    gx0, gx1 = x1 - 1.05, x1 - .45
    fy.stone_wall(p, [(x0, y1), (x0, y0), (gx0, y0)], h=r.uniform(.45, .52), seed=v)
    fy.stone_wall(p, [(gx1, y0), (x1, y0), (x1, y1)], h=r.uniform(.45, .52), seed=v + 3)

    p.stage = 5
    if gate == 0:
        for z in (.18, .38):
            p.box((.62, .05, .06), loc=((gx0 + gx1) / 2, y0, z), colour=C["plank"], wobble=0)
        for k in range(4):
            p.box((.05, .05, .48), loc=(gx0 + .06 + k * .16, y0, .24), colour=C["plank_dark"], wobble=0)
    elif gate == 1:
        fy.crook(p, gx1 + .1, y0 - .3, lean=.18)
    else:
        for z in (.2, .4):
            p.box((.66, .05, .06), loc=(gx0 - .2, y0 - .25, z), rot=(0, 0, .7), colour=C["plank"], wobble=0)
    hr = r.uniform(-.2, .2)
    fy.hay_rack(p, x0 + 1.25, (y0 + y1) / 2 + .15, yaw=hr, L=1.0)
    fy.trough(p, x0 + .5, y0 + .55, yaw=math.pi / 2, L=.9, fill=mix(C["water"], C["water_deep"], .4))
    a.socket("pen", ((x0 + x1) / 2 + .2, (y0 + y1) / 2 - .2, 0), yaw=0)

    # shearing corner, right of the pen
    bx, by = x1 + 1.45, -1.05
    fy.shearing_bench(p, bx, by, yaw=math.pi / 2 + r.uniform(-.15, .15), seed=v)
    fy.wool_bale(p, bx + .65, by - .55, yaw=.4)
    a.socket("work_0", (bx - .5, by + .1, 0), yaw=math.pi / 2)
    a.socket("out_0", (bx + .2, by - 1.1, 0), yaw=0)

    kit.banner(p, x0 - .1, y1 + .1, 0, C["p_blue"], h=r.uniform(1.3, 1.5))
    extras = ["barrel", "stump", "hay"]
    r.shuffle(extras)
    for e in extras[:1 + v % 2]:
        if e == "barrel":
            st.barrel(p, cx + w / 2 + .3, cy + .2)
        elif e == "stump":
            kit.stump(p, bx + .8, by + .7, s=.85)
        elif e == "hay":
            fy.straw(p, cx + w / 2 + .45, cy + .45, .35, .3, seed=v)

    a.socket("door", (door_x, cy - d / 2 - .3, 0))
    a.socket("entry", (door_x, cy - d / 2 - 1.25, 0))
    st.site(p, w, d, z0, hgt + pitch, cx=cx, cy=cy, planks_at=(x1 + .6, -1.0), stones_at=(x0 + .6, y0 + 1.0))


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
