"""Extension props for the fire and forge workshops (batch 9, worker Z2).

An extension is a small add-on that stands beside its workshop (see art/briefs/batch9-extensions.md):
about 1.5 x 1.3 kit metres in plan and 1.2 m tall, origin on the ground at its centre, front = -y.
It must read as part of its parent (same materials and roof kinds) and say what it is at play zoom:
an oven is an oven, an anvil sits under a lean-to. No little houses.

Stages: 1 ground/base, 2 posts and frames, 3 the body (walls, oven, kettle), 4 roofs and flues,
5 props and tools. Every helper draws through kit primitives into a Piece, so weathering, the palette
and the stage tags apply as usual. Positions are kit metres (x right, y back, z up, front = -y).
"""
import math
import kit
from kit import C, mix, mul, smooth
from mathutils import noise, Vector
from parts import earthfire as EF
from parts import smithy as SM
from parts import food as FD

SOOT = C["soot"]
ROOFS = ("thatch", "tile", "plank")


def roof_cols(kind):
    if kind == "thatch":
        return C["thatch_dark"], C["thatch"]
    if kind == "tile":
        return C["roof_tile_dark"], C["roof_tile"]
    return C["plank_dark"], C["plank"]


def stone_col(co, n):
    return mix(C["stone_dark"], C["stone"], .4 + .6 * max(0.0, n.z) + .25 * noise.noise(co * 4 + kit.NOISE_OFS))


def wood(co, n):
    return mix(C["plank_dark"], C["beam"], .3 + .35 * noise.noise(co * 6 + kit.NOISE_OFS))


# ---------------------------------------------------------------- ground and roofs
def pad(p, w, d, colour=None, h=.03, cx=0.0, cy=0.0):
    """A soft oval of trodden ground (or flags) under the extension (stage 1)."""
    s0, p.stage = p.stage, 1
    p.cyl(.5, .5, h, loc=(cx, cy, h / 2), seg=14, scale=(w, d, 1), smooth_shade=False,
          colour=colour or (lambda co, n: mix(C["trodden"], C["dirt"], .45 + .35 * noise.noise(co * 3 + kit.NOISE_OFS))))
    p.stage = s0


def posts(p, xs, ys, z_back, z_front, r=.045, colour=None):
    """Four posts at (xs[i], ys[j]); the back row (larger y) is taller (stage 2)."""
    s0, p.stage = p.stage, 2
    for x in xs:
        for y in ys:
            h = z_back if y == max(ys) else z_front   # (a roof may also fall to the back)
            p.box((r * 2, r * 2, h), loc=(x, y, h / 2), colour=colour or C["beam"], bevel=.01)
    p.stage = s0


def pent_roof(p, x0, x1, y_front, y_back, z_front, z_back, kind, oh=.12, stage=4.0):
    """A single-slope (lean-to) roof falling to the front, in the parent's roof kind. Courses go on from
    the eave up (stage .. stage + .6)."""
    lo, hi = roof_cols(kind)
    w = x1 - x0 + 2 * oh
    dy, dz = (y_back - y_front) + 2 * oh, z_back - z_front
    ang = math.atan2(dz, y_back - y_front)
    L = math.hypot(dy, dz * dy / max(1e-3, (y_back - y_front)))
    cx, cy, cz = (x0 + x1) / 2, (y_front + y_back) / 2, (z_front + z_back) / 2
    th = {"thatch": .1, "tile": .06, "plank": .05}[kind]

    def rc(co, n):
        t = smooth(z_front - oh, z_back, co.z)
        c = mix(lo, hi, .35 + .65 * t)
        if kind == "thatch":
            c = mul(c, 1 + .2 * kit.WEATHER["amount"] * noise.noise(Vector((co.x * 7, co.y * .8, co.z))))
        m = smooth(.15, .55, noise.noise(co * 1.6 + Vector((2.0, 9.0, 1.0)) + kit.NOISE_OFS)) * (1 - t)
        return mix(c, C["moss"], m * kit.WEATHER["moss"] * kit.WEATHER["amount"] * 1.4)
    s0 = p.stage
    p.stage = stage
    p.box((w, L, th), loc=(cx, cy, cz + th / 2 + .02), rot=(ang, 0, 0), colour=rc,
          bevel=.03 if kind == "thatch" else .01, sag=.02)
    n = {"thatch": 2, "tile": 3, "plank": 0}[kind]
    for i in range(n):   # courses from the eave up
        p.stage = stage + .2 + .4 * i / max(1, n)
        f = (i + .5) / n - .5
        yy, zz = cy + f * (y_back - y_front), cz + f * dz
        p.box((w + .03, L / n * 1.1, th * .6), loc=(cx, yy, zz + th * 1.1 + .02), rot=(ang - .08, 0, 0), colour=rc,
              bevel=.025 if kind == "thatch" else .008, wobble=.012)
    if kind == "plank":   # boards: a few dark joints running down the slope
        p.stage = stage + .4
        for i in range(4):
            xx = x0 - oh + (i + .5) * w / 4
            p.box((.025, L, .02), loc=(xx, cy, cz + th + .03), rot=(ang, 0, 0), colour=C["plank_dark"], wobble=0)
    if kind == "thatch":  # thatch roll along the eave
        p.stage = stage + .6
        p.cyl(.06, .06, w, loc=(cx, y_front - oh * .9, z_front - oh * math.tan(ang) + .05), rot=(0, math.pi / 2, 0),
              seg=6, colour=lo)
    p.stage = s0


# ---------------------------------------------------------------- small props
def peel(p, x, y, L=.85, lean=.3, yaw=0.0):
    """A short baker's peel leaning upright, blade up."""
    top = (x + math.sin(lean) * math.cos(yaw) * L, y + math.sin(lean) * math.sin(yaw) * L, L * math.cos(lean))
    p.limb((x, y, 0), top, .02, .02, seg=5, colour=C["plank"])
    p.box((.2, .025, .24), loc=(top[0], top[1], top[2] + .1), rot=(0, lean, yaw), colour=C["plank"], bevel=.008)


def billets(p, x, y, L=.5, rows=2, yaw=0.0, seed=0):
    """A small stack of split firewood (not the firewood good's pile: logs lie crosswise in a neat block)."""
    c, s = math.cos(yaw), math.sin(yaw)
    for k in range(rows):
        n = 4 - k
        for i in range(n):
            u = (i - (n - 1) / 2) * .11
            px, py = x + c * u, y + s * u
            p.cyl(.05, .05, L, loc=(px, py, .05 + k * .09), rot=(math.pi / 2, 0, yaw), seg=6,
                  colour=lambda co, nn: C["log_end"] if abs(nn.z) < .3 and abs(nn.x * s - nn.y * c) < .3 else
                  mix(C["bark"], C["bark_dark"], .4 * ((i + k + seed) % 2)))


