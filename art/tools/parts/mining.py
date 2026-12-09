"""Shared parts for the mines and the smelter (batch 3, worker J): coal-mine, iron-mine, smelter.

A mine sits on flat ground but reads as "into the mountain": a rock mound at the back with a cut face,
a timbered adit in that face with a lantern, rails running out to a spoil tip, and a shaft with a
winding frame beside it. Everything draws through kit primitives into a Piece, so stage tags,
weathering and the palette rules apply. Positions are kit metres (x right, y back, z up, front = -y).
"""
import math
import random
import kit
from kit import C, mix, mul, smooth
from mathutils import noise, Vector
from parts import nature
from parts.food import SOOT, soot_paint

TAU = 2 * math.pi


# ---------------------------------------------------------------- colours
def rock_col(seed, seam=None):
    """Mountain rock: layered grey like the quarry outcrops, with a coloured seam showing on steep
    faces: "coal" = black bands, "iron" = rusty streaks running down."""
    def col(co, n):
        k = noise.noise(co * 2.4 + Vector((seed, 0, 0)))
        band = .5 + .5 * math.sin(co.z * 11 + k * 1.6)
        c = mix(C["stone_dark"], C["stone"], .12 + .45 * max(0, n.z) + .25 * band + .1 * k)
        steep = smooth(.92, .45, n.z)
        if seam == "coal":
            s = smooth(.2, .5, .5 + .5 * math.sin(co.z * 6.5 + k * 1.4 + 1.0))
            c = mix(c, C["coal"], .97 * s * smooth(.95, .55, n.z))
        elif seam == "iron":
            s = smooth(.0, .4, noise.noise(Vector((co.x * 3.2, co.y * 3.2, co.z * .7)) + Vector((seed, 4, 0))))
            c = mix(c, mix(C["ore_rust"], C["ore"], .4 + .4 * k), .8 * s * steep)
        if n.z > .45:
            c = mix(c, C["moss"], .55 * smooth(.5, .9, n.z + .35 * k))
        return c
    return col


def timber(kind):
    return {"dark": C["beam"], "bark": C["bark"], "plank": C["plank_dark"]}[kind]


# ---------------------------------------------------------------- the mountain
def mountain(p, cx, cy, w, d, h, seed, seam, face_y):
    """A rock mound (w x d footprint, h high) behind the line y = face_y, cut to a near-vertical face
    there so the adit can go in. Side boulders soften the outline. Drawn at the current stage."""
    r = random.Random(seed)
    col = rock_col(seed * 3.7, seam)
    R = max(w, d) / 2
    sc = (w / 2 / R, d / 2 / R, h / R)
    cut = (cy - face_y) / R                       # distance of the face from the centre, as a fraction of R
    face = Vector((0, -1, .28)).normalized()
    nature.blob(p, (cx, cy, 0), R, col, scale=sc, ico=3, jitter=.14, seed=r.randrange(1000),
                chops=[(face, cut * .96)] + nature.rand_chops(r, 3, .62, .85, .25), floor=-.04, smooth_shade=False)
    for sx in (-1, 1):   # shoulders on both sides, lower and a little forward
        bx = cx + sx * (w / 2 - R * .28 + r.uniform(-.05, .1))
        by = cy - d * .12 + r.uniform(-.1, .05)
        rr = R * r.uniform(.42, .5)
        nature.blob(p, (bx, by, 0), rr, col, scale=(1.1, 1, r.uniform(.95, 1.2)), ico=2, jitter=.2,
                    seed=r.randrange(1000), chops=nature.rand_chops(r, 3, .6, .85, .3), floor=-.04, smooth_shade=False)
    # a few loose rocks at the foot
    for i in range(r.randint(2, 4)):
        a = r.uniform(-.4, .4) + (math.pi if r.random() < .5 else 0)
        nature.blob(p, (cx + math.cos(a) * (w / 2 + .05), face_y + r.uniform(-.2, .25), .04), r.uniform(.1, .17), col,
                    scale=(1.2, 1, .7), ico=1, jitter=.15, seed=r.randrange(1000), floor=0.0, smooth_shade=False)


def seam(p, x0, x1, z, face_y, kind, seed):
    """A band of the mined stuff showing in the rock face either side of the adit: flattened lumps
    pressed into the leaning face (black coal, or rusty ore). Drawn at the current stage."""
    r = random.Random(seed)
    n = max(2, int(abs(x1 - x0) / .2))
    for i in range(n):
        x = x0 + (x1 - x0) * (i + r.uniform(.2, .8)) / n
        zz = z + r.uniform(-.06, .06) + (x - x0) * .08
        if kind == "coal":
            col = lambda co, nn: mix(C["coal"], C["soot"], .3 + .3 * max(0, nn.z))
        else:
            col = lambda co, nn: mix(C["ore"], C["ore_rust"], .3 + .6 * max(0, nn.z))
        nature.blob(p, (x, face_y + zz * .29 + .01, zz), r.uniform(.12, .16) * (1.3 if kind == "coal" else 1), col, scale=(1.5, .55, .65), ico=1,
                    jitter=.2, seed=r.randrange(1000), smooth_shade=False)


