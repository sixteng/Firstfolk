"""Clay pit: clay dug from a clay deposit near water.

Silhouette: a U-shaped dig opening to the front, its stepped walls bare wet clay (dark, glossy red-brown)
with a puddle on the floor and a plank ramp up the first step. Job prop: the open pit itself, plus a
drying rack of cut clay slabs. A small plank lean-to shed (tools, door) stands at the left, and a
wheelbarrow waits at the mouth. Front = -y.
"""
import math
import kit
from kit import C, mix, smooth
from parts import earthfire as ef
from parts import settlement as st
from parts import producers as pr

META = {
    "id": "clay-pit",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Clay pit",
    "no_windows": True,
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    roof = ("plank", "thatch", "plank", "tile", "thatch", "plank")[v % 6]
    walls = ("plank", "timber", "plank", "plank", "timber", "plank")[v % 6]
    barrow = v % 3 != 2
    a.mirror = v % 2 == 1

    # ---- the pit (front open), stepped down from the turf bank to the floor
    px, py = .5, .15
    hw0 = r.uniform(1.38, 1.48)
    back0 = r.uniform(.95, 1.05)
    front = -1.0
    step = .24
    tops = (.56, .38, .2)
    p.stage = 1   # the floor of wet clay with a puddle
    p.box((2 * hw0 - .1, back0 - front - .05, .05), loc=(px, py + (back0 + front) / 2, .025),
          colour=ef.pit_floor, wobble=0)
    a.wnd  # (no glow here)
    for i, top in enumerate(tops):
        p.stage = 1 + i     # dug deeper stage by stage: the outer bank first
        c = hw0 - (i + .5) * step           # centreline of this terrace
        cb = back0 - (i + .5) * step * .85
        fr = front + .1 + .08 * i
        path = [(px - c, py + fr), (px - c, py + cb), (px + c, py + cb), (px + c, py + fr)]

        def col(co, n, i=i, top=top):
            nn = kit.noise.noise(co * 3.2 + kit.NOISE_OFS)
            earth = mix(C["clay_wet"], C["dirt_dark"], .3 + .4 * nn)
            if (co.z * 8.3) % 1.0 < .2:
                earth = kit.mul(earth, .88)          # strata
            if i == 0:  # the outer bank: grass on its crown and outside, raw earth inside
                out = (co.x - px) * n.x + max(0.0, co.y - py) * n.y
                g = mix(C["grass_dark"], C["grass"], .3 + .3 * nn)
                if n.z > .55 and co.z > top * (.72 + .15 * nn):
                    return g
                if out > .25:
                    return mix(C["dirt"], g, smooth(.05, .35, co.z))
            return earth
        ef.dug_bank(p, path, step * 1.35 if i else step * 1.6, top, col, seed=v * 5 + i)
    # a ragged grass lip on the crown of the bank: little tufts spilling over the edge
    p.stage = 1
    for k in range(9):
        t = k / 8
        if t < .33:
            x, y = px - hw0 + step * .25, py + front + .2 + (back0 - front - .3) * t * 3
        elif t < .67:
            x, y = px - hw0 + .3 + (2 * hw0 - .6) * (t - .33) * 3, py + back0 - step * .3
        else:
            x, y = px + hw0 - step * .25, py + back0 - .3 - (back0 - front - .5) * (t - .67) * 3
        p.sphere(.11, loc=(x + r.uniform(-.05, .05), y + r.uniform(-.05, .05), tops[0] - .02), scale=(1.3, 1.0, .45),
                 ico=1, jitter=.25, seed=v * 11 + k, smooth_shade=True,
                 colour=mix(C["grass_dark"], C["grass_light"], .2 + .3 * (k % 3) / 2))
    # fresh spade cuts on the inner faces
    p.stage = 3
    cut = mix(C["clay"], C["clay_wet"], .35)
    for k in range(4):
        side = (-1, 1, -1, 1)[k]
        i = k % 3
        ef.spade_cut(p, px + side * (hw0 - (i + 1.05) * step), py + r.uniform(-.5, .4), tops[i] * .55,
                     side * math.pi / 2 + r.uniform(-.2, .2), cut)
    hwf, bf = hw0 - 3 * step, back0 - 3 * step * .85
    p.stage = 2
    pud = (px + r.uniform(-.25, .25), py + bf - .35)
    p.cyl(.32, .32, .02, loc=(pud[0], pud[1], .055), seg=12, scale=(1.3, .8, 1), colour=C["water"], smooth_shade=True)
    # spoil heaps of dug earth behind the bank
    for k in range(3):
        sx = px + (-.8 + .8 * k) + r.uniform(-.15, .15)
        ef.lump(p, .5, (sx, py + back0 + .2, 0), (1, .6, .75), ef.earth, seed=v * 7 + k)

    p.stage = 3   # a plank ramp from the floor up onto the first step, spade stuck in the clay
    ramp_x = px + hwf - .2
    L = .95
    ang = math.atan2(tops[2] + .02, L * .95)
    for k, dx in enumerate((-.08, .08)):
        p.box((.14, L, .035), loc=(ramp_x + dx, py + bf - .45 - L / 2 + .05, tops[2] / 2 + .06), rot=(ang, 0, 0),
              colour=C["plank_dark"] if k else C["beam"], bevel=.008)
    # plank track out of the mouth for the barrow
    for k in range(2):
        p.box((.38, .55, .035), loc=(px - .15 + r.uniform(-.03, .03), py + front - .1 - k * .45, .03), rot=(0, 0, r.uniform(-.06, .06)),
              colour=C["plank_dark"], bevel=.008)
    ef.shovel(p, px - hwf + .35, py + bf - .15, lean=(.15, .18), z0=.03, yaw=.2)

    # ---- the tool shed on the left
    sx_, sy_ = -1.45, .42
    w, d = r.uniform(1.05, 1.2), r.uniform(1.0, 1.15)
    hf, hb = r.uniform(1.25, 1.35), r.uniform(.9, 1.0)
    z0 = .18
    p.stage = 1
    st.plinth(p, w + .2, d + .2, z0, cx=sx_, cy=sy_)
    p.stage = 2
    if walls == "timber":
        kit.timber_walls(p, w, d, hb, z0, cx=sx_, cy=sy_, braces=False)
    else:
        kit.plank_walls(p, w, d, hb, z0, cx=sx_, cy=sy_, boards=4)
    p.stage = 3
    door_x = sx_ + r.uniform(-.1, .1)
    st.door(a, door_x, sy_ - d / 2, z0, w=.44, h=.78)
    p.stage = 4
    pr.lean_to_roof(p, sx_, sy_, w, d, z0 + hf, z0 + hb, oh=.2, kind=roof)
    # front gable boards between wall top and the high eave
    p.stage = 3
    p.box((w, .06, hf - hb), loc=(sx_, sy_ - d / 2 + .02, z0 + hb + (hf - hb) / 2), colour=C["plank_dark"], wobble=0)

    p.stage = 5
    ef.clay_slab_rack(p, -.6 + r.uniform(-.05, .05), -1.5, w=r.uniform(.8, .9), seed=v)
    if barrow:
        ef.wheelbarrow(p, px + 1.05, py + front - .45, yaw=r.uniform(2.2, 2.6), load=lambda co, n: ef.wet_clay(co, n, -.1))
    else:
        st.handcart(p, px + 1.0, py + front - .5, yaw=r.uniform(1.4, 1.7))
    ef.bucket(p, sx_ + w / 2 + .2, sy_ - d / 2 - .15, colour=C["water"])
    ef.rake(p, sx_ + w / 2 + .08, sy_ + .1, lean=(-.12, .05), yaw=math.pi / 2) if v % 2 == 0 else \
        ef.shovel(p, sx_ + w / 2 + .1, sy_ + .1, lean=(-.15, .05), yaw=math.pi / 2)
    kit.banner(p, sx_ - w / 2 - .12, sy_ + d / 2 - .05, 0, C["p_blue"], h=r.uniform(1.3, 1.5))

    a.socket("out_0", (px + .05, -1.75, 0), yaw=0)               # cut clay stacks at the pit mouth
    a.socket("work_0", (px - .05, py + bf - .45, .05), yaw=0)    # digging on the pit floor
    a.socket("door", (door_x, sy_ - d / 2 - .28, 0))
    a.socket("entry", (door_x, sy_ - d / 2 - 1.2, 0))
    st.site(p, w, d, z0, hf, cx=sx_, cy=sy_, planks_at=(-.6, -1.6), stones_at=(-2.0, -1.0), n_planks=8, n_stones=5)


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
