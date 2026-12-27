"""Builders' hut: where the settlement's builders wait for work. No goods in or out.

Silhouette: a small cottage with a tall mast crane beside it, a new roof truss hanging from its jib (the job
prop: it rises above the ridge, so it reads from every turn), a windlass at the mast's foot, a yard with a
mortar tub and a sawhorse, and an open shed of scaffold poles behind. A player-colour board with a mallet
stands at the corner of the yard. Deliberately NOT a building site: the cottage is finished and there is no scaffolding.
The mast stands at the model's origin, so the pennant on top can face the wind. Front = -y.
Life: hearth smoke (somebody is always home); a lantern on the signpost; the pennant sways.
"""
import math
import kit
from kit import C, mix
from parts import settlement as st
from parts import producers as pr
from parts import lookout as lk
from parts import life
from parts import backs as B

META = {
    "id": "builders-hut",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Builders' hut",
    "no_stock": True,
    "effects": {"smoke_0": {"kind": "hearth", "rate": .7},
                "glow_0": {"radius": .7},
                "hub_0": {"motion": "windward", "sway": .35}},
}
PALE = mix(C["plank"], C["log_end"], .6)      # freshly cut timber


def rope(p, a, b, r=.014):
    p.limb(a, b, r, r, seg=3, colour=C["sack_tie"])


def truss(p, x, y, z, yaw, w=1.05, h=.5):
    """A small roof truss: tie beam, two rafters, king post and struts, its tie beam's centre at (x, y, z)."""
    c, s = math.cos(yaw), math.sin(yaw)

    def beam(u0, z0, u1, z1, t=.09, colour=PALE):
        L = math.hypot(u1 - u0, z1 - z0)
        um, zm = (u0 + u1) / 2, (z0 + z1) / 2
        p.box((L, t * .8, t), loc=(x + um * c, y + um * s, z + zm), rot=(0, -math.atan2(z1 - z0, u1 - u0), yaw),
              colour=colour, wobble=0)
    beam(-w / 2 - .06, 0, w / 2 + .06, 0, .1)
    for k in (-1, 1):
        beam(k * w / 2, .03, 0, h, .1)
        beam(0, .1, k * w * .26, h * .46, .06, C["plank"])
    beam(0, .03, 0, h, .08, C["plank"])


def crane(a, top, reach, yaw):
    """The mast crane at the origin: a stout mast on crossed sleepers, a slanting jib with its tackle, the
    windlass the builders turn, and two guy ropes. `yaw` is where the jib points."""
    p = a.p
    dx, dy = math.cos(yaw), math.sin(yaw)
    p.stage = 5
    for k in (0, 1):                                             # crossed sleepers
        p.box((1.15, .15, .13), loc=(0, 0, .065 + .06 * k), rot=(0, 0, yaw + k * math.pi / 2), colour=C["beam"], bevel=.012)
    p.cyl(.105, .075, top, loc=(0, 0, top / 2), seg=7, colour=mix(C["plank_dark"], C["beam"], .3), smooth_shade=False)
    for z in (.95, top - .32):
        p.cyl(.12, .12, .07, loc=(0, 0, z), seg=7, colour=C["iron"], smooth_shade=False)
    for k in range(4):                                           # raking struts from the sleepers
        q = yaw + k * math.pi / 2
        p.limb((math.cos(q) * .5, math.sin(q) * .5, .16), (math.cos(q) * .06, math.sin(q) * .06, .85), .04, .035, seg=4,
               colour=C["beam"])
    tip = (dx * reach, dy * reach, top - .12)
    p.limb((dx * .08, dy * .08, 1.15), tip, .07, .055, seg=5, colour=C["plank_dark"])             # jib
    rope(p, (0, 0, top - .12), tip, .02)                         # the stay that holds it up
    p.cyl(.1, .1, .07, loc=(tip[0], tip[1], tip[2] - .1), rot=(math.pi / 2, 0, yaw), seg=8, colour=C["iron"], smooth_shade=False)
    # the load: a finished roof truss in a rope sling
    z = 1.3
    rope(p, (tip[0], tip[1], tip[2] - .12), (tip[0], tip[1], z + .6), .018)
    p.sphere(.05, loc=(tip[0], tip[1], z + .6), u=5, vv=3, colour=C["iron"])
    truss(p, tip[0], tip[1], z, a.rng.uniform(-.2, .12), w=1.12, h=.54)
    # windlass on the mast's camera side: a drum along the jib's line with crossed handles at both ends
    qx, qy = dy, -dx
    wx, wy = qx * .24, qy * .24
    p.cyl(.09, .09, .5, loc=(wx, wy, .62), rot=(0, math.pi / 2, yaw), seg=7,
          colour=lambda co, n: C["sack_tie"] if abs((co.x - wx) * dx + (co.y - wy) * dy) < .13 else C["plank"])
    for s in (-1, 1):
        hx, hy = wx + dx * s * .27, wy + dy * s * .27
        for t in (.5, .5 + math.pi / 2):
            u, v = math.cos(t) * .26, math.sin(t) * .26
            p.limb((hx - qx * u, hy - qy * u, .62 - v), (hx + qx * u, hy + qy * u, .62 + v), .02, .02, seg=4, colour=C["log_end"])
    rope(p, (wx, wy, .7), (qx * .09, qy * .09, top - .2))