def basket(p, x, y, r=.13, h=.12, z0=0.0, fill=None):
    """A round wicker basket (thatch-coloured), optional dome of contents."""
    p.cyl(r, r * .82, h, loc=(x, y, z0 + h / 2), seg=8,
          colour=lambda co, n: mix(C["thatch_dark"], C["thatch"], .4 + .4 * ((int(co.z * 60)) % 2)))
    if fill:
        p.sphere(r * .92, loc=(x, y, z0 + h - .01), scale=(1, 1, .45), u=8, vv=4, colour=fill)


def bucket(p, x, y, r=.08, h=.14):
    p.cyl(r, r * .85, h, loc=(x, y, h / 2), seg=8,
          colour=lambda co, n: C["iron"] if abs(co.z - h * .75) < .02 else C["plank_dark"])


# ---------------------------------------------------------------- bakery
def small_oven(a, x, y, r=.46, base="stone"):
    """A second bread oven: a smaller twin of the bakery's dome oven on a base, mouth to the front.
    Base 1, dome 3, flue 4.5. Returns (mouth y, flue top)."""
    p = a.p
    zb = .48
    p.stage = 1
    if base == "brick":
        p.box((r * 2 + .26, r * 2 + .16, zb), loc=(x, y, zb / 2), bevel=.03,
              colour=lambda co, n: EF.brick_col(co, n, soot_lo=99))
    elif base == "plaster":
        p.box((r * 2 + .26, r * 2 + .16, zb), loc=(x, y, zb / 2), bevel=.04,
              colour=lambda co, n: mix(C["plaster_shade"], C["plaster"], .3 + .5 * max(0.0, n.z)))
        bw, bd = r * 2 + .3, r * 2 + .2   # a beam frame round the top edge
        for sy in (-1, 1):
            p.box((bw, .07, .07), loc=(x, y + sy * (bd / 2 - .035), zb - .03), colour=C["beam"], bevel=.01)
        for sx in (-1, 1):
            p.box((.07, bd, .07), loc=(x + sx * (bw / 2 - .035), y, zb - .03), colour=C["beam"], bevel=.01)
    else:
        p.box((r * 2 + .26, r * 2 + .16, zb), loc=(x, y, zb / 2), colour=FD.stone_col, bevel=.04)
    p.stage = 3

    def dome(co, n):
        c = mix(mix(C["clay"], C["plaster"], .5), C["clay"], .3 * smooth(.95, .6, co.z) +
                .25 * noise.noise(co * 5 + kit.NOISE_OFS))
        sooted = smooth(.22, 0.0, abs(co.x - x)) * smooth(y - r * .3, y - r, co.y) * smooth(.7, 1.0, co.z)
        return mix(c, SOOT, .7 * sooted)
    p.sphere(r, loc=(x, y + .02, zb), scale=(1, 1, .82), u=12, vv=7, colour=dome, ao=.15)
    my = y - r * .92
    p.box((.4, .18, .34), loc=(x, my, zb + .17), colour=dome, bevel=.035)
    p.box((.32, .05, .07), loc=(x, my - .09, zb + .36), colour=SOOT)
    a.fire.box((.22, .05, .18), loc=(x, my - .08, zb + .15), colour=C["fire"])          # live fire (_FIRE)
    p.box((.44, .24, .05), loc=(x, my - .18, zb + .02), colour=C["stone"], bevel=.012)   # landing slab
    p.stage = 4.5
    fx, fy, fz = x + r * .25, y + r * .35, zb + r * .82 * .8 + .2
    p.cyl(.09, .08, .4, loc=(fx, fy, fz), seg=8, colour=FD.sooty(C["clay_wet"], fz - .1, fz + .2, .75))
    return my, (fx, fy, fz + .2)


def proofing_shelves(p, x, y, w, levels=(.32, .64), seed=0):
    """Two shelves of round proofing baskets with pale risen dough, on a plank rack against a back wall."""
    for sx in (-1, 1):
        p.box((.05, .3, levels[-1] + .1), loc=(x + sx * w / 2, y, (levels[-1] + .1) / 2), colour=C["plank_dark"], wobble=0)
    dough = lambda co, n: mix(C["flour"], C["sack"], .25 + .3 * noise.noise(co * 9))
    for k, z in enumerate(levels):
        p.box((w + .06, .32, .035), loc=(x, y, z), colour=C["plank"], bevel=.006, wobble=0)
        n = max(3, int(w / .21))
        for i in range(n):
            if (i * 3 + k + seed) % 5 == 4:
                continue    # a gap where a basket is out on the bench
            bx = x - w / 2 + (i + .5) * w / n
            basket(p, bx, y - .02, r=.085, h=.08, z0=z + .02, fill=dough)


def dough_trough(p, x, y, L=.7, cloth=True):
    """A kneading trough on trestles, a linen cloth over the rising dough."""
    for k in (-1, 1):
        p.box((.05, .28, .4), loc=(x + k * L * .35, y, .2), colour=C["plank_dark"], wobble=0)
    p.box((L, .32, .16), loc=(x, y, .48), colour=C["plank"], bevel=.012)
    if cloth:
        p.box((L * .9, .34, .04), loc=(x, y, .58), rot=(0, .03, 0), colour=mix(C["wool"], C["plaster_shade"], .3),
              bevel=.015, smooth_shade=True)
        p.box((L * .25, .02, .14), loc=(x + L * .3, y - .18, .52), colour=mix(C["wool"], C["plaster_shade"], .3),
              wobble=.005)


# ---------------------------------------------------------------- brewery
def copper(co, n):
    return FD.copper(co, n)


def small_kettle(a, x, y, r=.36, h=.36, z_fire=.3):
    """A second brew copper on a round stone firebox with a glowing stoke hole at the front.
    Firebox 1, copper 3, lid 4, swan neck 4.5. Returns (fire mouth y, steam point)."""
    p = a.p
    p.stage = 1
    p.cyl(r + .12, r + .15, z_fire, loc=(x, y, z_fire / 2), seg=12, colour=FD.stone_col, smooth_shade=False, bevel=.02)
    p.stage = 3
    p.box((.24, .1, .16), loc=(x, y - r - .1, .12), colour=SOOT, wobble=0)
    a.fire.box((.17, .05, .11), loc=(x, y - r - .15, .11), colour=lambda co, n: mix(C["ember"], C["fire"], smooth(.06, .16, co.z)),
               wobble=0)
    p.cyl(r, r * .92, h, loc=(x, y, z_fire + h / 2), seg=14, colour=copper, smooth_shade=True)
    p.cyl(r + .025, r + .025, .04, loc=(x, y, z_fire + h), seg=14, colour=C["copper_dark"])
    p.stage = 4
    p.sphere(r * .97, loc=(x, y, z_fire + h), scale=(1, 1, .5), u=14, vv=6, colour=copper)
    p.stage = 4.5
    zt = z_fire + h + r * .45
    p.cyl(.06, .09, .26, loc=(x, y, zt + .1), seg=8, colour=copper)
    p.limb((x, y, zt + .22), (x + .05, y + r + .05, zt + .3), .045, .045, seg=6, colour=copper)   # pipe to the back
    p.limb((x + .05, y + r + .05, zt + .3), (x + .05, y + r + .1, .2), .045, .045, seg=6, colour=copper)
    return y - r - .15, (x, y, zt + .25)