# ---------------------------------------------------------------- the adit (mine entrance)
def adit(a, x, y, ow, oh, wood, portal="timber", seam_col=None, glow="glow_0"):
    """Timbered adit in a rock face at y (the face), opening facing -y. ow/oh = clear opening.
    Stage 2: posts and cap; 3: lagging, the black mouth; 5: the lantern (a dim live flame, _FIRE, with
    its light pool socket `glow` on the ground below). Returns the lintel height."""
    p = a.p
    s0 = p.stage
    tw = timber(wood)
    b = .14
    # the black mouth, set back into the rock
    p.stage = 3
    p.box((ow + .1, .5, oh + .05), loc=(x, y + .15, oh / 2), colour=lambda co, n: mix(SOOT, C["coal"], .6))
    p.box((ow, .05, oh), loc=(x, y - .12, oh / 2), colour=C["coal"], wobble=0)
    if portal == "stone":    # a dry-stone arch: two jambs and a rough lintel slab
        p.stage = 2
        for sx in (-1, 1):
            for k in range(3):
                p.box((.26, .34, oh / 3 + .02), loc=(x + sx * (ow / 2 + .13), y - .14, oh / 6 + k * oh / 3),
                      rot=(0, 0, .04 * ((k + sx) % 3 - 1)), bevel=.035,
                      colour=lambda co, n, k=k: mix(C["stone_dark"], C["stone"], .35 + .15 * k + .4 * max(0, n.z)))
        p.stage = 3
        p.box((ow + .7, .38, .24), loc=(x, y - .14, oh + .12), bevel=.04,
              colour=lambda co, n: mix(C["stone_dark"], C["stone"], .45 + .5 * max(0, n.z)))
        top = oh + .24
    else:                    # square-set timber: posts, a heavy cap, lagging boards on the sides
        p.stage = 2
        for sx in (-1, 1):
            p.box((b, b, oh + .05), loc=(x + sx * (ow / 2 + b / 2), y - .2, (oh + .05) / 2), rot=(0, sx * .06, 0),
                  colour=tw, bevel=.02)
            p.box((b, b, oh), loc=(x + sx * (ow / 2 + b / 2), y + .12, oh / 2), colour=tw, bevel=.02)
        p.box((ow + .55, .2, .18), loc=(x, y - .2, oh + .12), colour=tw, bevel=.025)      # cap
        p.box((ow + .4, .2, .14), loc=(x, y + .12, oh + .08), colour=mul(tw, .85), bevel=.02)
        p.stage = 3
        for sx in (-1, 1):   # lagging boards between the sets
            for k in range(3):
                p.box((.04, .34, oh / 3 - .02), loc=(x + sx * (ow / 2 + b + .02), y - .04, oh / 6 + k * oh / 3),
                      colour=mix(C["plank_dark"], tw, .3 * k), wobble=0)
        p.box((ow + .2, .34, .04), loc=(x, y - .04, oh + .23), colour=C["plank_dark"], wobble=0)
        top = oh + .21
    # lantern hanging from the lintel, off to one side
    p.stage = 5
    lx = x + ow / 2 - .08
    p.box((.03, .03, .12), loc=(lx, y - .34, top - .1), colour=C["iron"], wobble=0)
    p.box((.13, .13, .03), loc=(lx, y - .34, top - .18), colour=C["iron"], wobble=0)
    a.fire(.4).box((.09, .09, .12), loc=(lx, y - .34, top - .26), colour=C["fire"], wobble=0)
    a.socket(glow, (lx, y - .34, 0))
    p.box((.13, .13, .03), loc=(lx, y - .34, top - .34), colour=C["iron"], wobble=0)
    p.box((.06, .32, .03), loc=(lx, y - .2, top - .04), colour=C["iron"], wobble=0)       # bracket
    p.stage = s0
    return top


def hood(p, x, y, w, depth, z, kind):
    """A little pent roof over the adit, sticking out of the rock. Stage 4.."""
    s0 = p.stage
    p.stage = 4
    if kind == "plank":
        n = 5
        for i in range(n):
            p.stage = 4 + .15 * i
            p.box((w / n * 1.04, depth, .06), loc=(x - w / 2 + w / n * (i + .5), y - depth / 2 + .1, z + .1 + (i % 2) * .015),
                  rot=(-.35, 0, 0), colour=mix(C["plank_dark"], C["plank"], .3 + .5 * ((i * 3) % 4) / 3), bevel=.01)
    else:
        lo, hi = (C["thatch_dark"], C["thatch"]) if kind == "thatch" else (C["roof_tile_dark"], C["roof_tile"])
        p.box((w, depth, .1 if kind == "thatch" else .06), loc=(x, y - depth / 2 + .1, z + .1), rot=(-.35, 0, 0),
              colour=lambda co, n: mix(lo, hi, smooth(z - .3, z + .3, co.z)), bevel=.03, sag=.03)
        p.stage = 4.5
        p.box((w + .06, depth * .55, .07 if kind == "thatch" else .04), loc=(x, y - depth * .5, z + .2),
              rot=(-.25, 0, 0), colour=hi, bevel=.02, wobble=.02)
    p.stage = s0


# ---------------------------------------------------------------- rails, cart, spoil
def rails(p, p0, p1, gauge=.42):
    """Two iron rails on wooden sleepers from p0 to p1 (x, y). Sleepers stage 1, rails stage 3."""
    s0 = p.stage
    a, b = Vector((*p0, 0)), Vector((*p1, 0))
    d = b - a
    L = d.length
    u = d / L
    yaw = math.atan2(u.y, u.x)
    nrm = Vector((-u.y, u.x, 0))
    p.stage = 1
    n = max(3, int(L / .32))
    for i in range(n + 1):
        c = a + u * (L * i / n)
        p.box((.12, gauge + .28, .05), loc=(c.x, c.y, .025), rot=(0, 0, yaw + .04 * ((i * 5) % 3 - 1)),
              colour=mix(C["plank_dark"], C["beam"], .3 * (i % 2)), bevel=.008, wobble=0)
    p.stage = 3
    for s in (-1, 1):
        o = nrm * (s * gauge / 2)
        c = a + d / 2 + o
        p.box((L, .035, .04), loc=(c.x, c.y, .07), rot=(0, 0, yaw), colour=C["iron"], wobble=0)
    p.stage = s0