def mallet_sign(p, x, y):
    """A signpost at the corner of the yard: a player-colour board with a big wooden mallet on both faces."""
    p.box((.09, .09, 1.35), loc=(x, y, .675), colour=C["beam"], wobble=0)
    p.box((.62, .1, .07), loc=(x, y, 1.33), colour=C["beam"], wobble=0)
    keep, p.player = p.player, True
    p.box((.52, .13, .46), loc=(x, y, 1.04), colour=C["p_blue"], wobble=0)
    p.player = keep
    for s in (-1, 1):
        p.box((.055, .03, .34), loc=(x, y + s * .07, 1.0), colour=C["log_end"], wobble=0)
        p.box((.32, .05, .14), loc=(x, y + s * .075, 1.13), colour=C["log_end"], wobble=0)


def mortar_tub(p, x, y, yaw):
    """A shallow mixing trough of pale mortar with a hoe standing in it."""
    c, s = math.cos(yaw), math.sin(yaw)
    p.box((.72, .46, .2), loc=(x, y, .1), rot=(0, 0, yaw), colour=C["plank_dark"], wobble=0)
    p.box((.6, .34, .03), loc=(x, y, .2), rot=(0, 0, yaw), colour=mix(C["plaster_shade"], C["stone"], .5), wobble=0)
    p.limb((x + .1 * c, y + .1 * s, .2), (x + .5 * c, y + .5 * s + .1, .95), .018, .018, seg=4, colour=C["log_end"])