def mash_tun(p, x, y, r=.52, h=.5, lid=True, seed=0):
    """A wide, low brewing tub of staves with iron hoops, a mash rake standing in it and a tap at the front.
    Base 1, staves 3, hoops 4, rake 5."""
    s0 = p.stage
    p.stage = 1
    p.cyl(r + .1, r + .12, .12, loc=(x, y, .06), seg=12, colour=FD.stone_col, smooth_shade=False, bevel=.02)
    p.stage = 3
    p.cyl(r, r * .93, h, loc=(x, y, .12 + h / 2), seg=16,
          colour=lambda co, n: mix(C["plank_dark"], C["beam"], .3 + .3 * noise.noise(co * 7)) if (int(math.atan2(co.y - y, co.x - x) * 16 / math.pi) % 2) else
          mix(C["plank_dark"], C["plank"], .3 + .2 * noise.noise(co * 7)))
    p.cyl(r * .9, r * .9, .02, loc=(x, y, .12 + h - .05), seg=14,
          colour=lambda co, n: mix(C["grain"], C["sack_tie"], .45 + .3 * noise.noise(co * 8)), smooth_shade=False)
    p.stage = 4
    for t in (.18, .55, .9):
        p.cyl(r * (1 - .07 * t) + .018, r * (1 - .07 * t) + .018, .04, loc=(x, y, .12 + h * t), seg=16, colour=C["iron"])
    p.stage = 5
    if lid:   # half lid on the back
        p.box((r * 1.8, r * .8, .04), loc=(x, y + r * .48, .12 + h + .02), colour=C["plank"], bevel=.01)
    p.limb((x - .12, y - .05, .2), (x - .3, y - .2, 1.15), .022, .02, seg=5, colour=C["plank"])     # mash rake handle
    p.box((.2, .03, .12), loc=(x - .1, y - .03, .3 + h * .3), rot=(.2, 0, .3), colour=C["plank_dark"], wobble=0)
    # tap and a little underback trough in front
    p.cyl(.03, .03, .14, loc=(x, y - r - .05, .2), rot=(math.pi / 2, 0, 0), seg=6, colour=C["copper_dark"])
    p.box((.32, .2, .1), loc=(x, y - r - .2, .05), colour=C["plank_dark"], bevel=.01)
    p.box((.26, .14, .015), loc=(x, y - r - .2, .095), colour=C["beer"], wobble=0)
    p.stage = s0


# ---------------------------------------------------------------- charcoal burner
def small_clamp(a, x, y, R=.5, H=.48, seed=0, vents=5):
    """A second, smaller smouldering clamp with a tight charred floor (fits the extension envelope).
    Floor 1, log stack 2, straw 3, earth cover 4..4.6, vents 4.8, embers 5. Returns the crown point."""
    p = a.p
    s0 = p.stage
    p.stage = 1
    p.cyl(R + .16, R + .2, .04, loc=(x, y, .02), seg=14, smooth_shade=True,
          colour=lambda co, n: mix(SOOT, C["dirt_dark"], .3 + .5 * noise.noise(co * 3 + kit.NOISE_OFS)))
    p.stage = 2
    p.limb((x, y, 0), (x, y, H + .2), .04, .035, seg=6, colour=C["bark_dark"])
    for ring, (rr, hh, nn) in enumerate(((R * .82, H * .55, 9), (R * .45, H * .85, 6))):
        for i in range(nn):
            th = i * 2 * math.pi / nn + ring * .3
            p.limb((x + math.cos(th) * rr, y + math.sin(th) * rr, 0),
                   (x + math.cos(th) * rr * .75, y + math.sin(th) * rr * .75, hh), .055, .05, seg=5, colour=C["bark"])
    p.stage = 3
    EF.dome(p, R * .96, (x, y, 0), (1, 1, H / R * .96), C["thatch_dark"], u=12, vv=8)

    def cover(co, n):
        z = co.z / H
        nn = noise.noise(co * 2.4 + Vector((seed * 1.3, 0, 0)) + kit.NOISE_OFS)
        turf = mix(C["grass_dark"], C["moss"], .5 + .4 * nn)
        soil = mix(C["dirt_dark"], SOOT, .35 + .35 * nn)
        c = mix(turf, soil, smooth(.15, .55, z + .25 * nn))
        return mix(c, SOOT, .55 * smooth(.6, 1.0, z) * (.6 + .4 * nn))
    for k in range(3):
        p.stage = 4 + .3 * k
        EF.dome(p, R, (x, y, 0), (1, 1, H / R * (.45 + .55 * (k + 1) / 3)), cover, u=14, vv=8)
    p.stage = 4.8
    for i in range(vents):
        th = i * 2 * math.pi / vents + seed * .7
        rr = R * .55
        zz = H * math.sqrt(max(0.0, 1 - (rr / R) ** 2)) - .02
        p.cyl(.05, .04, .07, loc=(x + math.cos(th) * rr, y + math.sin(th) * rr, zz),
              rot=(-math.sin(th) * .7, math.cos(th) * .7, 0), seg=6, colour=SOOT, smooth_shade=False)
    p.cyl(.07, .06, .05, loc=(x, y, H - .01), seg=8, colour=SOOT, smooth_shade=False)
    p.stage = 5
    for i, th in enumerate((-2.0, -1.5, -1.0)):
        th += seed * .12
        a.fire(.5).sphere(.06, loc=(x + math.cos(th) * (R - .03), y + math.sin(th) * (R - .03), .04),
                          scale=(1.6, 1.0, .45), u=6, vv=3, colour=mix(C["ember"], C["fire"], .5 * (i % 2)))
    p.stage = s0
    return (x, y, H + .05)


def turf_sod(p, x, y, z, yaw=0.0, s=1.0, seed=0):
    """One cut turf sod: a flat earth slab with a grass top."""
    nn = noise.noise(Vector((x * 7.1, y * 5.3, z * 3.0 + seed)))

    def col(co, n):
        if n.z > .6:
            return mix(C["grass_dark"], C["moss"], .35 + .3 * nn)
        return mix(C["dirt_dark"], C["dirt"], .3 + .3 * noise.noise(co * 9))
    p.box((.3 * s, .2 * s, .08), loc=(x, y, z + .04), rot=(0, 0, yaw), colour=col, bevel=.015, wobble=.01)