def mine_cart(p, x, y, yaw, wood, tipped=0.0):
    """A small wooden hund (mine cart) with iron bands and four wheels, sitting on the rails, empty."""
    ca, sa = math.cos(yaw), math.sin(yaw)

    def at(u, v, z):
        return (x + u * ca - v * sa, y + u * sa + v * ca, z)
    tw = timber(wood)
    for u in (-.18, .18):
        for v in (-.21, .21):
            p.cyl(.08, .08, .04, loc=at(u, v, .1), rot=(math.pi / 2, 0, yaw), seg=8, colour=C["iron"], smooth_shade=False)
    p.box((.62, .42, .06), loc=at(0, 0, .17), rot=(0, 0, yaw), colour=tw, bevel=.01)
    # tub: four walls flaring out a little, open top (dark inside)
    for v in (-.22, .22):
        p.box((.66, .04, .3), loc=at(0, v, .34), rot=(math.copysign(.12, v), 0, yaw), colour=C["plank"], bevel=.008)
    for u in (-.32, .32):
        p.box((.04, .44, .3), loc=at(u, 0, .34), rot=(0, -math.copysign(.12, u), yaw), colour=C["plank_dark"], bevel=.008)
    p.box((.6, .4, .02), loc=at(0, 0, .22), rot=(0, 0, yaw), colour=SOOT, wobble=0)
    for z in (.27, .44):   # iron bands
        p.box((.7, .5, .03), loc=at(0, 0, z), rot=(0, 0, yaw), colour=C["iron"], wobble=0)


def spoil_tip(p, x, y, rx, ry, h, kind, seed):
    """Waste rock tipped beside the rails: a broad, low, lumpy heap (not a goods pile). kind "coal":
    black shale; "iron": rusty red-brown. Drawn at the current stage."""
    r = random.Random(seed)

    def col(co, n):
        k = noise.noise(co * 3.2 + Vector((seed, 0, 0)))
        if kind == "coal":
            c = mix(C["coal"], C["stone_dark"], .1 + .25 * k + .15 * max(0, n.z))
        else:
            c = mix(C["ore"], C["ore_rust"], .4 + .5 * k)
            c = mix(c, C["stone_dark"], .25 * smooth(.2, .6, noise.noise(co * 5 + Vector((0, seed, 0)))))
        return mix(c, C["dirt_dark"], .35 * smooth(.12, 0, co.z))
    nature.blob(p, (x, y, -.02), 1.0, col, scale=(rx, ry, h * 1.5), ico=2, jitter=.22, seed=seed, floor=-.03,
                cut=h, smooth_shade=False)
    for i in range(9):   # lumps rolled down the sides
        a = r.uniform(0, TAU)
        dd = r.uniform(.8, 1.05)
        sz = r.uniform(.06, .1)
        p.sphere(sz, loc=(x + math.cos(a) * rx * dd, y + math.sin(a) * ry * dd, sz * .4), scale=(1.2, 1, .7), ico=1,
                 jitter=.15, seed=seed + i, smooth_shade=False, colour=col)


# ---------------------------------------------------------------- shafts and winding gear
def shaft_collar(p, x, y, s, wood):
    """A square timber collar round a shaft, the hole black. Stage 1."""
    s0 = p.stage
    p.stage = 1
    tw = timber(wood)
    p.box((s - .1, s - .1, .04), loc=(x, y, .02), colour=C["coal"], wobble=0)
    for k, (dx, dy, lx, ly) in enumerate(((0, -s / 2, s + .14, .14), (0, s / 2, s + .14, .14),
                                          (-s / 2, 0, .14, s - .14), (s / 2, 0, .14, s - .14))):
        p.box((lx, ly, .16), loc=(x + dx, y + dy, .08), colour=mix(tw, C["bark"], .3 * (k % 2)), bevel=.015)
    p.stage = s0


def headframe(p, x, y, h, wood, seed, drum=None, move=0):
    """Tall winding frame over a shaft: two A-frames, a head sheave wheel at the top (facing the
    camera) and a back-stay strut, with the rope running down into the shaft and across to a winding
    drum at (x, y) = drum. Legs stage 2 (frame), sheave 4.5, rope 5. The silhouette that says "mine".
    move: _MOVE tag for the sheave wheel (turns about kit y). Returns the sheave's hub."""
    s0 = p.stage
    tw = timber(wood)
    p.stage = 2
    for sy in (-1, 1):
        p.limb((x - .45, y + sy * .32, 0), (x, y + sy * .12, h), .06, .05, seg=6, colour=tw)
        p.limb((x + .45, y + sy * .32, 0), (x, y + sy * .12, h), .06, .05, seg=6, colour=tw)
        p.limb((x - .25, y + sy * .23, h * .45), (x + .25, y + sy * .23, h * .45), .035, .035, seg=5, colour=tw)
    p.limb((x, y - .3, h * .35), (x, y + .3, h * .35), .035, .035, seg=5, colour=tw)
    p.box((.16, .38, .14), loc=(x, y, h + .02), colour=tw, bevel=.02)               # head block
    p.limb((x + .05, y, h - .05), (x + 1.0, y + .35, 0), .045, .04, seg=6, colour=tw)  # back stay, against the pull
    p.stage = 4.5
    R = .36
    hz = h + .24
    keep, p.move = p.move, move
    p.cyl(.07, .07, .26, loc=(x, y, hz), rot=(math.pi / 2, 0, 0), seg=8, colour=C["iron"])         # hub
    for i in range(10):    # rim segments
        a0, a1 = TAU * i / 10, TAU * (i + 1) / 10
        p.limb((x + math.cos(a0) * R, y, hz + math.sin(a0) * R), (x + math.cos(a1) * R, y, hz + math.sin(a1) * R),
               .035, .035, seg=4, colour=C["iron"])
    for i in range(3):     # spokes
        a0 = TAU * i / 6 + .3
        p.limb((x - math.cos(a0) * R, y, hz - math.sin(a0) * R), (x + math.cos(a0) * R, y, hz + math.sin(a0) * R),
               .022, .022, seg=4, colour=tw)
    p.move = keep
    p.stage = 5
    p.limb((x + R, y, hz), (x + R, y, .38), .016, .016, seg=4, colour=C["thatch_dark"])   # rope down the shaft
    p.box((.24, .24, .14), loc=(x + R, y, .32), colour=C["plank_dark"], bevel=.01)          # kibble (bucket)
    if drum:
        p.limb((x - R, y, hz), (drum[0], drum[1], .7), .016, .016, seg=4, colour=C["thatch_dark"])  # rope to the drum
    p.stage = s0
    return (x, y, hz)


