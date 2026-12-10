"""Pig farm: wheat + water in, pigs out.

Silhouette: a low sty barn on the left and a big fenced pen on the right that takes half the plot.
Job prop: the pen itself, a dark wet mud wallow with a feeding trough along the fence and a low
open pig hut in the back corner. The pen is left empty: pigs come from the pigs good (socket out_0,
on the mud). Brown mud and a wooden fence tell it apart from the sheep farm's green pasture behind
dry-stone walls. Front = -y.
"""
import math
import kit
from kit import C, mix
from parts import settlement as st, farmyard as fy
from parts import yards as Y

META = {
    "id": "pig-farm",
    "kind": "building",
    "size": "medium",
    "variants": 6,
    "name": "Pig farm",
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    walls = ("plank", "timber", "stone", "plank", "timber", "plank")[v % 6]
    roof = ("thatch", "thatch", "tile", "tile", "thatch", "thatch")[v % 6]
    fence = ("rail", "wattle", "rail", "wattle", "rail", "rail")[v % 6]
    hut_roof = ("plank", "thatch", "plank", "plank", "thatch", "tile")[v % 6]
    a.mirror = v % 2 == 1

    # sty barn, back left
    cx, cy = -1.45, 1.05
    w, d = r.uniform(2.1, 2.3), r.uniform(1.75, 1.9)
    hgt, pitch = r.uniform(.88, .94), r.uniform(.95, 1.05)
    door_x = cx + r.uniform(.45, .6)

    # pen, front right
    x0, x1 = -.3, r.uniform(2.7, 2.8)
    y0, y1 = r.uniform(-2.4, -2.25), .75

    p.stage = 1
    fy.patch(p, (x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2 + .1, (y1 - y0) / 2 + .1, C["trodden"], C["dirt"],
             seed=v + 4, f=2.0)
    fy.mud(p, (x0 + x1) / 2 - .1 + r.uniform(-.15, .15), y0 + 1.15, r.uniform(1.0, 1.15), r.uniform(.7, .85), seed=v)
    z0 = fy.cottage(a, cx, cy, w, d, hgt, pitch, walls, roof, door_x, z0=.24, windows=[("left", 0)],
                    gable_col=C["plank"] if walls != "timber" else None)
    # a low half door into the sty on the pen side (+x gable)
    p.stage = 3
    p.box((.08, .55, .5), loc=(cx + w / 2 + .03, cy - .1, z0 + .25), colour=C["door"], bevel=.015)

    p.stage = 2  # pen fence posts go up with the frame
    pts = [(x0, y1), (x0, y0), (x1, y0), (x1, y1), (cx + w / 2 + .1, y1)]
    if fence == "rail":
        fy.rail_fence(p, pts, gate_gap=(1, .32, .52))
    else:
        fy.wattle_fence(p, pts[:2])
        fy.wattle_fence(p, [pts[1], (x0 + (x1 - x0) * .32, y0)])
        fy.wattle_fence(p, [(x0 + (x1 - x0) * .52, y0), pts[2], pts[3], pts[4]])

    p.stage = 5
    # the gate, swung open
    gx = x0 + (x1 - x0) * .32
    gl = (x1 - x0) * .2
    for z in (.22, .48):
        p.box((gl, .05, .07), loc=(gx + .05, y0 - gl / 2, z), rot=(0, 0, math.pi / 2 + .25), colour=C["plank"], wobble=0)
    p.box((.05, .05, .55), loc=(gx + .05 - .1, y0 - gl + .05, .3), colour=C["plank_dark"], wobble=0)
    # pig hut in the back right corner of the pen: low and open to the front, straw inside
    hw, hd = r.uniform(1.15, 1.3), .95
    hx, hy = x1 - hw / 2 - .12, y1 - hd / 2 - .12
    fy.straw(p, hx, hy, hw * .45, .4, seed=v)
    fy.shelter(p, hx, hy, hw, hd, .82, .58, kind=hut_roof)
    p.stage = 3
    p.box((hw, .05, .5), loc=(hx, hy + hd / 2 - .03, .26), colour=C["plank_dark"], bevel=.01)     # back boards
    for sx in (-1, 1):
        p.box((.05, hd, .45), loc=(hx + sx * (hw / 2 - .03), hy, .23), colour=C["plank_dark"], bevel=.01)
    p.stage = 5
    # trough inside the left fence, so the farmer fills it from outside
    ty = y0 + r.uniform(.9, 1.1)
    fy.trough(p, x0 + .3, ty, yaw=math.pi / 2, L=1.15, fill=mix(C["dirt"], C["grain"], .35))
    fy.bucket(p, x0 - .4, ty + .55)
    a.socket("work_0", (x0 - .45, ty - .1, 0), yaw=-math.pi / 2)
    a.socket("out_0", ((x0 + x1) / 2 + .2, y0 + 1.1, .03), yaw=0)

    # inputs: wheat by the sty door, water by the trough side
    a.socket("in_0", (cx - .5, cy - d / 2 - 1.0, 0), yaw=0)
    a.socket("in_1", (cx - .45, y0 + .45, 0), yaw=0)

    kit.banner(p, x1 + .12, y0 - .05, 0, C["p_blue"], h=r.uniform(1.3, 1.55))
    extras = ["barrel", "stump", "bench"]
    r.shuffle(extras)
    for e in extras[:r.randint(1, 2)]:
        if e == "barrel":
            st.barrel(p, cx - w / 2 - .1, cy - d / 2 - .35)
        elif e == "stump":
            kit.stump(p, cx - w / 2 - .25, cy + d / 2 + .1, s=r.uniform(.8, 1.0))
        elif e == "bench":
            st.bench(p, cx - .2, cy - d / 2 - .35, L=.7)

    # ---- back (batch 6, every side counts): the pen fence wraps round behind the sty into a back run
    # with its own wallow and trough, so the sty reads as a pig farm from every turn
    rr = Y.rng(a, 91)
    yb = cy + d / 2
    ry = yb + 1.15
    rxl, rxr = cx - w / 2 + .3, cx + w / 2 + .55
    p.stage = 1
    fy.mud(p, (rxl + rxr) / 2 + .35, yb + .62, (rxr - rxl) / 2 - .35, .45, seed=v + 5, puddles=1)
    p.stage = 2
    run = [(rxl, yb - .05), (rxl, ry), (rxr, ry), (rxr, y1)]
    if fence == "rail":
        fy.rail_fence(p, run)
    else:
        fy.wattle_fence(p, run)
    p.stage = 5
    fy.trough(p, rxl + .75, ry - .32, yaw=0, L=1.0, fill=mix(C["dirt"], C["grain"], .35))
    fy.bucket(p, rxl - .3, ry - .1)
    Y.back_window(a, cx - .35, yb, z0 + .55, w=.22, h=.2)
    p.box((.5, .08, .42), loc=(cx + .55, yb + .03, z0 + .21), colour=C["door"], wobble=0)         # a low muck-out hatch
    fy.patch(p, rxl - .55, yb - .45, .35, .3, C["mud"], C["dirt_dark"], seed=v + 6, f=4, z=.1, h=.2)   # dung heap

    a.socket("door", (door_x, cy - d / 2 - .3, 0))
    a.socket("entry", (door_x, cy - d / 2 - 1.25, 0))
    st.site(p, w, d, z0, hgt + pitch, cx=cx, cy=cy, planks_at=(cx - w / 2 + .1, cy - d / 2 - 1.0),
            stones_at=(x0 + .4, y0 + 1.3))


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