def turf_stack(p, x, y, cols=3, rows=2, layers=3, seed=0):
    """Cut sods stacked grass-up in a neat block on a low board, cross-laid layer by layer.
    Layers go on at 4, 4.5, 5."""
    s0 = p.stage
    for k in range(layers):
        p.stage = min(5.0, 4 + .5 * k)
        n_c, n_r = (cols, rows) if k % 2 == 0 else (rows + (1 if k == layers - 1 else 0), cols - 1)
        sx, sy = (.31, .21) if k % 2 == 0 else (.21, .31)
        if k == layers - 1:
            n_c, n_r = max(1, cols - 1), rows
            sx, sy = .31, .21
        for i in range(n_c):
            for j in range(n_r):
                ox = (i - (n_c - 1) / 2) * sx
                oy = (j - (n_r - 1) / 2) * sy
                turf_sod(p, x + ox, y + oy, .06 + k * .085, yaw=0 if k % 2 == 0 else math.pi / 2 if k != layers - 1 else 0,
                         s=.98, seed=seed + i + j * 3 + k * 7)
    p.stage = s0


def hurdle(p, x0, x1, y, h=.75, bow=.08, stage_posts=2, stage_weave=3):
    """A woven wattle hurdle (windbreak screen) along x, bowed backwards a little."""
    s0 = p.stage
    n = max(3, int((x1 - x0) / .25) + 1)
    p.stage = stage_posts
    for i in range(n):
        t = i / (n - 1)
        xx = x0 + (x1 - x0) * t
        yy = y + bow * math.sin(math.pi * t)
        p.limb((xx, yy, 0), (xx, yy + .02, h + .05), .02, .016, seg=4, colour=C["bark_dark"])
    p.stage = stage_weave
    rows = int(h / .09)
    for k in range(rows):
        z = .08 + k * (h - .1) / rows
        for i in range(n - 1):
            ta, tb = i / (n - 1), (i + 1) / (n - 1)
            off = .02 if (i + k) % 2 else -.02
            a_ = (x0 + (x1 - x0) * ta, y + bow * math.sin(math.pi * ta) + off, z)
            b_ = (x0 + (x1 - x0) * tb, y + bow * math.sin(math.pi * tb) - off, z)
            p.limb(a_, b_, .02, .02, seg=4, colour=mix(C["bark"], C["thatch_dark"], .35 + .3 * ((k + i) % 2)))
    p.stage = s0


# ---------------------------------------------------------------- kiln
def small_bottle_kiln(a, x, y, r=.46, h=1.18, neck=.16):
    """A second, smaller brick bottle kiln with a firebox porch on the front.
    Footing 1, body 2..3 + firebox 3, neck 4..4.8, rim 4.9, hoops 5. Returns (mouth y, neck top)."""
    p = a.p
    zb = .12
    p.stage = 1
    p.cyl(r + .1, r + .12, zb, loc=(x, y, zb / 2), seg=14, smooth_shade=False,
          colour=lambda co, n: mix(C["stone_dark"], C["stone"], .4 + .6 * max(0, n.z)))
    z1, z2 = zb + .2, zb + .5
    p.stage = 2
    p.cyl(r, r * .99, z1 - zb, loc=(x, y, (zb + z1) / 2), seg=14, colour=EF.brick_col, smooth_shade=True)
    p.stage = 3
    p.cyl(r * .99, r * .96, z2 - z1, loc=(x, y, (z1 + z2) / 2), seg=14, colour=EF.brick_col, smooth_shade=True)
    fy = y - r + .04
    hood = lambda co, n: EF.brick_col(co, n, soot_lo=.25, soot_hi=.7)
    p.box((.44, .3, .5), loc=(x, fy - .08, zb + .24), colour=hood, bevel=.03)
    p.box((.5, .34, .06), loc=(x, fy - .08, zb + .51), colour=C["stone_dark"], bevel=.02)
    p.box((.24, .04, .24), loc=(x, fy - .23, zb + .15), colour=SOOT, wobble=0)
    a.fire.box((.18, .04, .16), loc=(x, fy - .25, zb + .11), wobble=0,
               colour=lambda co, n: mix(C["fire"], C["ember"], smooth(zb + .03, zb + .22, co.z)))
    n = 5
    for i in range(n):
        p.stage = 4 + .8 * i / n
        t0, t1 = i / n, (i + 1) / n
        ra = neck + (r * .96 - neck) * (1 - t0) ** 1.6
        rb = neck + (r * .96 - neck) * (1 - t1) ** 1.6
        za, zc = z2 + (h - z2) * t0, z2 + (h - z2) * t1
        p.cyl(ra, rb, zc - za + .01, loc=(x, y, (za + zc) / 2), seg=14, smooth_shade=True,
              colour=lambda co, n_: EF.brick_col(co, n_, soot_lo=h * .7, soot_hi=h + .05))
    p.stage = 4.9
    p.cyl(neck + .05, neck + .04, .08, loc=(x, y, h + .03), seg=12, smooth_shade=False,
          colour=lambda co, n_: mix(C["stone_dark"], SOOT, .55))
    p.cyl(neck - .03, neck - .03, .02, loc=(x, y, h + .07), seg=10, colour=SOOT)
    p.stage = 5
    for zh, rr in ((z1 - .03, r * .99), (z2 - .06, r * .965)):
        p.cyl(rr + .02, rr + .02, .04, loc=(x, y, zh), seg=14, colour=C["iron"], smooth_shade=True)
    return fy - .25, (x, y, h + .08)


def clay_press(p, x, y, seed=0, move=0):
    """A screw brick press: two heavy posts and a head beam over a bed with a mould box of pale clay,
    the press block on a screw with a cross bar (the bar and block pump up and down: move)."""
    s0 = p.stage
    p.stage = 1
    p.box((.78, .5, .32), loc=(x, y, .16), colour=wood, bevel=.02)                 # bed
    p.stage = 2
    for sx in (-1, 1):
        p.box((.12, .14, 1.05), loc=(x + sx * .33, y, .525), colour=C["beam"], bevel=.015)
    p.box((.86, .18, .14), loc=(x, y, 1.0), colour=C["beam"], bevel=.015)          # head beam
    p.stage = 3
    p.box((.4, .34, .1), loc=(x, y, .37), colour=C["plank_dark"], bevel=.01)        # mould box
    p.box((.34, .28, .02), loc=(x, y, .42), colour=mix(C["clay"], C["plaster"], .3), wobble=0)
    p.cyl(.03, .03, .55, loc=(x, y, .78), seg=6, colour=C["iron"])                 # fixed screw sleeve top
    p.stage = 5
    m0, p.move = p.move, move
    p.box((.36, .3, .09), loc=(x, y, .55), colour=C["plank"], bevel=.01)            # press block
    p.cyl(.025, .025, .38, loc=(x, y, .76), seg=6, colour=C["iron_light"])          # screw
    p.limb((x - .05, y - .42, .86), (x + .05, y + .3, .86), .024, .024, seg=5, colour=C["plank_dark"])   # press bar
    p.move = m0
    p.stage = s0
    return (x, y, .86)