def winding_drum(p, x, y, yaw, wood, move=0):
    """A horizontal winding drum on two trestles with crank handles. Stage 5. move: _MOVE tag for the
    drum and cranks (they turn about the drum's axis, local x). Returns the hub."""
    ca, sa = math.cos(yaw), math.sin(yaw)

    def at(u, v, z):
        return (x + u * ca - v * sa, y + u * sa + v * ca, z)
    tw = timber(wood)
    for u in (-.4, .4):
        p.limb(at(u, -.18, 0), at(u, 0, .6), .04, .035, seg=5, colour=tw)
        p.limb(at(u, .18, 0), at(u, 0, .6), .04, .035, seg=5, colour=tw)
    keep, p.move = p.move, move
    p.cyl(.15, .15, .7, loc=at(0, 0, .6), rot=(0, math.pi / 2, yaw), seg=10, colour=C["plank_dark"])
    p.cyl(.13, .13, .62, loc=at(0, 0, .6), rot=(0, math.pi / 2, yaw), seg=10, colour=C["thatch_dark"])  # rope turns
    for s in (-1, 1):
        p.limb(at(s * .47, 0, .6), at(s * .47, -.05, .32), .02, .02, seg=4, colour=C["iron"])
        p.limb(at(s * .47, -.05, .32), at(s * .58, -.05, .32), .02, .02, seg=4, colour=C["beam"])
    p.move = keep
    return at(0, 0, .6)


def windlass(p, x, y, wood, move=0):
    """A low hand windlass straddling a shaft: two posts, a roller with a crank, rope and bucket.
    Posts stage 2, roller and rope 5. move: _MOVE tag for the roller and crank (turn about kit x);
    the hanging rope and bucket stay still. Returns the hub."""
    s0 = p.stage
    tw = timber(wood)
    p.stage = 2
    for sx in (-1, 1):
        p.box((.1, .12, .75), loc=(x + sx * .42, y, .38), colour=tw, bevel=.015)
        p.box((.12, .4, .08), loc=(x + sx * .42, y, .04), colour=tw, bevel=.015)
    p.stage = 5
    keep, p.move = p.move, move
    p.cyl(.09, .09, .84, loc=(x, y, .7), rot=(0, math.pi / 2, 0), seg=8, colour=C["plank_dark"])
    p.cyl(.1, .1, .3, loc=(x, y, .7), rot=(0, math.pi / 2, 0), seg=8, colour=C["thatch_dark"])
    p.limb((x + .5, y, .7), (x + .5, y - .25, .55), .02, .02, seg=4, colour=C["iron"])
    p.limb((x + .5, y - .25, .55), (x + .62, y - .25, .55), .02, .02, seg=4, colour=C["beam"])
    p.move = keep
    p.limb((x, y - .08, .65), (x, y - .08, .3), .014, .014, seg=4, colour=C["thatch_dark"])
    p.cyl(.1, .09, .16, loc=(x, y - .08, .24), seg=8, colour=C["plank_dark"])
    p.stage = s0
    return (x, y, .7)


def ore_stamp(p, x, y, wood, move=0):
    """A small hand-driven ore stamp: a frame with three heavy stamps over a stone mortar trough and a
    cam shaft along the top. The stamp stems run up through a guide beam and stick out above the frame
    with iron-banded tops, so from the game camera it reads as three posts that pound, not as a crate.
    Frame 2, the rest 5. move = n: stamps get _MOVE n, n+1, n+2 (pump up), the cam shaft with its cams
    and crank n+3 (spin about kit x). Returns the four hubs (stamps 0..2, cam shaft)."""
    s0 = p.stage
    tw = timber(wood)
    p.stage = 2
    for sx in (-1, 1):
        p.box((.12, .12, 1.75), loc=(x + sx * .45, y, .875), colour=tw, bevel=.015)
        p.limb((x + sx * .45, y - .45, 0), (x + sx * .45, y, .9), .035, .035, seg=5, colour=tw)
    p.box((1.04, .12, .12), loc=(x, y, 1.71), colour=tw, bevel=.015)       # top guide beam
    p.box((1.04, .1, .1), loc=(x, y - .17, 1.05), colour=tw, bevel=.015)   # lower guide, in front of the stems
    p.box((1.04, .1, .1), loc=(x, y + .12, .9), colour=tw, bevel=.015)
    p.stage = 5
    p.box((1.05, .42, .3), loc=(x, y - .05, .15), bevel=.03,
          colour=lambda co, n: mix(C["stone_dark"], C["stone"], .4 + .5 * max(0, n.z)))
    p.box((.85, .28, .04), loc=(x, y - .05, .3), colour=mix(C["ore"], C["ore_rust"], .5), wobble=0)
    keep = p.move
    hubs = []
    for i, sx in enumerate((-.25, 0, .25)):
        p.move = move + i if move else 0
        z = .42                                   # the shoe rests just above the ore in the trough
        p.box((.13, .13, 1.65), loc=(x + sx, y - .05, z + .82), colour=C["plank_dark"], bevel=.015)   # stem
        p.box((.17, .17, .16), loc=(x + sx, y - .05, z), colour=C["iron"], bevel=.012)                # shoe
        p.box((.16, .16, .06), loc=(x + sx, y - .05, z + 1.58), colour=C["iron"], wobble=0)            # band at the top
        p.box((.05, .2, .06), loc=(x + sx, y + .06, z + .78), colour=tw, wobble=0)                    # tappet
        hubs.append((x + sx, y - .05, z + .72))
    p.move = move + 3 if move else 0
    p.cyl(.07, .07, 1.0, loc=(x, y + .2, 1.25), rot=(0, math.pi / 2, 0), seg=8, colour=C["beam"])  # cam shaft
    for i, sx in enumerate((-.25, 0, .25)):   # one cam per stamp, each turned a third further round
        a_ = i * 2.094
        p.box((.06, .2, .07), loc=(x + sx, y + .2 + math.cos(a_) * .08, 1.25 + math.sin(a_) * .08),
              rot=(a_ + math.pi / 2, 0, 0), colour=C["iron"], wobble=0)
    p.limb((x + .55, y + .2, 1.25), (x + .55, y - .1, 1.0), .022, .022, seg=4, colour=C["iron"])  # crank
    p.limb((x + .55, y - .1, 1.0), (x + .68, y - .1, 1.0), .03, .03, seg=4, colour=C["beam"])
    hubs.append((x, y + .2, 1.25))
    p.move = keep
    p.stage = s0
    return hubs


