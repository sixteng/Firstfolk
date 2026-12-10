"""Farm: wheat from the fields around it (sown, grown and cut by the farmer). No inputs, wheat out.

Silhouette: a low farmhouse (ridge along x) beside a tall board barn turned gable-on to the camera
with big double doors and a hay loft hatch, and a round hay rick in the yard. The gable-on barn and
the rick are the job props; a plough or a ladder cart sits in the yard. Front = -y.
"""
import math
import kit
from kit import C, mix, smooth
from parts import farmstead as fs
from parts import settlement as st
from parts import yards as Y

META = {
    "id": "farm",
    "kind": "building",
    "size": "medium",
    "variants": 6,
    "name": "Farm",
    # life effects: hearth smoke from the farmhouse chimney
    "effects": {"smoke_0": {"kind": "hearth", "rate": 0.8}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    walls = ("timber", "plank", "stone", "timber", "plank", "timber")[v % 6]
    roof = ("thatch", "thatch", "tile", "thatch", "tile", "thatch")[v % 6]
    barn_roof = ("thatch", "plank", "thatch", "tile", "plank", "thatch")[v % 6]
    yard_prop = ("plough", "cart", "both", "plough", "cart", "both")[v % 6]
    a.mirror = v % 2 == 1

    # farmhouse left, barn right and a little further back, rick front-right
    hw, hd = r.uniform(2.2, 2.4), r.uniform(1.75, 1.85)
    hx, hy = -1.55, .45
    hh, hp = r.uniform(1.1, 1.2), r.uniform(.85, .95)
    bw, bd = r.uniform(2.3, 2.45), r.uniform(2.4, 2.6)
    bx, by = 1.3, .75
    bh, brise = r.uniform(1.55, 1.7), r.uniform(1.15, 1.3)
    z0 = .28

    p.stage = 1  # foundation: house plinth, barn sill and threshing floor, trodden yard
    p.sphere(1.0, loc=(-.1, -1.05, -.03), scale=(2.9, 1.25, .07), ico=2, jitter=.1, seed=v, smooth_shade=True,
             colour=lambda co, n: mix(C["trodden"], C["dirt"], .25 + .4 * kit.noise.noise(co * 2 + kit.NOISE_OFS)))
    st.plinth(p, hw + .25, hd + .25, z0, cx=hx, cy=hy)
    p.box((bw + .2, bd + .2, .14), loc=(bx, by, .07), colour=C["stone_dark"], bevel=.03)
    door_x = hx + r.uniform(.25, .5)
    p.box((.6, .28, .1), loc=(door_x, hy - hd / 2 - .24, .05), colour=C["stone"], bevel=.02)
    p.box((1.3, .9, .06), loc=(bx, by - bd / 2 - .45, .03), colour=C["paved"], bevel=.02)   # threshing apron

    p.stage = 2  # frames
    if walls == "plank":
        kit.plank_walls(p, hw, hd, hh, z0, cx=hx, cy=hy)
    else:
        kit.timber_walls(p, hw, hd, hh, z0, cx=hx, cy=hy, braces=r.random() < .7)
    fs.board_walls(p, bw, bd, bh, .14, cx=bx, cy=by)
    for sx in (-1, 1):   # barn tie beams and the ridge post on the front gable
        p.box((bw + .1, .12, .12), loc=(bx, by + sx * bd / 2, .14 + bh), colour=C["beam"], bevel=.015)
    p.box((.1, .1, brise), loc=(bx, by - bd / 2, .14 + bh + brise / 2), colour=C["beam"], bevel=.01)

    p.stage = 3  # walls, gables, doors, windows
    if walls == "stone":
        kit.stone_socle(p, hw, hd, .55, z0, cx=hx, cy=hy)
    kit.gable_end(p, hw, hd, hp, z0 + hh, C["plaster"] if walls == "timber" else (C["plank"] if walls == "plank" else C["plaster"]),
                  cx=hx, cy=hy)
    st.door(a, door_x, hy - hd / 2, z0, w=.48, h=.8)
    st.window(a, hx - .55, hy - hd / 2, z0 + .65, "front", box=r.random() < .6)
    st.window(a, hx - hw / 2, hy + .1, z0 + .65, "left")
    for side in (-1, 1):
        fs.gable_tri_y(p, bw, .14 + bh, brise, by + side * bd / 2 - (.06 if side < 0 else 0),
                       mix(C["plank_dark"], C["plank"], .5), cx=bx)
    # big double barn doors (one ajar), with diagonal braces, and the loft hatch above
    dw, dh = 1.2, 1.3
    yf = by - bd / 2 - .07
    p.box((dw + .16, .08, dh + .08), loc=(bx, yf + .02, .14 + dh / 2 + .04), colour=C["beam"], wobble=0)
    p.box((dw / 2, .07, dh), loc=(bx - dw / 4, yf - .02, .14 + dh / 2), colour=C["door"], bevel=.015)
    p.box((dw / 2, .07, dh), loc=(bx + dw / 2 + .02, yf - .25, .14 + dh / 2), rot=(0, 0, -1.1), colour=C["door"], bevel=.015)
    p.box((dw / 2, .05, dh * .5), loc=(bx + dw / 4 - .02, yf + .05, .14 + dh * .4), colour=C["window"], wobble=0)   # dark inside
    p.box((.07, .04, math.hypot(dw / 2, dh) * .9), loc=(bx - dw / 4, yf - .06, .14 + dh / 2),
          rot=(0, math.atan2(dw / 2, dh), 0), colour=C["beam"], wobble=0)
    p.box((.5, .07, .45), loc=(bx, yf - .01, .14 + bh + brise * .35), colour=C["door"], bevel=.012)    # loft hatch
    p.box((.62, .08, .07), loc=(bx, yf - .02, .14 + bh + brise * .35 + .27), colour=C["beam"], wobble=0)
    p.limb((bx, yf - .1, .14 + bh + brise * .62), (bx, yf - .55, .14 + bh + brise * .62), .04, .04, seg=5, colour=C["beam"])  # hoist beam
    p.limb((bx, yf - .5, .14 + bh + brise * .6), (bx, yf - .5, .14 + bh * .8), .012, .012, seg=3, colour=C["thatch_dark"])

    p.stage = 4  # roofs
    kit.gable_roof(p, hw, hd, hp, z0 + hh, oh=.3, kind=roof, cx=hx, cy=hy)
    p.stage = 4.1
    fs.gable_roof_y(p, bw, bd, brise, .14 + bh, oh=.28, kind=barn_roof, cx=bx, cy=by)
    p.stage = 4.5
    st.chimney(p, hx - .55, hy + .3, z0 + hh + .3, 1.15)
    a.socket("smoke_0", (hx - .55, hy + .3, z0 + hh + .3 + 1.15 - .25 + .07))

    p.stage = 5  # finishing: hay rick, yard gear, banner, garden fence
    rx, ry = 2.75 if v % 3 else 2.65, -1.45
    fs.hay_rick(p, rx, ry, r=r.uniform(.6, .7), h=r.uniform(1.6, 1.8), seed=v)
    if yard_prop in ("plough", "both"):
        fs.plough(p, -2.4, -1.45, yaw=r.uniform(-.3, .2))
    if yard_prop in ("cart", "both"):
        fs.hay_cart(p, -.05 if yard_prop == "cart" else -.35, -1.65, yaw=math.pi + r.uniform(-.25, .25), loaded=v % 2 == 0)
    fs.flail_and_sieve(p, bx - bw / 2 - .25, by - bd / 2 + .3)
    st.fence(p, hx - hw / 2 - .35, hy - .4, hx - hw / 2 - .35, hy + hd / 2 + .4)
    kit.banner(p, bx + bw / 2 + .1, by + bd / 2 - .2, 0, C["p_blue"], h=r.uniform(1.5, 1.8))
    if r.random() < .6:
        st.barrel(p, hx + hw / 2 + .22, hy - hd / 2 + .15)
    if r.random() < .5:
        st.bench(p, hx - .6, hy - hd / 2 - .35, L=.7)

    # ---- back (batch 6, every side counts): a second, smaller rick tucked behind between house and barn,
    # a loft hatch in the barn's back gable, a back door and windows on the farmhouse, a harrow on the barn wall
    rr = Y.rng(a, 111)
    yb, hb_ = by + bd / 2, hy + hd / 2
    fs.hay_rick(p, bx - bw / 2 - .45, hb_ + .75, r=.5, h=1.25, seed=v + 3)
    Y.back_door(a, hx + .55, hb_, z0, w=.44, h=.76)
    Y.back_window(a, hx - .45, hb_, z0 + .65)
    yh = yb + .07
    Y.ridge_pennant(p, bx, yb + .2, .14 + bh + brise - .05, C["p_blue"], h=.6)                              # colour from every side
    p.box((.5, .07, .45), loc=(bx, yh + .01, .14 + bh + brise * .35), colour=C["door"], wobble=0)          # back loft hatch
    p.box((.62, .08, .07), loc=(bx, yh + .02, .14 + bh + brise * .35 + .27), colour=C["beam"], wobble=0)
    for k in range(5):                                                                                      # harrow hung on the wall
        p.box((.05, .04, .7), loc=(bx + .3 + k * .16, yh + .02, .75), colour=C["beam"], wobble=0)
    for z in (.5, 1.0):
        p.box((.75, .045, .05), loc=(bx + .62, yh + .05, z), colour=C["plank_dark"], wobble=0)

    a.socket("out_0", (bx - .25, by - bd / 2 - .5, .06), yaw=0)             # sheaves on the threshing apron
    a.socket("work_0", (bx + .55, by - bd / 2 - .95, 0), yaw=math.pi)
    a.socket("door", (door_x, hy - hd / 2 - .32, 0))
    a.socket("entry", (door_x, hy - hd / 2 - 1.3, 0))
    W = (bx + bw / 2) - (hx - hw / 2)
    cx = ((bx + bw / 2) + (hx - hw / 2)) / 2
    st.site(p, W, bd, z0, bh + .4, cx=cx, cy=by - .05, planks_at=(-.3, -1.6), stones_at=(1.2, -1.2), n_planks=10, n_stones=8)


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