def green_bricks(p, x, y, n=5, rows=2, seed=0):
    """A small stack of pale unfired bricks drying on a board, lattice-laid."""
    p.box((n * .13 + .06, .34, .04), loc=(x, y, .02), colour=C["plank_dark"], wobble=0)
    for k in range(rows):
        for i in range(n):
            dry = ((i * 5 + k * 3 + seed) % 4) / 3
            col = mix(mix(C["clay"], C["plaster"], .25), mix(C["clay"], C["plaster"], .6), dry)
            if k % 2 == 0:
                p.box((.11, .28, .06), loc=(x - n * .065 + (i + .5) * .13, y, .07 + k * .065), colour=col, wobble=0)
            else:
                for v in (-.08, .08):
                    p.box((.12, .11, .06), loc=(x - n * .065 + (i + .5) * .13, y + v, .07 + k * .065), colour=col, wobble=0)


# ---------------------------------------------------------------- smelter
def small_furnace(a, x, y, h=.95, r0=.44, r1=.27, seg=8, seed=0):
    """An additional bloomery furnace: a round tapering stone stack on a plinth, tap hole glowing at the
    front foot, a glowing throat on top and a molten runnel. Plinth 1, stack 2..3, bands 4, rim 4.5,
    runnel 5. Returns (tap point, throat point)."""
    p = a.p
    zb = .16

    def rad(z):
        return r0 + (r1 - r0) * (z - zb) / h

    def stone(co, n):
        k = noise.noise(co * 4 + kit.NOISE_OFS + Vector((seed, 0, 0)))
        course = .5 + .5 * math.sin(co.z * 24 + k)
        c = mix(C["stone_dark"], C["stone"], .3 + .3 * course + .25 * k + .3 * max(0, n.z))
        return mix(c, SOOT, .75 * smooth(zb + h * .55, zb + h, co.z))
    p.stage = 1
    p.box((r0 * 2 + .2, r0 * 2 + .16, zb), loc=(x, y, zb / 2), bevel=.03,
          colour=lambda co, n: mix(C["stone_dark"], C["stone"], .35 + .6 * max(0, n.z)))
    hm = h * .5
    p.stage = 2
    p.cyl(r0, rad(zb + hm), hm, loc=(x, y, zb + hm / 2), seg=seg, colour=stone, smooth_shade=False, bevel=.03)
    p.stage = 3
    p.cyl(rad(zb + hm), r1, h - hm, loc=(x, y, zb + hm + (h - hm) / 2), seg=seg, colour=stone, smooth_shade=False, bevel=.03)
    ty = y - rad(zb + .2) - .02
    p.box((.34, .14, .36), loc=(x, ty + .03, zb + .16), colour=lambda co, n: mix(C["stone_dark"], SOOT, .5), bevel=.02)
    p.box((.4, .17, .08), loc=(x, ty, zb + .36), colour=C["stone_dark"], bevel=.02)
    a.fire.box((.17, .04, .18), loc=(x, ty - .05, zb + .12), wobble=0,
               colour=lambda co, n: mix(C["fire"], C["ember"], smooth(zb + .05, zb + .22, co.z)))
    p.stage = 4
    for zz in (zb + h * .3, zb + h * .72):
        rr = rad(zz) + .02
        p.cyl(rr, rr - .01, .05, loc=(x, y, zz), seg=seg, colour=C["iron"], smooth_shade=False)
    p.stage = 4.5
    zt = zb + h
    p.cyl(r1 + .04, r1 - .01, .1, loc=(x, y, zt + .04), seg=seg, smooth_shade=False,
          colour=lambda co, n: mix(SOOT, C["stone_dark"], .3))
    a.fire.cyl(r1 * .6, r1 * .6, .03, loc=(x, y, zt + .085), seg=8, colour=C["fire"])
    p.stage = 5
    p.box((.14, .34, .05), loc=(x, ty - .24, .03), rot=(-.08, 0, 0), colour=SOOT, wobble=0)
    a.fire(.6).box((.07, .3, .02), loc=(x, ty - .25, .06), rot=(-.08, 0, 0), colour=C["ember"], wobble=0)
    return (x, ty - .05, zb + .12), (x, y, zt + .1)


def ore_basket(p, x, y, seed=0):
    basket(p, x, y, r=.13, h=.15, fill=lambda co, n: mix(C["ore"], C["ore_rust"], .3 + .5 * noise.noise(co * 14 + Vector((seed, 0, 0)))))