def sorting_bench(p, x, y, yaw, wood, seed):
    """A low bench where ore is picked and sorted: plank top on trestles, a few rusty lumps, a hammer
    and a basket. Stage 5."""
    r = random.Random(seed)
    ca, sa = math.cos(yaw), math.sin(yaw)

    def at(u, v, z):
        return (x + u * ca - v * sa, y + u * sa + v * ca, z)
    tw = timber(wood)
    for u in (-.4, .4):
        p.box((.08, .4, .45), loc=at(u, 0, .22), rot=(0, 0, yaw), colour=tw, bevel=.01)
    p.box((1.0, .5, .06), loc=at(0, 0, .48), rot=(0, 0, yaw), colour=C["plank"], bevel=.01)
    for i in range(5):
        p.sphere(.06, loc=at(r.uniform(-.35, .3), r.uniform(-.15, .15), .55), scale=(1.2, 1, .8), ico=1, jitter=.2,
                 seed=seed + i, smooth_shade=False,
                 colour=lambda co, n: mix(C["ore"], C["ore_rust"], .3 + .5 * max(0, n.z)))
    p.limb(at(.25, -.12, .52), at(.45, -.05, .52), .015, .015, seg=4, colour=C["plank_dark"])
    p.box((.08, .05, .05), loc=at(.25, -.12, .53), rot=(0, 0, yaw), colour=C["iron"], wobble=0)
    p.cyl(.15, .12, .2, loc=at(.7, -.35, .1), seg=8, colour=C["thatch_dark"])            # basket


def pick_and_shovel(p, x, y, lean_to_x=1):
    """A pick and a shovel leaning on something at (x, y). Stage 5."""
    p.limb((x, y, 0), (x + .12 * lean_to_x, y + .05, .75), .02, .02, seg=4, colour=C["plank_dark"])
    p.box((.32, .04, .04), loc=(x + .12 * lean_to_x, y + .05, .76), rot=(0, .2, 0), colour=C["iron"], wobble=0)
    p.limb((x + .18, y, .1), (x + .28 * lean_to_x + .18, y + .05, .8), .02, .02, seg=4, colour=C["plank_dark"])
    p.box((.16, .03, .2), loc=(x + .18, y - .01, .12), rot=(.2, 0, 0), colour=C["iron"], wobble=0)


