"""Well: draws water. No inputs, water out.

Silhouette: a round (or square) stone well shaft under a little two-post roof with a winch drum
and crank, standing in a small paved yard with a trough beside it. The roof on posts over a low
round wall is the job prop; nothing else in the village has it. Front = -y.
"""
import math
import kit
from kit import C, mix, smooth
from parts import farmstead as fs
from parts import settlement as st

META = {
    "id": "well",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Well",
    "no_windows": True,          # an open well: nothing to glow at night
    # life effects: the winch drum and crank turn while water is drawn
    "effects": {"hub_0": {"motion": "spin", "speed": 0.25}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    shaft = ("round", "round", "square", "round", "planked", "square")[v % 6]
    roof = ("thatch", "tile", "plank", "tile", "thatch", "plank")[v % 6]
    yard = ("wall", "fence", "wall", "hedge", "fence", "wall")[v % 6]
    trough = ("stone", "wood", "wood", "stone", "stone", "wood")[v % 6]
    a.mirror = v % 2 == 1

    wx, wy = -.3, .35            # the well sits a little back and left; the trough takes the right
    R = r.uniform(.56, .64)
    hw = .78                     # shaft wall height
    post_x = R + .12
    top = r.uniform(1.85, 2.0)   # eaves height on the posts

    p.stage = 1  # foundation: the paved yard and the shaft's base course
    p.cyl(1.0, 1.0, .07, loc=(wx + .35, wy - .25, .005), seg=11, scale=(1.75, 1.45, 1), smooth_shade=False,
          colour=lambda co, n: mix(C["paved"], C["stone"], .4 + .5 * kit.noise.noise(co * 2.2 + kit.NOISE_OFS)))
    for i in range(9):   # a few loose flagstones round the edge, so the yard reads hand-laid
        ang = i * 2 * math.pi / 9 + r.uniform(-.2, .2)
        p.box((.32, .26, .05), loc=(wx + .35 + math.cos(ang) * 1.68, wy - .25 + math.sin(ang) * 1.38, .025),
              rot=(0, 0, ang + r.uniform(-.3, .3)), colour=mix(C["paved"], C["stone_dark"], .3 * (i % 2)), bevel=.012, wobble=0)
    if shaft == "square":
        p.box((2 * R + .3, 2 * R + .3, .14), loc=(wx, wy, .07), colour=C["stone_dark"], bevel=.03)
    else:
        p.cyl(R + .14, R + .16, .14, loc=(wx, wy, .07), seg=12, colour=C["stone_dark"], smooth_shade=False)
    p.box((.6, .28, .08), loc=(wx, wy - R - .4, .04), colour=C["stone"], bevel=.02)   # step where the drawer stands

    def stone(co, n):
        return mix(C["stone_dark"], C["stone"], .4 + .5 * kit.noise.noise(co * 4.5 + kit.NOISE_OFS) + .3 * max(0, n.z))

    def shaft_part(z0, z1):
        h = z1 - z0
        if shaft == "round":
            p.cyl(R, R * 1.02, h, loc=(wx, wy, z0 + h / 2), seg=14, colour=stone, smooth_shade=False)
        elif shaft == "square":
            p.box((2 * R, 2 * R, h), loc=(wx, wy, z0 + h / 2), colour=stone, bevel=.03)
        else:  # planked: a square box of boards with iron bands
            p.box((2 * R, 2 * R, h), loc=(wx, wy, z0 + h / 2), bevel=.02,
                  colour=lambda co, n: mix(C["plank_dark"], C["plank"], .3 + .4 * kit.noise.noise(co * 3 + kit.NOISE_OFS)))

    p.stage = 2  # frame: the two posts and the lower shaft courses
    shaft_part(.14, .45)
    for sx in (-1, 1):
        p.box((.14, .14, top), loc=(wx + sx * post_x, wy, top / 2), colour=C["beam"], bevel=.02)
        p.limb((wx + sx * post_x, wy - .02, top - .45), (wx + sx * (post_x - .32), wy - .02, top - .05), .035, .035,
               seg=5, colour=C["beam"])                     # knee braces under the tie beam
    p.box((2 * post_x + .3, .14, .14), loc=(wx, wy, top - .02), colour=C["beam"], bevel=.02)

    p.stage = 3  # upper shaft, coping, water, winch, trough
    shaft_part(.45, hw)
    if shaft == "round":
        for i in range(12):   # coping stones round the rim
            ang = i * 2 * math.pi / 12
            p.box((.3, .18, .09), loc=(wx + math.cos(ang) * (R - .06), wy + math.sin(ang) * (R - .06), hw + .03),
                  rot=(0, 0, ang + math.pi / 2), colour=mix(C["stone"], C["paved"], .3 * (i % 2)), bevel=.02, wobble=0)
    elif shaft == "square":
        for sx in (-1, 1):
            p.box((.18, 2 * R + .1, .1), loc=(wx + sx * (R - .04), wy, hw + .04), colour=C["stone"], bevel=.02)
            p.box((2 * R + .1, .18, .1), loc=(wx, wy + sx * (R - .04), hw + .04), colour=C["stone"], bevel=.02)
    else:
        for z in (.3, .62):
            p.box((2 * R + .03, 2 * R + .03, .05), loc=(wx, wy, z), colour=C["iron"], wobble=0)
        p.box((2 * R + .08, 2 * R + .08, .07), loc=(wx, wy, hw + .03), colour=C["beam"], bevel=.01)
    fs.water_surface(p, wx, wy, 2 * R - .3, 2 * R - .3, hw + .06, colour=mix(C["water_deep"], C["window"], .5))
    crank = -1 if v % 3 == 2 else 1
    fs.winch(p, wx, wy, 2 * post_x - .14, top - .5, crank_side=crank, rope_to=hw + .25, move=1)
    a.socket("hub_0", (wx, wy, top - .5), yaw=math.pi / 2)   # axis = kit x, along the drum
    tx = wx + R + 1.05
    fs.trough(p, tx, wy - .35, L=r.uniform(1.0, 1.2), kind=trough, yaw=math.pi / 2 + r.uniform(-.15, .15))

    p.stage = 4  # the little roof, from the eaves up
    rw, rd = 2 * post_x + .1, r.uniform(1.0, 1.15)
    if roof == "plank":
        ang = math.atan2(.5, rd / 2)
        L = (rd / 2 + .2) / math.cos(ang)
        n = 7
        for side in (-1, 1):
            for i in range(n):
                p.stage = 4.1 + .7 * i / n
                xx = wx - (rw / 2 + .2) + (rw + .4) * (i + .5) / n
                p.box(((rw + .4) / n * 1.04, L, .06), loc=(xx, wy + side * L / 2 * math.cos(ang), top + .5 - L / 2 * math.sin(ang) + .08),
                      rot=(-side * ang, 0, 0), colour=mix(C["plank_dark"], C["plank"], .3 + .6 * ((i * 7 + side) % 5) / 4),
                      bevel=.01, sag=.02)
        p.stage = 4.9
        p.box((rw + .44, .12, .08), loc=(wx, wy, top + .56), colour=C["beam"], bevel=.01)
    else:
        kit.gable_roof(p, rw, rd, .5, top + .06, oh=.2, th=.11, kind=roof, cx=wx, cy=wy)
    p.stage = 3.5
    kit.gable_end(p, rw, rd * .5, .25, top + .31, C["plank_dark"], cx=wx, cy=wy)

    p.stage = 5  # finishing: buckets, yard edge, banner, extras
    fs.bucket(p, wx - R - .2, wy - R - .05)
    fs.bucket(p, wx + R + .25, wy - R - .35, s=.9)
    if r.random() < .5:
        fs.bucket(p, wx - R - .45, wy - R + .2, s=.9, tipped=True)
    bx0, by0 = wx + .35, wy - .25
    if yard == "wall":       # low dry-stone wall round the back
        for i in range(9):
            ang = math.pi * (.15 + .7 * i / 8)
            p.box((.5, .3, .32 + .06 * (i % 2)), loc=(bx0 + math.cos(ang) * 1.85, by0 + math.sin(ang) * 1.5, .17),
                  rot=(0, 0, ang + math.pi / 2), colour=stone, bevel=.04)
    elif yard == "fence":
        st.fence(p, bx0 - 1.7, by0 + .55, bx0 - 1.0, by0 + 1.35)
        st.fence(p, bx0 - 1.0, by0 + 1.35, bx0 + 1.0, by0 + 1.35)
        st.fence(p, bx0 + 1.0, by0 + 1.35, bx0 + 1.7, by0 + .55)
    else:                    # hedge
        for i, (hx, hy) in enumerate(((-1.6, .7), (-.9, 1.3), (.1, 1.45), (1.1, 1.3), (1.7, .6))):
            p.sphere(.36, loc=(bx0 + hx, by0 + hy, .3), scale=(1.3, 1, .85), ico=2, jitter=.15, seed=v * 10 + i,
                     colour=lambda co, n: mix(C["leaf_dark"], C["leaf_light"], .25 + .6 * max(0, n.z)))
    kit.banner(p, wx - crank * (R + .55), wy + .75, 0, C["p_blue"], h=r.uniform(1.35, 1.55))
    extras = ["bench", "flowers", "barrel", "stump"]
    r.shuffle(extras)
    for e in extras[:r.randint(1, 2)]:
        if e == "bench":
            st.bench(p, wx - 1.4, wy + .6, yaw=math.pi / 2 + .2, L=.7)
        elif e == "flowers":
            kit.flowers(p, wx - 1.5, wy - 1.2, seed=v)
        elif e == "barrel":
            st.barrel(p, tx + .5, wy + .65)
        else:
            kit.stump(p, wx - 1.45, wy + .15)

    # water barrels/buckets go on the flagstones left-front of the well
    a.socket("out_0", (wx - 1.25, wy - 1.0, .04), yaw=0)
    a.socket("work_0", (wx + crank * (post_x + .35), wy - .3, .04), yaw=-crank * math.pi / 2)
    a.socket("door", (wx, wy - R - .4, .04))
    a.socket("entry", (wx, wy - R - 1.35, 0))
    st.site(p, 2 * R + .3, 2 * R + .3, .14, 1.4, cx=wx, cy=wy, planks_at=(wx - 1.55, wy + .2), stones_at=(wx + .55, wy - 1.45),
            n_planks=6, n_stones=8)


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