# ---------------------------------------------------------------- smoke room
def smoke_room(a, x, y, w=.78, d=.66, hgt=.72, pitch=.32, roof="tile", walls="plank", seed=0):
    """A second smoke room: a narrow soot-blackened plank chamber with a vented ridge cap and its door
    hooked open, hams and fish hanging inside. Plinth 1, frame 2, walls 3, roof 4, vent 4.6, door + hangers 5.
    Returns (smoke point)."""
    p = a.p
    zb = .14
    p.stage = 1
    p.box((w + .14, d + .14, zb), loc=(x, y, zb / 2), colour=stone_col, bevel=.03)
    z0 = zb
    p.stage = 2
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.box((.07, .07, hgt), loc=(x + sx * w / 2, y + sy * d / 2, z0 + hgt / 2), colour=C["beam"], bevel=.01)

    def boards(co, n):
        base = mix(C["plank_dark"], C["beam"], .3 + .4 * noise.noise(Vector((co.x * 9, co.y * 9, co.z * 1.5)) + kit.NOISE_OFS))
        if walls == "daub":
            base = mix(C["plaster_shade"], C["dirt"], .3 + .3 * noise.noise(co * 4))
        streak = .5 + .5 * noise.noise(Vector((co.x * 11, co.y * 11, co.z * .7)) + kit.NOISE_OFS)
        return mix(base, SOOT, min(1.0, .3 + .75 * smooth(z0 + .05, z0 + hgt + .05, co.z) * (.6 + .5 * streak)))
    p.stage = 3
    # walls as four slabs, the front with a doorway (dark inside)
    dw = .36
    p.box((w, .05, hgt), loc=(x, y + d / 2, z0 + hgt / 2), colour=boards, wobble=.01)
    for sx in (-1, 1):
        p.box((.05, d, hgt), loc=(x + sx * w / 2, y, z0 + hgt / 2), colour=boards, wobble=.01)
        p.box(((w - dw) / 2, .05, hgt), loc=(x + sx * (dw / 2 + (w - dw) / 4), y - d / 2, z0 + hgt / 2), colour=boards,
              wobble=.01)
    p.box((dw, .05, hgt - .58), loc=(x, y - d / 2, z0 + .58 + (hgt - .58) / 2), colour=boards, wobble=0)   # lintel
    p.box((dw, .03, .58), loc=(x, y - d / 2 + .1, z0 + .29), colour=SOOT, wobble=0)                         # dark inside
    # gable ends
    for sy in (-1, 1):
        pts = [(x - w / 2, y + sy * (d / 2 - .03), z0 + hgt), (x + w / 2, y + sy * (d / 2 - .03), z0 + hgt),
               (x, y + sy * (d / 2 - .03), z0 + hgt + pitch)]
        p.prism(pts, (0, .05 * sy, 0), boards)
    p.stage = 4
    # gable roof with the ridge along y (gables front/back), split at the ridge for the vent
    lo, hi = roof_cols(roof)
    ang = math.atan2(pitch, w / 2)
    L = (w / 2 + .12) / math.cos(ang)
    for side in (-1, 1):
        cx = x + side * (L / 2 * math.cos(ang) - .02)
        cz = z0 + hgt + pitch - L / 2 * math.sin(ang)
        p.box((L, d + .24, .06), loc=(cx, y, cz + .04), rot=(0, side * ang, 0),
              colour=lambda co, n: mix(mix(lo, hi, .4 + .5 * smooth(z0 + hgt - .1, z0 + hgt + pitch, co.z)), SOOT,
                                       .25 + .5 * smooth(z0 + hgt, z0 + hgt + pitch, co.z)),
              bevel=.012, sag=.015)
    p.stage = 4.6   # vent cap on stubby posts over the ridge gap
    zt = z0 + hgt + pitch
    for sy in (-1, 1):
        p.box((.04, .04, .14), loc=(x, y + sy * (d / 2 - .06), zt + .06), colour=SOOT, wobble=0)
    for side in (-1, 1):
        p.box((.22, d + .1, .04), loc=(x + side * .09, y, zt + .15), rot=(0, side * .35, 0),
              colour=mix(mix(lo, hi, .6), SOOT, .75), bevel=.008)
    p.stage = 5
    # door hooked open to the left, a few fish and a ham hanging inside the doorway
    p.box((.04, dw * .95, .56), loc=(x - dw / 2 - .02, y - d / 2 - dw / 2, z0 + .3), rot=(0, 0, .15), colour=boards, bevel=.008)
    for i, dx in enumerate((-.1, 0, .1)):
        if (i + seed) % 3 == 1:
            FD.hanging_ham(p, x + dx, y - d / 2 + .14, z0 + .55)
        else:
            FD.hanging_fish(p, x + dx, y - d / 2 + .14, z0 + .55)
    return (x, y, zt + .2)


def firebox(a, x, y, w=.32, d=.28, h=.26):
    """A low stone fire pit feeding the smoke room: smouldering chips glowing at the front."""
    p = a.p
    p.box((w, d, h), loc=(x, y, h / 2), colour=lambda co, n: mix(stone_col(co, n), SOOT, .4 * smooth(.05, h, co.z)), bevel=.02)
    p.box((w * .55, .04, h * .45), loc=(x, y - d / 2 - .005, h * .32), colour=SOOT, wobble=0)
    a.fire(.6).box((w * .42, .04, h * .3), loc=(x, y - d / 2 - .02, h * .27), colour=C["ember"], wobble=0)


# ---------------------------------------------------------------- smiths
def small_forge(a, x, y, w=.5, d=.46, h=.46, stone=None, flue_top=1.22):
    """A small forge hearth: a stone block with live coals, a sooty hood and a stubby flue rising to
    flue_top (through the lean-to). Base 1, coals + hood 3, flue 4.5. Returns (coals point, flue top)."""
    p = a.p
    sc = stone or SM.stone_col
    p.stage = 1
    p.box((w, d, h), loc=(x, y, h / 2), colour=sc, bevel=.03)
    p.stage = 3
    p.box((w * .7, d * .6, .04), loc=(x, y - d * .05, h + .01), colour=C["coal"], wobble=0)
    a.fire.sphere(.1, loc=(x, y - d * .05, h + .025), scale=(1.5, 1.1, .45), u=8, vv=4, smooth_shade=True,
                  colour=lambda co, n: mix(C["ember"], C["fire"], smooth(h, h + .05, co.z)))
    ht = h + .34

    def hc(co, n):
        return mix(C["stone_dark"], SOOT, .3 + .55 * smooth(ht - .2, ht + .25, co.z))
    p.prism([(x - w / 2, y - d * .1, ht), (x + w / 2, y - d * .1, ht), (x + w * .2, y + d * .15, ht + .26),
             (x - w * .2, y + d * .15, ht + .26)], (0, d * .38, 0), hc)
    p.stage = 4.5
    fl = flue_top - (ht + .2)
    fx, fy = x, y + d * .3
    p.box((.2, .2, fl), loc=(fx, fy, ht + .2 + fl / 2), bevel=.02,
          colour=lambda co, n: mix(mix(C["stone_dark"], C["stone"], .5), SOOT, .7 * smooth(flue_top - .35, flue_top, co.z)))
    p.box((.27, .27, .05), loc=(fx, fy, flue_top), colour=SOOT, bevel=.01)
    return (x, y - d * .05, h + .03), (fx, fy, flue_top + .06)


def sword(p, x, y, z_top, L=.62, yaw=0.0):
    """A blade hung point-down from a peg: iron_light blade, crossguard, leather grip, pommel."""
    c, s = math.cos(yaw), math.sin(yaw)
    p.box((.05, .015, L * .72), loc=(x, y, z_top - .14 - L * .36), rot=(0, 0, yaw), colour=C["iron_light"], wobble=0)
    p.cyl(.025, .0, .06, loc=(x, y, z_top - .14 - L * .72 - .03), rot=(math.pi, 0, yaw), seg=4, colour=C["iron_light"],
          smooth_shade=False)
    p.box((.15, .03, .025), loc=(x, y, z_top - .13), rot=(0, 0, yaw), colour=C["iron"], wobble=0)
    p.cyl(.017, .017, .1, loc=(x, y, z_top - .07), seg=5, colour=C["leather"])
    p.sphere(.025, loc=(x, y, z_top - .01), u=6, vv=4, colour=C["iron"])