def site(p, x, y, w, d, seed):
    """Construction site in front of a rock face: stakes and string, pit props and planks waiting,
    a short scaffold of two poles. Every part has a visible range (stage, until)."""
    keep = (p.stage, p.until)
    r = random.Random(seed)

    def tag(s, u):
        p.stage, p.until = s, u
    tag(0, 5)
    pts = [(x - w / 2, y - d / 2), (x + w / 2, y - d / 2), (x + w / 2, y + d / 2), (x - w / 2, y + d / 2)]
    for px, py in pts[:2]:
        p.box((.05, .05, .4), loc=(px, py, .2), colour=C["plank"], wobble=0)
    tag(0, 2)
    p.box((w, .015, .015), loc=(x, y - d / 2, .33), colour=C["snow"], wobble=0)
    for px, _ in pts[:2]:
        p.box((.015, d * .6, .015), loc=(px, y - d * .2, .33), colour=C["snow"], wobble=0)
    tag(2, 5)   # two scaffold poles and a plank against the face
    for sx in (-1, 1):
        p.cyl(.04, .035, 2.0, loc=(x + sx * (w / 2 + .15), y + d / 2 - .15, 1.0), seg=6, colour=C["bark"])
    p.box((w + .5, .26, .04), loc=(x, y + d / 2 - .15, 1.25), colour=C["plank"], bevel=.01)
    # pit props (round timbers) and planks, used from the top down
    n = 9
    for i in range(n):
        tag(0, 5 * (1 - i / n))
        row = i // 3
        p.cyl(.07, .07, 1.2, loc=(x - w / 2 - .45 + (i % 3) * .15 + row * .07, y - d / 2 - .15, .07 + row * .12),
              rot=(math.pi / 2, 0, r.uniform(-.05, .05)), seg=7,
              colour=lambda co, nn: C["log_end"] if abs(nn.y) > .9 else C["bark"])
    n = 6
    for i in range(n):
        tag(0, 5 * (1 - i / n))
        p.box((1.0, .2, .05), loc=(x + w / 2 + .1, y - d / 2 - .55 + (i % 2) * .05, .03 + (i // 2) * .055),
              rot=(0, 0, .1 + (i % 2) * .05), colour=C["plank"] if i % 2 else C["plank_dark"], bevel=.01)
    p.stage, p.until = keep


def ground_patch(p, x, y, rx, ry, col, seed):
    """A flat trodden patch (dirt, chippings, casting sand) lying on the ground."""
    nature.blob(p, (x, y, -.04), 1.0, col, scale=(rx, ry, .1), ico=2, jitter=.12, seed=seed, floor=-.03,
                smooth_shade=True)


# ---------------------------------------------------------------- smelter parts
def furnace(a, x, y, h, round_=False, seed=0):
    """A tall tapered stone bloomery furnace on a plinth. The front (-y) has an arched tap hole with
    the fire glowing in it and a glowing runnel down to the casting floor; the top is a sooty rim
    round a glowing throat. Plinth 1, lower stack 2, upper stack 3, iron bands 4, rim and glow 4.5.
    Returns (tap hole y, the stack radius at z)."""
    p = a.p
    s0 = p.stage
    seg = 10 if round_ else 4
    rot = (0, 0, 0 if round_ else math.pi / 4)
    r0, r1 = (1.0, .58) if round_ else (1.25, .74)      # square: corner radius (face distance = r / sqrt 2)
    face = (lambda r: r) if round_ else (lambda r: r / math.sqrt(2))
    zb = .3

    def rad(z):
        return r0 + (r1 - r0) * (z - zb) / h

    def stone(co, n):
        k = noise.noise(co * 3.5 + kit.NOISE_OFS + Vector((seed, 0, 0)))
        course = .5 + .5 * math.sin(co.z * 19 + k)
        c = mix(C["stone_dark"], C["stone"], .3 + .3 * course + .25 * k + .3 * max(0, n.z))
        return mix(c, SOOT, .75 * smooth(zb + h * .55, zb + h, co.z) + .3 * smooth(zb + .9, zb + .2, co.z) * smooth(-.4, -.9, n.y))
    p.stage = 1
    p.box((face(r0) * 2 + .4, face(r0) * 2 + .4, zb), loc=(x, y, zb / 2), bevel=.04,
          colour=lambda co, n: mix(C["stone_dark"], C["stone"], .35 + .6 * max(0, n.z)))
    hm = h * .5
    p.stage = 2
    p.cyl(r0, rad(zb + hm), hm, loc=(x, y, zb + hm / 2), rot=rot, seg=seg, colour=stone, smooth_shade=False, bevel=.04)
    p.stage = 3
    p.cyl(rad(zb + hm), r1, h - hm, loc=(x, y, zb + hm + (h - hm) / 2), rot=rot, seg=seg, colour=stone,
          smooth_shade=False, bevel=.04)
    p.stage = 4
    for zz in (zb + h * .3, zb + h * .72):   # iron hoops / tie bands
        rr = rad(zz) + .03
        p.cyl(rr, rr - .01, .07, loc=(x, y, zz), rot=rot, seg=seg, colour=C["iron"], smooth_shade=False)
    p.stage = 4.5
    zt = zb + h
    p.cyl(r1 + .06, r1 - .02, .16, loc=(x, y, zt + .06), rot=rot, seg=seg, colour=lambda co, n: mix(SOOT, C["stone_dark"], .3),
          smooth_shade=False, bevel=.02)
    a.fire.cyl(face(r1) * .55, face(r1) * .55, .04, loc=(x, y, zt + .13), seg=8, colour=C["fire"])   # glowing throat (_FIRE)
    # tap hole at the front foot: stone arch, glowing mouth, runnel down onto the casting floor
    p.stage = 3
    ty = y - face(rad(zb + .35)) - .04
    p.box((.62, .22, .66), loc=(x, ty + .04, zb + .3), colour=lambda co, n: mix(C["stone_dark"], SOOT, .5), bevel=.03)
    p.box((.7, .26, .14), loc=(x, ty, zb + .66), colour=C["stone_dark"], bevel=.03)
    a.fire.box((.3, .06, .32), loc=(x, ty - .08, zb + .22), wobble=0,                       # tap hole fire (_FIRE)
               colour=lambda co, n: mix(C["fire"], C["ember"], smooth(zb + .1, zb + .38, co.z)))
    p.stage = 5
    p.box((.24, .9, .08), loc=(x, ty - .5, .05), rot=(-.08, 0, 0), colour=SOOT, wobble=0)          # runnel
    a.fire(.6).box((.12, .8, .03), loc=(x, ty - .52, .1), rot=(-.08, 0, 0), colour=C["ember"], wobble=0)   # molten runnel
    p.stage = s0
    return ty, lambda z: face(rad(z))


def bellows(p, x, y, L=1.15, W=.55, open_=.3, yaw=0.0, move=0):
    """A big leather bellows lying on a low trestle, nozzle pointing along +x (rotated by yaw):
    two wedge boards with the leather pleats between, a handle on top. Stage 5.
    move: _MOVE id for the top board, its leather and the handle (they pump while working)."""
    ca, sa = math.cos(yaw), math.sin(yaw)

    def at(u, v, z):
        return (x + u * ca - v * sa, y + u * sa + v * ca, z)
    z0 = .45
    for u in (-.35, .3):
        p.box((.1, W * .9, z0 - .03), loc=at(u, 0, (z0 - .03) / 2), rot=(0, 0, yaw), colour=C["beam"], bevel=.01)
    p.box((L, W, .05), loc=at(0, 0, z0), rot=(0, 0, yaw), colour=C["plank_dark"], bevel=.01)                # bottom board
    ang = math.atan2(open_, L)
    m0, p.move = p.move, move
    p.box((L + .05, W + .02, .05), loc=at(-.02, 0, z0 + open_ / 2 + .03), rot=(0, ang, yaw), colour=C["plank"], bevel=.01)
    p.move = m0
    # leather pleats: three wedge-shaped folds between the boards
    for k, f in enumerate((.25, .5, .75)):
        hz = open_ * (1 - f) + .02
        p.box((.12, W + .07, hz), loc=at(L / 2 - L * f - .05, 0, z0 + hz / 2 + .02), rot=(0, 0, yaw),
              colour=mix(C["hide"], C["leather"], .4 * (k % 2)), bevel=.02, smooth_shade=True)
    p.move = move
    p.box((L * .5, W + .06, .04), loc=at(-L * .2, 0, z0 + open_ * .5 + .04), rot=(0, ang, yaw), colour=C["leather"])
    p.move = m0
    p.cyl(.06, .035, .45, loc=at(L / 2 + .2, 0, z0 + .05), rot=(0, math.pi / 2, yaw), seg=6, colour=C["iron"])  # nozzle
    p.move = move
    p.limb(at(-L / 2 - .02, 0, z0 + open_ + .05), at(-L / 2 - .3, 0, z0 + open_ + .2), .025, .025, seg=4,
           colour=C["plank_dark"])   # handle
    p.move = m0


def water_wheel(p, x, y, R=.85, wood="dark", paddles=10):
    """An undershot/overshot water wheel in the x-z plane (axle along y, facing the camera):
    two rims, paddles, spokes and an axle. Stage 5."""
    tw = timber(wood)
    hz = R + .05
    for oy in (-.16, .16):
        for i in range(paddles):
            a0, a1 = TAU * i / paddles, TAU * (i + 1) / paddles
            p.limb((x + math.cos(a0) * R, y + oy, hz + math.sin(a0) * R), (x + math.cos(a1) * R, y + oy, hz + math.sin(a1) * R),
                   .04, .04, seg=4, colour=tw)
        for i in range(3):
            a0 = TAU * i / 6 + .2
            p.limb((x - math.cos(a0) * R, y + oy, hz - math.sin(a0) * R), (x + math.cos(a0) * R, y + oy, hz + math.sin(a0) * R),
                   .03, .03, seg=4, colour=tw)
    for i in range(paddles):
        a0 = TAU * (i + .5) / paddles
        p.box((.22, .4, .05), loc=(x + math.cos(a0) * (R - .03), y, hz + math.sin(a0) * (R - .03)),
              rot=(0, -a0, 0), colour=C["plank_dark"] if i % 2 else C["plank"], bevel=.008)
    p.cyl(.07, .07, .9, loc=(x, y + .2, hz), rot=(math.pi / 2, 0, 0), seg=8, colour=C["beam"])     # axle
    m0, p.move = p.move, 0   # the bearing block stands still
    p.box((.3, .3, hz - .05), loc=(x, y + .55, (hz - .05) / 2), colour=lambda co, n: mix(C["stone_dark"], C["stone"], .4 + .5 * max(0, n.z)), bevel=.03)
    p.move = m0
    return x, y, hz


def leat(p, x, y0, y1, z, wood="dark"):
    """A raised plank trough carrying water from the back (y1) to above the wheel (y0). Stage 5."""
    tw = timber(wood)
    L = abs(y1 - y0)
    yc = (y0 + y1) / 2
    p.box((.36, L, .06), loc=(x, yc, z), colour=C["plank_dark"], bevel=.01)
    for sx in (-1, 1):
        p.box((.05, L, .2), loc=(x + sx * .17, yc, z + .1), colour=C["plank"], bevel=.008)
    p.box((.26, L, .03), loc=(x, yc, z + .1), colour=mix(C["water_deep"], C["plank_dark"], .35), wobble=0)
    for k in range(2):
        yy = y1 - .25 - k * L * .5
        for sx in (-1, 1):
            p.box((.08, .08, z), loc=(x + sx * .2, yy, z / 2), colour=tw, bevel=.01)
    p.box((.22, .06, .25), loc=(x, y0 - .02, z - .05), rot=(.5, 0, 0), colour=mix(C["water"], C["snow"], .4), wobble=0)  # spill


def quench_trough(p, x, y, w=1.0, d=.45, h=.42):
    """A plank trough of water for quenching, iron-banded. Stage 5."""
    p.box((w, d, h), loc=(x, y, h / 2), colour=lambda co, n: mix(C["plank_dark"], C["plank"], .3 + .4 * max(0, n.z)), bevel=.015)
    p.box((w - .1, d - .1, .02), loc=(x, y, h + .002), colour=mix(C["water_deep"], SOOT, .3), wobble=0)
    for u in (-w * .3, w * .3):
        p.box((.04, d + .03, h + .02), loc=(x + u, y, h / 2), colour=C["iron"], wobble=0)


def slag_heap(p, x, y, rx, ry, h, seed):
    """Glassy dark slag tipped beside the furnace: black-brown with rusty crusts."""
    def col(co, n):
        k = noise.noise(co * 4.5 + Vector((seed, 2, 0)))
        c = mix(SOOT, C["stone_dark"], .15 + .3 * max(0, n.z) + .2 * k)
        return mix(c, C["ore_rust"], .45 * smooth(.25, .6, k))
    nature.blob(p, (x, y, -.02), 1.0, col, scale=(rx, ry, h * 1.4), ico=2, jitter=.25, seed=seed, floor=-.03, cut=h,
                smooth_shade=False)
    r = random.Random(seed)
    for i in range(6):
        a = r.uniform(0, TAU)
        p.sphere(r.uniform(.05, .09), loc=(x + math.cos(a) * rx, y + math.sin(a) * ry, .03), scale=(1.3, 1, .6), ico=1,
                 jitter=.2, seed=seed + i, smooth_shade=False, colour=col)


def anvil_stump(p, x, y):
    """A bloom anvil: a big stump with a stone anvil block, tongs and a sledge hammer leaning. Stage 5."""
    p.cyl(.26, .28, .45, loc=(x, y, .22), seg=9, colour=lambda co, n: C["log_end"] if n.z > .9 else C["bark"])
    p.box((.36, .26, .18), loc=(x, y, .54), colour=C["iron"], bevel=.03)
    p.limb((x + .1, y - .05, .64), (x + .5, y - .25, .64), .015, .015, seg=4, colour=C["iron"])   # tongs
    p.limb((x + .1, y + .02, .64), (x + .5, y - .18, .64), .015, .015, seg=4, colour=C["iron"])
    p.limb((x - .3, y - .1, 0), (x - .25, y - .05, .7), .022, .022, seg=4, colour=C["plank_dark"])  # sledge
    p.box((.1, .1, .2), loc=(x - .3, y - .1, .08), colour=C["iron"], bevel=.01)


# ---------------------------------------------------------------- the mountain's back (batch 6)
def _on_mound(cx, cy, w, d, h, ang, out, sink=.97):
    """A point on the mound drawn by mountain(): ang = angle round from the back (+y, 0) towards +x,
    out = 0 (summit) .. 1 (foot) across its ground footprint. Returns the point (a little sunk in,
    `sink` of the radius) and the outward horizontal normal (unit x, y)."""
    a, b = w / 2, d / 2
    z = h * math.sqrt(max(0.0, 1 - out * out))
    x, y = cx + a * out * sink * math.sin(ang), cy + b * out * sink * math.cos(ang)
    nx, ny = math.sin(ang) / a, math.cos(ang) / b
    ln = math.hypot(nx, ny)
    return (x, y, z * sink), (nx / ln, ny / ln)


def _pressed(p, loc, normal, draw):
    """Draw something long in x and thin in y at loc, then turn it so its thin side lies along the
    horizontal `normal`: a lump pressed flat into the rock."""
    p.mark()
    draw()
    phi = math.atan2(-normal[0], normal[1])
    c, s = math.cos(phi), math.sin(phi)
    for v in p.since():
        dx, dy = v.co.x - loc[0], v.co.y - loc[1]
        v.co.x, v.co.y = loc[0] + dx * c - dy * s, loc[1] + dx * s + dy * c


def back_seams(p, cx, cy, w, d, h, kind, seed):
    """The seam shows round the back and sides of the mound too, not only in the cut face: black coal
    bands (two rows of flattened lumps), or iron's rust streaks running down the rock. Stage 2."""
    r = random.Random(seed)
    s0 = p.stage
    p.stage = 2
    if kind == "coal":
        col = lambda co, nn: mix(C["coal"], C["soot"], .3 + .3 * max(0, nn.z))
        for out, n in ((.82, 9), (.58, 7)):        # a lower and an upper band, as in the face
            for i in range(n):
                ang = -1.95 + 3.9 * (i + r.uniform(.2, .8)) / n
                loc, nrm = _on_mound(cx, cy, w, d, h, ang, out + r.uniform(-.04, .04))
                sz = r.uniform(.15, .2)
                _pressed(p, loc, nrm, lambda: nature.blob(p, loc, sz, col, scale=(1.6, .5, .6), ico=1, jitter=.2,
                                                          seed=r.randrange(1000), smooth_shade=False))
    else:
        col = lambda co, nn: mix(C["ore_rust"], C["ore"], .35 + .5 * max(0, nn.z))
        for i in range(9):                          # rust streaks: long lumps running down the slope, sunk in
            ang = -1.95 + 3.9 * (i + r.uniform(.2, .8)) / 9
            out = r.uniform(.8, .9)
            loc, nrm = _on_mound(cx, cy, w, d, h, ang, out, sink=.9)
            sz = r.uniform(.17, .21)
            _pressed(p, loc, nrm, lambda: nature.blob(p, loc, sz, col, scale=(.75, .4, 1.7), ico=1, jitter=.15,
                                                      seed=r.randrange(1000), smooth_shade=False))
    p.stage = s0


def vent(p, cx, cy, w, d, h, ang, out, wood, roof="plank"):
    """A ventilation shaft coming out of the back slope: a timber box with four posts and a little
    pitched roof over the opening. Frame stage 2, roof 4. Returns its foot on the slope (x, y, z) and
    the outward normal."""
    s0 = p.stage
    tw = timber(wood)
    (x, y, z), nrm = _on_mound(cx, cy, w, d, h, ang, out, sink=1.0)
    p.stage = 2
    zb, top = z - .35, z + .26
    p.box((.5, .5, top - zb), loc=(x, y, (zb + top) / 2), rot=(0, 0, ang), colour=tw, bevel=.02)
    p.box((.4, .4, .05), loc=(x, y, top + .005), rot=(0, 0, ang), colour=C["coal"], wobble=0)       # the dark hole
    for k in range(4):
        a = ang + math.pi / 4 + k * math.pi / 2
        px, py = x + math.cos(a) * .3, y + math.sin(a) * .3
        p.box((.06, .06, .26), loc=(px, py, top + .13), colour=tw, bevel=.01)
    p.stage = 4
    rc = {"plank": C["plank_dark"], "thatch": C["thatch"], "tile": C["roof_tile"]}.get(roof, C["plank_dark"])
    ca, sa = math.cos(ang), math.sin(ang)
    zr = top + .26
    for k in (-1, 1):   # two roof slopes, ridge along the shaft's local x
        ox, oy = -sa * k * .2, ca * k * .2
        p.box((.66, .44, .05), loc=(x + ox, y + oy, zr + .1), rot=(-k * .5, 0, ang), colour=rc, bevel=.01)
    p.stage = s0
    return (x, y, z), nrm


def back_ladder(p, foot, top, wood, rungs=7):
    """A ladder leaning up the slope from foot to top (x, y, z each). Stage 5."""
    s0 = p.stage
    p.stage = 5
    tw = timber(wood)
    dx, dy = top[0] - foot[0], top[1] - foot[1]
    L = math.hypot(dx, dy) or 1
    sx, sy = -dy / L * .2, dx / L * .2
    for k in (-1, 1):
        p.limb((foot[0] + k * sx, foot[1] + k * sy, foot[2]), (top[0] + k * sx, top[1] + k * sy, top[2]), .03, .03,
               seg=5, colour=tw)
    for i in range(rungs):
        t = (i + .6) / (rungs + .2)
        x, y, z = (foot[j] + (top[j] - foot[j]) * t for j in range(3))
        p.limb((x - sx, y - sy, z), (x + sx, y + sy, z), .018, .018, seg=4, colour=C["plank"])
    p.stage = s0


def spoil_chute(p, top, foot, wood):
    """A plank trough from the vent down the slope, spilling waste onto the ground at foot. Stage 5."""
    s0 = p.stage
    p.stage = 5
    tw = timber(wood)
    dx, dy, dz = foot[0] - top[0], foot[1] - top[1], foot[2] - top[2]
    L = math.sqrt(dx * dx + dy * dy + dz * dz)
    yaw = math.atan2(dy, dx)
    tilt = math.atan2(-dz, math.hypot(dx, dy))
    mx, my, mz = (top[0] + foot[0]) / 2, (top[1] + foot[1]) / 2, (top[2] + foot[2]) / 2 + .08
    p.box((L, .3, .04), loc=(mx, my, mz), rot=(0, tilt, yaw), colour=C["plank_dark"], bevel=.008)
    for k in (-1, 1):   # side boards
        ox, oy = -math.sin(yaw) * k * .15, math.cos(yaw) * k * .15
        p.box((L, .04, .12), loc=(mx + ox, my + oy, mz + .05), rot=(0, tilt, yaw), colour=tw, bevel=.008)
    for t in (.3, .7):  # trestle legs to the slope
        x, y = top[0] + dx * t, top[1] + dy * t
        z = top[2] + dz * t
        p.limb((x, y, z + .05), (x, y, max(0.0, z - .55)), .03, .03, seg=4, colour=tw)
    p.stage = s0
