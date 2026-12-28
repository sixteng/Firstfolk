"""Armourer: iron + leather in, armour out.

Silhouette: a narrow two-storey house, stone below and a jettied timber storey above under a dark shingle
roof, with a brick forge and a tall brick stack built against one gable: the only brick on any workshop.
The job prop is the armour stand out front, a mannequin in a mail shirt and a leather jerkin. The forge
gable is the iron side (coals, bellows, a small riveting anvil), the other gable the leather side (a hide
on its frame, a cutting table with straps and buckles).
Tells apart from the toolsmith (long, low, half open wing) and the weaponsmith (all stone, gable to the
front, spears) by the jetty, the brick stack and the mannequin. Front = -y.
"""
import math
import kit
from kit import C, mix
from parts import settlement as st
from parts import smithy as sm
from parts import farmyard as fy
from parts import garrison as gr
from parts import armour as ar
from parts import backs as B

META = {
    "id": "armourer",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Armourer",
    # life effects (ASSET_SPEC): the open forge flickers and lights the yard, hearth smoke from the brick
    # stack, sparks off the riveting anvil, the bellows pump
    "effects": {"smoke_0": {"kind": "hearth", "rate": 1.1}, "glow_0": {"radius": 1.1},
                "spark_0": {"rate": .8},
                "hub_0": {"motion": "pump", "axis": "up", "speed": .8, "amount": .04}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    upper = ("timber", "plank", "timber", "timber", "plank", "timber")[v % 6]
    stack = ("stepped", "corbel", "plain")[v % 3]
    a.mirror = v % 2 == 1
    w, d = r.uniform(1.75, 1.87), r.uniform(1.6, 1.72)
    h1, h2, rise = r.uniform(.92, .98), r.uniform(.74, .84), r.uniform(.72, .84)
    cx = -.3
    xl, xr = cx - w / 2, cx + w / 2
    z0 = .26
    z1 = z0 + h1                                  # the jetty
    W, D = w + .2, d + .26                        # the upper storey sticks out all round
    top = z1 + h2 + rise
    yf, yb = -d / 2, d / 2

    p.stage = 1
    st.plinth(p, w + .26, d + .26, z0, cx=cx)
    door_x = cx + .42
    p.box((.62, .3, .12), loc=(door_x, yf - .24, .06), colour=C["stone"], bevel=.03)

    # stone ground floor (quoins 2, walls 3) and the timber storey on it
    p.stage = 2
    sm.stone_walls(p, w, d, h1, z0, cx=cx, colour=sm.stone_col, seed=v)
    for i in range(4):                            # jetty beam ends, front and back
        x = xl + .12 + (w - .24) * i / 3
        for s in (-1, 1):
            p.box((.1, .24, .1), loc=(x, s * (d / 2 + .06), z1 - .05), colour=C["beam"], wobble=0)
    if upper == "plank":
        kit.plank_walls(p, W, D, h2, z1, cx=cx, boards=3)
    else:
        kit.timber_walls(p, W, D, h2, z1, cx=cx, braces=v % 6 != 3)
    p.stage = 3
    kit.gable_end(p, W, D, rise, z1 + h2, C["plank"] if upper == "plank" else C["plaster"], cx=cx)
    st.door(a, door_x, yf, z0, w=.46, h=.76)
    for x in (cx - .42, cx + .42):
        st.window(a, x, -D / 2, z1 + h2 * .52, "front", w=.24, h=.28)
    st.window(a, xl - .1, 0, z1 + h2 * .55, "left")
    st.window(a, xl, .1, z0 + .6, "left", w=.22, h=.24)
    B.back_window(a, cx - .1, D / 2, z1 + h2 * .52)
    B.back_door(a, cx + .3, yb, z0, w=.4, h=.7)

    p.stage = 4
    gr.low_roof(p, W, D, rise, z1 + h2, oh=.17, kind="shingle", tone=1 if v % 3 != 1 else 2, cx=cx)

    # the iron side: brick forge against the gable, riveting anvil in front
    fx, fy_ = xr + .58, -.12
    f = ar.brick_forge(a, fx, fy_, top + r.uniform(.45, .6), stack=stack, move=1)
    a.socket("smoke_0", f["flue"])
    a.socket("hub_0", f["bellows"])
    a.socket("glow_0", f["glow"])

    p.stage = 5
    ax, ay = xr + 1.1, yf - .4
    az = ar.riveting_anvil(p, ax, ay, yaw=r.uniform(-.2, .2))
    a.socket("spark_0", (ax, ay, az))
    a.socket("work_0", (ax + .5, ay - .02, 0), yaw=-math.pi / 2)
    ar.cap_shelf(p, cx - .38, yf - .02, z0 + .62, L=.84, n=3)

    # the armour stand, the job's sign
    ar.armour_stand(p, xl + .02, yf - .85, yaw=r.uniform(-.12, .2), s=1.15, helm=v % 3 != 1, look=v % 2)

    # the leather side: hide frame and cutting table
    fy.hide_frame(p, xl - .62, .62, yaw=-.35 + r.uniform(-.1, .1), w=.95, h=1.15, seed=v)
    ar.cutting_table(p, xl - .72, -.35, yaw=r.uniform(-.1, .1), seed=v)
    ar.cuirass_sign(p, xl - .1, -D / 2 + .04, z1 + h2 - .02, C["p_blue"])

    # the back: straps drying on a rail, a quench tub behind the forge
    ar.strap_rail(p, cx - .55, yb + .5, L=.95, seed=v)
    sm.quench_tub(p, xr + .4, yb - .1, r=.24)
    B.ridge_pennant(p, cx - W / 2 + .25, 0, top + .1)

    a.socket("in_0", (xr + .5, yb + .55, 0))                       # iron bars behind the forge
    a.socket("in_1", (xl - .55, yb + .85, 0))                      # leather behind the hide frame
    a.socket("out_0", (xr + .45, yf - 1.0, 0))                      # armour out front
    a.socket("door", (door_x, yf - .3, 0))
    a.socket("entry", (door_x, yf - 1.2, 0))
    st.site(p, w, d, z0, h1 + h2 - .1, cx=cx, n_planks=0)       # taller scaffolding than the kit's, no bevels
    # the materials it costs: planks at the left corner, a few bricks where the forge goes up
    keep = p.stage, p.until
    for i in range(8):
        p.stage, p.until = 0, 5 * (1 - i / 8)
        p.box((.2, 1.1, .05), loc=(xl - .85 + (i % 2) * .23, yf + .3 + (i % 3) * .05, .03 + (i // 2) * .055),
              rot=(0, 0, .06), colour=C["plank"] if i % 3 else C["plank_dark"], wobble=0)
    for i in range(4):
        p.stage, p.until = 0, 4.5 * (1 - i / 5)
        p.box((.34, .2, .13), loc=(xr + 1.35 + (i % 2) * .37 * (i < 3) + .18 * (i == 3), yf + .2, .07 + .135 * (i // 2)),
              rot=(0, 0, .05), colour=C["brick"] if i % 2 else C["brick_dark"], wobble=0)
    p.stage, p.until = keep


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