def blade_rack(p, x, y, L=.62, z=.42, h=.62, facing=-1, seed=0, shield=True):
    """The weaponsmith's wall board: blades, a spearhead on a short shaft, maybe a shield."""
    s = facing
    p.box((L, .04, h), loc=(x, y + s * .03, z + h / 2), colour=mix(C["beam"], C["plank_dark"], .4), bevel=.01)
    n = 3
    for i in range(n):
        tx = x - L / 2 + (i + .5) * L / n
        if shield and i == 1 + (seed % 2):
            SM.shield(p, tx, y + s * .09, z + h * .52, r=.13)
            continue
        if (i + seed) % 3 == 2:   # a spear on two pegs, leaning in the board
            p.limb((tx, y + s * .08, z + .04), (tx, y + s * .08, z + h + .1), .013, .012, seg=4, colour=C["plank"])
            p.cyl(.025, .0, .12, loc=(tx, y + s * .08, z + h + .16), seg=4, colour=C["iron_light"], smooth_shade=False)
        else:
            sword(p, tx, y + s * .07, z + h - .05, L=.55)


def tong_rack(p, x, y, L=1.0, kind="tool", seed=0):
    """A free-standing smith's rack under a narrow plank hood: tongs of several jaws hanging from a rail,
    hammers on a lower rail, swage and fuller tops on a shelf. kind tool | weapon changes the wood and
    puts the extra bits (mandrel cone vs grinding wheel) beside it. Posts 2, rails 3, hood 4, tools 5."""
    s0 = p.stage
    wood_c = C["beam"] if kind == "tool" else mul(C["bark_dark"], .9)
    p.stage = 2
    for sx in (-1, 1):
        p.box((.08, .08, 1.08), loc=(x + sx * L / 2, y, .54), colour=wood_c, bevel=.012)
        p.box((.08, .34, .06), loc=(x + sx * L / 2, y, .05), colour=wood_c, bevel=.01)       # feet
    p.stage = 3
    p.box((L + .1, .06, .06), loc=(x, y, .98), colour=wood_c, bevel=.01)                    # top rail
    p.box((L + .06, .05, .05), loc=(x, y - .02, .62), colour=wood_c, bevel=.01)             # hammer rail
    p.box((L, .26, .04), loc=(x, y + .02, .3), colour=C["plank"] if kind == "tool" else C["plank_dark"], bevel=.008)  # shelf
    p.stage = 4
    p.box((L + .26, .44, .04), loc=(x, y - .02, 1.12), rot=(-.18, 0, 0), colour=C["plank_dark"], bevel=.01)   # hood
    p.stage = 5
    # tongs: pairs of long iron reins with different jaws, hanging from the top rail
    nt = 5
    for i in range(nt):
        tx = x - L / 2 + .1 + i * (L - .2) / (nt - 1)
        ty = y - .05
        jaw = (i + seed) % 3
        for k in (-1, 1):
            p.limb((tx + k * .012, ty, .97), (tx + k * (.02 + .01 * jaw), ty, .7), .009, .008, seg=4, colour=C["iron"])
        if jaw == 0:      # flat jaws
            p.box((.05, .02, .08), loc=(tx, ty, .67), colour=C["iron"], wobble=0)
        elif jaw == 1:    # round (bolt) jaws
            p.sphere(.03, loc=(tx, ty, .68), scale=(1.4, .7, 1), u=6, vv=4, colour=C["iron"])
        else:             # pick-up tongs, crossed tips
            p.limb((tx - .03, ty, .7), (tx + .03, ty, .64), .008, .008, seg=4, colour=C["iron"])
            p.limb((tx + .03, ty, .7), (tx - .03, ty, .64), .008, .008, seg=4, colour=C["iron"])
    # hammers on the lower rail, heads down, from big to small
    for i, sz in enumerate((1.25, 1.0, .8, .65)):
        hx = x - L / 2 + .14 + i * (L - .28) / 3
        hy = y - .07
        p.limb((hx, hy, .64), (hx, hy, .4), .012, .012, seg=4, colour=C["plank"])
        p.box((.12 * sz, .045 * sz, .05 * sz), loc=(hx, hy, .38), colour=C["iron_light"] if kind == "tool" else C["iron_bar"],
              wobble=0)
    # on the shelf: swage and fuller tops (short iron blocks with handles)
    for i in range(3):
        sx_ = x - L * .3 + i * L * .3
        p.box((.1, .1, .07), loc=(sx_, y + .04, .355), colour=C["iron"], bevel=.01)
        p.limb((sx_, y + .04, .36), (sx_ + .1, y - .1, .38), .009, .009, seg=4, colour=C["plank_dark"])
    p.stage = s0


def swage_block(p, x, y, seed=0):
    """A swage block: a heavy square iron block full of holes and grooves, on a stump."""
    p.cyl(.15, .17, .3, loc=(x, y, .15), seg=8, smooth_shade=False,
          colour=lambda co, n: C["log_end"] if n.z > .9 else C["bark_dark"])
    p.box((.26, .26, .14), loc=(x, y, .37), colour=lambda co, n: mix(C["iron"], C["iron_light"], .4 * max(0.0, n.z) ** 4),
          bevel=.012)
    for i in range(3):   # dark grooves and holes on the top
        p.box((.2, .02, .015), loc=(x, y - .07 + i * .07, .445), colour=SOOT, wobble=0)
    for sx in (-1, 1):
        p.box((.03, .1, .07), loc=(x + sx * .135, y, .37), colour=SOOT, wobble=0)


def mandrel(p, x, y):
    """A cone mandrel standing on its own stump: for bending rings and hoops (toolsmith)."""
    p.cyl(.12, .13, .22, loc=(x, y, .11), seg=8, smooth_shade=False,
          colour=lambda co, n: C["log_end"] if n.z > .9 else C["bark_dark"])
    p.cyl(.1, .02, .5, loc=(x, y, .47), seg=8, colour=lambda co, n: mix(C["iron"], C["iron_light"], .3 * max(0.0, n.x)))


def grindstone(p, x, y, yaw=0.0):
    """A grinding wheel on a little trestle with a crank: the weaponsmith sharpens blades here."""
    c, s = math.cos(yaw), math.sin(yaw)
    for k in (-1, 1):
        px, py = x + c * k * .12, y + s * k * .12
        p.box((.05, .05, .42), loc=(px, py, .21), rot=(0, 0, yaw), colour=C["beam"], wobble=0)
    p.cyl(.2, .2, .07, loc=(x, y, .45), rot=(0, math.pi / 2, yaw), seg=12, colour=lambda co, n: mix(C["stone"], C["sand"], .4),
          smooth_shade=False)
    p.limb((x - c * .15, y - s * .15, .45), (x + c * .2, y + s * .2, .45), .015, .015, seg=4, colour=C["iron"])
    p.limb((x + c * .2, y + s * .2, .45), (x + c * .2, y + s * .2 - .02, .32), .012, .012, seg=4, colour=C["iron"])
    p.box((.24, .14, .08), loc=(x, y - .04, .1), colour=C["plank_dark"], wobble=0)   # water trough under it


