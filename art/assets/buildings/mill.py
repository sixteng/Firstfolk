"""Mill: wheat in, flour out.

Silhouette: a windmill, the tallest thing in the village. Two kinds by variant: a stone or
whitewashed tower mill with a conical cap, and a timber post mill (a plank body raised on a
trestle, with a tail pole). The job prop is the big four-armed sail set on the front (-y), drawn at
stage 4.9 so it can be split off and spun later around the hub socket `sail_hub` (axis = kit y,
the sails face -y). A small sack store at the foot holds the stock sockets.

Buildings turn on their hex, but a mill turns its cap into the wind: the cap (tower mill) or the
whole timber body (post mill, which turns on its post) is a windward part (_MOVE 2, hub_1 on the
tower axis), and the renderer keeps it facing the turn-0 way whatever the building's turn, so the
sails never hide behind the tower. The sails spin (_MOVE 1, hub_0) in the cap's frame.
"""
import math
import kit
from kit import C, mix, mul, smooth
from mathutils import noise
from parts import food as fd
from parts import settlement as st
from parts import producers as pr
from parts import life

META = {
    "id": "mill",
    "kind": "building",
    "size": "medium",
    "variants": 6,
    "name": "Mill",
    # life effects: the sails turn while the mill works (sail_hub kept for the old renderer path);
    # cap/body and sails face the wind whatever the building's turn
    "effects": {"hub_0": {"motion": "spin", "speed": 0.12, "windward": True},
                "hub_1": {"motion": "windward"}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    kind = ("tower", "post", "tower", "tower", "post", "tower")[v % 6]
    wall = ("stone", "plank", "plaster", "stone", "plank", "plaster")[v % 6]
    cap = ("thatch", "tile", "tile", "thatch", "thatch", "thatch")[v % 6]
    a.mirror = v % 2 == 1
    furl = (0, 0, 1, 0, 0, 2)[v % 6]
    angle = math.pi / 4 + r.uniform(-.15, .15)

    if kind == "tower":
        hub = tower_mill(a, wall, cap)
        R = r.uniform(3.0, 3.2)
    else:
        hub = post_mill(a, cap)
        R = r.uniform(2.85, 3.0)

    p.stage = 4.9   # the sails: own part so they can spin
    with life.moving(p, 1):
        fd.sail_rig(p, hub, R, angle=angle, furl=furl)
    a.socket("sail_hub", hub, yaw=0.0)
    a.socket("hub_0", hub, yaw=0.0)       # axis = kit y (facing the front)
    a.socket("hub_1", (0, 0, hub[2]), yaw=0.0)   # windward: turns about the tower axis (model origin)

    # finishing: sack store lean-to at the foot, banner, props
    p.stage = 5
    sx_, sy_ = 1.95, (.25 if kind == "tower" else .85)
    for k in (-1, 1):
        p.box((.08, .08, 1.15), loc=(sx_ + .45, sy_ + k * .5, .57), colour=C["beam"], bevel=.01)
    p.box((1.15, 1.3, .06), loc=(sx_ + .1, sy_, 1.2), rot=(0, .3, 0), colour=C["plank_dark"], bevel=.01)
    p.box((1.0, 1.1, .05), loc=(sx_ + .05, sy_, .03), colour=C["plank_dark"], bevel=.01)
    a.socket("out_0", (sx_ + .05, sy_, .06), yaw=math.pi / 2)          # flour sacks under the lean-to
    a.socket("in_0", (-1.85, -.55, 0), yaw=math.pi / 2)               # wheat by the other side
    kit.banner(p, -1.35, .95, 0, C["p_blue"], h=r.uniform(1.4, 1.7))
    extras = ["cart", "bench", "barrel", "stone"]
    r.shuffle(extras)
    for e in extras[:r.randint(1, 2)]:
        if e == "cart":
            st.handcart(p, -1.2, 1.6, yaw=.4)
        elif e == "bench":
            st.bench(p, .95, -1.55, yaw=0)
        elif e == "barrel":
            st.barrel(p, 1.5, -1.0)
        else:  # a spare millstone leaning on the wall
            p.cyl(.42, .42, .12, loc=(-1.25, .35, .42), rot=(math.pi / 2, 0, .9), seg=14, colour=C["stone"],
                  smooth_shade=False, bevel=.02)
    dx, dy = a._door
    a.socket("door", (dx, dy, 0))
    a.socket("entry", (dx, dy - .95, 0))
    kit.construction_site(p, 2.5, 2.5, .25, 2.0)


def tower_mill(a, wall, cap):
    p, r = a.p, a.rng
    rb, rt = r.uniform(1.15, 1.25), r.uniform(.82, .9)
    H = r.uniform(3.9, 4.2)

    def rad(z):
        return rb + (rt - rb) * z / H

    if wall == "stone":
        wc = fd.stone_col
    else:
        def wc(co, n):
            c = mix(C["plaster_shade"], C["plaster"], .5 + .5 * smooth(0, H, co.z) + .15 * noise.noise(co * 3 + kit.NOISE_OFS))
            return mix(c, C["dirt"], .5 * smooth(.9, .2, co.z))

    p.stage = 1   # round plinth and doorstep
    p.cyl(rb + .18, rb + .22, .25, loc=(0, 0, .125), seg=14, colour=fd.stone_col, smooth_shade=False, bevel=.03)
    p.box((.7, .35, .12), loc=(0, -rb - .25, .06), colour=C["stone"], bevel=.03)
    a._door = (0, -rb - .4)
    # stage 2: the lower half of the tower rises; 3: the upper half, door and windows
    p.stage = 2
    zm = H * .45
    p.cyl(rb, rad(zm), zm, loc=(0, 0, .25 + zm / 2), seg=14, colour=wc, smooth_shade=False, bevel=.02)
    if wall == "plaster":
        p.cyl(rb + .03, rb + .02, .5, loc=(0, 0, .25 + .25), seg=14, colour=fd.stone_col, smooth_shade=False)
    p.stage = 3
    p.cyl(rad(zm), rt, H - zm, loc=(0, 0, .25 + zm + (H - zm) / 2), seg=14, colour=wc, smooth_shade=False, bevel=.02)
    p.cyl(rt + .1, rt + .1, .1, loc=(0, 0, .25 + H), seg=14, colour=C["beam"], smooth_shade=False)  # curb ring
    st.door(a, 0, -rb + .02, .25, w=.55, h=.9)
    for z, x in ((1.9, -.25), (3.1, .2)):
        rr = rad(z - .25)
        st.window(a, x, -rr + .03, z, "front", shutter=False, w=.22, h=.28)
    rr = rad(2.3)
    st.window(a, rr - .02, 0, 2.5, "right", w=.22, h=.28)
    # every side counts: a window on the left and one at the back, so no turn shows a blank tower
    rr = rad(1.35)
    st.window(a, -rr + .02, .2, 1.6, "left", shutter=False, w=.22, h=.28)
    rr, zb = rad(2.75), 3.0
    p.box((.32, .06, .38), loc=(-.15, rr + .02 - .03, zb), colour=C["beam"], wobble=0)
    a.wnd.box((.22, .05, .28), loc=(-.15, rr + .045 - .03, zb), colour=C["window"])
    p.box((.26, .02, .03), loc=(-.15, rr + .07 - .03, zb), colour=C["beam"])

    # the cap, turned to the wind: a cone (thatch) or a boat-shaped tiled cap
    zc = .25 + H + .05
    with life.moving(p, 2):
        return tower_cap(a, rt, zc, cap)


def tower_cap(a, rt, zc, cap):
    p = a.p
    p.stage = 4
    lo, hi = (C["thatch_dark"], C["thatch"]) if cap == "thatch" else (C["roof_tile_dark"], C["roof_tile"])
    capc = lambda co, n: mix(mix(lo, hi, .3 + .7 * smooth(zc, zc + 1.2, co.z)), C["moss"],
                             .3 * kit.WEATHER["amount"] * smooth(.2, .6, noise.noise(co * 1.5 + kit.NOISE_OFS)))
    if cap == "thatch":
        p.cyl(rt + .3, .12, 1.45, loc=(0, 0, zc + .72), seg=14, colour=capc, smooth_shade=True)
        p.stage = 4.4
        p.cyl(rt + .33, rt + .2, .22, loc=(0, 0, zc + .12), seg=14, colour=capc)
        p.stage = 4.8
        p.sphere(.13, loc=(0, 0, zc + 1.5), colour=C["beam"], u=8, vv=5)
    else:
        p.sphere(rt + .22, loc=(0, 0, zc), scale=(1, 1.15, .95), u=14, vv=8, colour=capc, smooth_shade=True)
        p.stage = 4.6
        p.cyl(.05, .05, 2 * rt + .5, loc=(0, 0, zc + rt * .95 + .02), rot=(math.pi / 2, 0, 0), seg=6, colour=mul(lo, .8))
    p.stage = 4.7   # windshaft housing sticking out to the front, and the tail/fantail beam at the back
    hub = (0, -rt - .55, zc + .4)
    p.box((.36, rt + .6, .36), loc=(0, -(rt + .6) / 2 + .1, zc + .4), rot=(.1, 0, 0), colour=C["beam"], bevel=.03)
    p.limb((0, rt * .7, zc + .2), (0, rt + 1.2, .9), .06, .05, seg=6, colour=C["beam"])   # tail pole to turn the cap
    return hub


def post_mill(a, cap):
    p, r = a.p, a.rng
    bw, bd, bh = r.uniform(1.85, 2.0), r.uniform(2.1, 2.3), r.uniform(1.9, 2.05)
    z0 = 1.95                      # body floor height
    p.stage = 1   # four stone piers in a cross, and a doorstep at the ladder foot
    for ang in (0, math.pi / 2, math.pi, 3 * math.pi / 2):
        x, y = math.cos(ang) * 1.05, math.sin(ang) * 1.05
        p.box((.42, .42, .45), loc=(x, y, .22), colour=fd.stone_col, bevel=.04)
    lx0, ly = 1.35, -.45
    p.box((.4, .6, .1), loc=(lx0 + .75, ly, .05), colour=C["stone"], bevel=.03)
    p.stage = 2   # cross trees, quarter bars and the main post
    for yaw in (0, math.pi / 2):
        p.box((2.45, .2, .2), loc=(0, 0, .52), rot=(0, 0, yaw), colour=C["beam"], bevel=.02)
    for ang in (0, math.pi / 2, math.pi, 3 * math.pi / 2):
        x, y = math.cos(ang) * 1.0, math.sin(ang) * 1.0
        p.limb((x, y, .55), (x * .12, y * .12, 1.55), .07, .06, seg=6, colour=C["beam"])
    p.cyl(.2, .18, 1.5, loc=(0, 0, .55 + .75), seg=8, colour=C["beam"], smooth_shade=False)
    with life.moving(p, 2):     # the whole body turns on its post into the wind
        return post_body(a, cap, bw, bd, bh, z0, lx0, ly)


def post_body(a, cap, bw, bd, bh, z0, lx0, ly):
    p = a.p
    p.stage = 2
    p.box((bw + .1, bd + .1, .16), loc=(0, 0, z0 - .05), colour=C["beam"], bevel=.02)    # crown tree / floor
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.box((.12, .12, bh), loc=(sx * bw / 2, sy * bd / 2, z0 + bh / 2), colour=C["beam"], bevel=.015)
    p.stage = 3   # weatherboarded body
    for i in range(6):
        z = z0 + bh * (i + .5) / 6
        c = mix(C["plank_dark"], C["plank"], .3 + .7 * ((i * 7) % 5) / 4)
        p.box((bw + .02, bd + .02, bh / 6 * 1.06), loc=(0, 0, z), colour=c, bevel=.008)
    for sy in (-1, 1):     # gables front and back (ridge runs front-back, towards the sails)
        y = sy * (bd / 2 - .03)
        p.prism([(-bw / 2, y, z0 + bh), (bw / 2, y, z0 + bh), (0, y, z0 + bh + .8)], (0, .06 * -sy, 0), C["plank_dark"])
    # side door at the top of the ladder (right side), small windows
    p.box((.08, .5, .85), loc=(bw / 2 + .03, ly, z0 + .45), colour=C["door"], bevel=.02)
    st.window(a, -.45, -bd / 2, z0 + bh * .62, "front", shutter=False, w=.22, h=.24)
    st.window(a, -bw / 2, .4, z0 + bh * .6, "left", w=.22, h=.24)
    p.stage = 4   # roof: ridge front-back, so build it rotated: draw with the helper on swapped axes
    p.mark()
    kit.gable_roof(p, bd, bw, .8, z0 + bh, oh=.22, kind=cap)
    for vv in p.since():
        vv.co.x, vv.co.y = -vv.co.y, vv.co.x
    p.stage = 4.7
    hub = (0, -bd / 2 - .45, z0 + bh * .78)
    p.box((.3, .55, .3), loc=(0, -bd / 2 - .15, hub[2]), rot=(.1, 0, 0), colour=C["beam"], bevel=.03)
    p.stage = 5   # ladder up to the side door, tail pole to the ground at the back
    for k in (-1, 1):
        p.limb((lx0 + .55, ly + k * .22, 0), (bw / 2 + .05, ly + k * .22, z0), .035, .035, seg=5, colour=C["plank_dark"])
    for i in range(6):
        t = (i + .5) / 6
        p.box((.05, .44, .04), loc=(lx0 + .55 * (1 - t) + (bw / 2 + .05) * t - lx0 * 0, ly, z0 * t), colour=C["plank"], wobble=0)
    p.limb((0, bd / 2, z0 + .1), (0, bd / 2 + 1.35, .2), .06, .05, seg=6, colour=C["beam"])
    a._door = (lx0 + .75, ly)   # people go in up the ladder; the doorstep is the ladder foot
    return hub


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