def build(a):
    p, r, v = a.p, a.rng, a.variant
    walls = ("timber", "plank", "stone", "plank", "timber", "stone")[v % 6]
    roof = ("thatch", "tile", "thatch", "thatch", "tile", "tile")[v % 6]
    a.mirror = v % 2 == 1
    w, d = r.uniform(1.6, 1.72), r.uniform(1.6, 1.75)
    hgt, pitch = r.uniform(1.0, 1.1), r.uniform(.8, .9)
    cx, cy = -1.3, .1
    front, back = cy - d / 2, cy + d / 2
    z0 = .26
    door_x = cx + r.uniform(-.38, -.3)
    # the shed of poles, back right
    shx, shy, shw, shd = 1.0, .98, 1.35, .75

    p.stage = 1
    st.plinth(p, w + .24, d + .24, z0, cx=cx, cy=cy)
    p.box((.6, .28, .11), loc=(door_x, front - .23, .055), colour=C["stone"], bevel=.03)
    p.box((2.0, 1.9, .04), loc=(.72, -.2, .02), bevel=.015, wobble=.01,          # the trodden yard
          colour=lambda co, n: mix(C["dirt_dark"], C["dirt"], .6 + .4 * kit.noise.noise(co * 3 + kit.NOISE_OFS)))

    p.stage = 2
    if walls == "plank":
        kit.plank_walls(p, w, d, hgt, z0, cx=cx, cy=cy, boards=4)
    else:
        kit.timber_walls(p, w, d, hgt, z0, cx=cx, cy=cy, braces=walls == "timber")
    for sx in (-1, 1):
        for sy, hh in ((-1, 1.25), (1, .95)):
            p.box((.08, .08, hh), loc=(shx + sx * (shw / 2 - .05), shy + sy * (shd / 2 - .05), hh / 2), colour=C["beam"], wobble=0)

    p.stage = 3
    if walls == "stone":
        kit.stone_socle(p, w, d, .5, z0, cx=cx, cy=cy)
    kit.gable_end(p, w, d, pitch, z0 + hgt, C["plank"] if walls == "plank" else C["plaster"], cx=cx, cy=cy)
    st.door(a, door_x, front, z0, w=.46, h=.78)
    st.window(a, cx + .42, front, z0 + .62, "front", w=.24, h=.24)
    st.window(a, cx - w / 2, cy + .1, z0 + .62, "left")
    B.back_window(a, cx + .2, back, z0 + .62)

    p.stage = 4
    kit.gable_roof(p, w, d, pitch, z0 + hgt, oh=.24, kind=roof, cx=cx, cy=cy)
    pr.lean_to_roof(p, shx, shy, shw, shd, 1.25, .95, oh=.12, th=.06, kind="plank")
    p.stage = 4.5
    chx = cx - w / 2 + .36
    st.chimney(p, chx, cy + .32, z0 + hgt + .2, .95, s=.28)
    a.socket("smoke_0", (chx, cy + .32, z0 + hgt + .2 + .95 - .25 + .07))

    p.stage = 5
    top = r.uniform(3.0, 3.15)
    crane(a, top, r.uniform(1.12, 1.22), math.radians(r.uniform(-42, -32)))
    p.stage = 5
    lk.windward_pennant(a, top, 0, L=r.uniform(.72, .82), pole=.75)
    mallet_sign(p, 1.6, -1.05)
    life.lantern(a, 1.3, -1.05, 1.36, "glow_0", out=(-1, 0), bracket=.12)      # lights the sign and the yard
    # scaffold poles lying in the shed on two bearers, their ends poking out
    for sx in (-.4, .4):
        p.box((.08, .6, .1), loc=(shx + sx, shy, .05), colour=C["beam"], wobble=0)
    for i in range(6):
        row = i // 4
        L = 1.5 + .2 * ((i * 3 + v) % 3)
        p.cyl(.065, .055, L, loc=(shx + .04 * ((i * 5 + v) % 3 - 1), shy - .22 + (i % 4) * .14 + row * .07, .165 + row * .115),
              rot=(0, math.pi / 2, 0), seg=5, smooth_shade=False,
              colour=lambda co, n: C["log_end"] if abs(n.x) > .8 else mix(C["bark"], C["plank_dark"], .4))
    # a short ladder on the hut's gable and a long one hung along the back wall
    lk.ladder(p, (cx + w / 2 + .42, cy + .1, 0), (cx + w / 2 + .1, cy + .1, 1.45), half=.17)
    for z in (.42, .68):
        p.box((1.75, .04, .05), loc=(cx - .05, back + .15, z), colour=C["bark"], wobble=0)
    for i in range(6):
        p.box((.04, .05, .3), loc=(cx - .8 + i * .3, back + .15, .55), colour=C["log_end"], wobble=0)
    # the yard: mortar tub, a sawhorse with a beam across it, a bench by the door for waiting on
    mortar_tub(p, .15, -1.05, r.uniform(-.2, .2))
    B.sawhorse(p, -.3, back + .45, yaw=r.uniform(-.2, .25))
    st.bench(p, cx + .45, front - .3, L=.7)
    if v % 3 != 1:
        B.water_butt(p, cx - w / 2 - .28, front + .3)
    if v % 3 != 2:                                               # a spare truss leaning on the left gable
        truss(p, cx - w / 2 - .26, cy + .25, .06, math.pi / 2, w=.95, h=.5)

    a.socket("work_0", (.72, -1.2, 0), yaw=-math.pi / 2)          # stirring the mortar
    a.socket("door", (door_x, front - .28, 0))
    a.socket("entry", (door_x, front - 1.15, 0))
    st.site(p, 3.3, d, z0, hgt + pitch * .5, cx=-.45, cy=cy, planks_at=(-1.75, front - .72),
            stones_at=(.4, front - .75), n_planks=8, n_stones=5)