# ---------------------------------------------------------------- the smiths' second anvil
def second_anvil(a, roof, kind="tool", seed=0):
    """Toolsmith / weaponsmith "Second anvil": a pent roof on four posts over a small forge (coals glowing,
    flue through the roof) and an anvil on a stump in front of it, with a quench tub; beside the roof a
    rack board on two posts, facing the front: tools for the toolsmith, blades and a shield for the
    weaponsmith (the rack is what tells the two apart)."""
    p, r = a.p, a.rng
    weapon = kind == "weapon"
    xs, ys = (-.7, .18), (-.4, .42)
    wood_c = mul(C["bark_dark"], .95) if weapon else None
    pad(p, 1.45, 1.2, colour=(lambda co, n: SM.dark_stone(co, n)) if weapon else None)
    if weapon:   # squat dark stone footings under the posts
        s0, p.stage = p.stage, 1
        for x in xs:
            for y in ys:
                p.box((.16, .16, .14), loc=(x, y, .07), colour=SM.dark_stone, bevel=.02)
        p.stage = s0
    posts(p, xs, ys, .9, 1.14, colour=wood_c)
    pent_roof(p, xs[0], xs[1], ys[0], ys[1], 1.16, .92, roof, oh=.1)
    p.stage = 3   # low back wall
    p.box((xs[1] - xs[0], .05, .34), loc=((xs[0] + xs[1]) / 2, ys[1] + .02, .17),
          colour=SM.dark_stone if weapon else SM.stone_col, bevel=.01)
    fx = -.4
    coals, flue = small_forge(a, fx, .17, w=.5, d=.42, h=.44, stone=SM.dark_stone if weapon else None, flue_top=1.24)
    a.socket("glow_0", (fx, -.18, 0))
    a.socket("smoke_0", flue)
    p.stage = 5
    top = SM.anvil(p, -.02, -.2, yaw=.25 if not weapon else -.2, s=.85)
    a.socket("spark_0", (-.02, -.2, top))
    SM.quench_tub(p, -.58, -.3, r=.13, h=.2)
    SM.tongs(p, -.25, -.42, .02, yaw=-.4)
    # the rack beside the roof, on two posts, with a little plank cap
    rx, ry, L = .48, .2, .44
    p.stage = 2
    for sx in (-1, 1):
        p.box((.07, .07, .98), loc=(rx + sx * (L / 2 + .02), ry + .03, .49), colour=wood_c or C["beam"], bevel=.01)
    p.stage = 4
    p.box((L + .2, .22, .04), loc=(rx, ry + .01, 1.0), rot=(-.25, 0, 0), colour=C["plank_dark"], bevel=.008)
    p.stage = 5
    if weapon:
        blade_rack(p, rx, ry, L=L, z=.28, h=.66, facing=-1, seed=seed, shield=True)
    else:
        SM.tool_rack(p, rx, ry, facing=-1, L=L, z=.28, h=.66, seed=seed)
    a.socket("work_0", (.25, -.35, 0), yaw=math.pi * 1.25)   # the second smith stands beside the anvil


def anvil_tools(a, kind="tool", seed=0):
    """Toolsmith / weaponsmith "Additional anvil tools": a hooded rack of tongs, hammers and swages, a
    swage block on a stump in front; a cone mandrel (toolsmith) or a grindstone (weaponsmith) beside it."""
    p = a.p
    weapon = kind == "weapon"
    pad(p, 1.4, 1.15, colour=(lambda co, n: SM.dark_stone(co, n)) if weapon else None)
    tong_rack(p, -.05, .22, L=1.0, kind=kind, seed=seed)
    p.stage = 5
    swage_block(p, -.3, -.3, seed=seed)
    if weapon:
        grindstone(p, .38, -.28, yaw=.3)
    else:
        mandrel(p, .4, -.3)


# ---------------------------------------------------------------- bellows
def pear_bellows(p, x, y, L=.95, W=.62, z0=.42, open_=.26, move=0):
    """A big leather forge bellows lying on a trestle: two pear-shaped boards, the fat leather bag between
    them with its folds, an iron nozzle pointing +x and a long handle at the back end. The top board, the
    bag and the handle pump while working (move). Trestle 2, bottom board 3, the rest 5."""
    s0 = p.stage
    n = 12
    def outline(z):
        pts = []
        for i in range(n):
            t = 2 * math.pi * i / n
            cx, cy = math.cos(t), math.sin(t)
            # pear: round at -x, tapering to the nozzle at +x
            k = .55 + .45 * (1 - cx) / 2
            pts.append((x - L * .12 + cx * L * .5, y + cy * W * .5 * k, z))
        return pts
    p.stage = 2
    for u, hh in ((-.3, z0 - .02), (.28, z0 - .02)):
        for sy in (-1, 1):
            p.box((.06, .06, hh), loc=(x + u, y + sy * W * .3, hh / 2), colour=C["beam"], wobble=0)
        p.box((.08, W * .75, .05), loc=(x + u, y, z0 - .04), colour=C["beam"], wobble=0)
    p.stage = 3
    p.prism(outline(z0), (0, 0, .04), C["plank_dark"])
    p.stage = 5
    m0, p.move = p.move, move
    # the leather bag bulges out past the boards, fat at the back, pinched at the nozzle
    p.sphere(.5, loc=(x - L * .2, y, z0 + .04 + open_ * .42), scale=(L * .95, W * 1.0, open_ * 1.05), u=12, vv=6,
             colour=lambda co, nn: mix(C["leather"], mul(C["leather"], .7), .5 + .5 * math.sin(co.z * 80)))
    # top board: hinged at the nozzle end, lifted at the back (handle) end
    xn, xb = x + L * .38, x - L * .62
    top = [(px, py, z0 + .05 + open_ * max(0.0, min(1.0, (xn - px) / (xn - xb)))) for px, py, _ in outline(0)]
    p.prism(top, (0, 0, .04), C["plank"])
    p.limb((x - L * .6, y, z0 + open_ + .08), (x - L * .62 - .18, y, z0 + open_ + .32), .025, .022, seg=5,
           colour=C["plank_dark"])   # handle
    p.move = m0
    p.cyl(.06, .03, .3, loc=(x + L * .38 + .1, y, z0 + .06), rot=(0, math.pi / 2, 0), seg=6, colour=C["iron"])   # nozzle
    p.stage = s0
    return (x, y, z0 + open_)
