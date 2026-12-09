"""Shared parts for the earth-and-fire buildings (batch 3, worker I): clay pit, kiln, charcoal burner.

Everything draws through kit primitives into a Piece, so stage tags, weathering and the palette
rules apply as usual. Positions are kit metres (x right, y back, z up, front = -y).
"""
import math
import kit
from kit import C, mix, mul, smooth
from mathutils import noise, Vector

SOOT = C["soot"]


def _at(x, y, yaw):
    c, s = math.cos(yaw), math.sin(yaw)

    def f(u, v, z):
        return (x + u * c - v * s, y + u * s + v * c, z)
    return f


# ---------------------------------------------------------------- colours
def earth(co, n):
    """Dug earth: dirt with darker clods."""
    return mix(C["dirt_dark"], C["dirt"], .45 + .45 * noise.noise(co * 3.5 + kit.NOISE_OFS))


def wet_clay(co, n, dry=0.0):
    """Clay faces in the pit: a redder, wetter earth than planks or dirt, dark low down, paler higher up,
    with darker strata every 12 cm."""
    t = .25 + .45 * smooth(0.0, .6, co.z) + .2 * noise.noise(co * 4 + kit.NOISE_OFS) + dry
    c = mix(mix(C["clay_wet"], C["brick_dark"], .3), mix(C["clay"], C["brick"], .25), max(0.0, min(1.0, t)))
    if (co.z * 8.3) % 1.0 < .22:
        c = mul(c, .85)
    return c


def pit_floor(co, n):
    """The trampled wet floor of a clay pit: dark clay mud with paler smears."""
    return mix(mix(C["clay_wet"], C["mud"], .45), C["clay_wet"], .3 + .4 * noise.noise(co * 3 + kit.NOISE_OFS))


def turf_bank(co, n):
    """Outer face of a dug bank: grass at the top fading into dirt at the foot."""
    g = mix(C["grass_dark"], C["grass"], .3 + .3 * noise.noise(co * 3 + kit.NOISE_OFS))
    return mix(C["dirt"], g, smooth(.05, .4, co.z))


def brick_col(co, n, soot_lo=99.0, soot_hi=100.0):
    """Fired brick in courses (alternating shade), soot from soot_lo up to soot_hi."""
    course = int(co.z / .11)
    jitter = noise.noise(Vector((math.atan2(co.y, co.x) * 2.5, course * 1.7, 0.0)) + kit.NOISE_OFS)
    c = mix(C["brick_dark"], C["brick"], .35 + .3 * (course % 2) + .35 * jitter)
    c = mix(c, C["stone_dark"], .15)        # older and duller than the bricks good
    return mix(c, SOOT, .85 * smooth(soot_lo, soot_hi, co.z))


def dome(p, r, loc, scale, colour, u=14, vv=8, z_floor=0.0, rot=(0, 0, 0)):
    """The upper half of a (squashed) uv sphere: everything below z_floor is cut away, so mounds and
    domes sit on the ground without reaching under it. vv even keeps an equator ring at the cut."""
    p.mark()
    p.sphere(r, loc=loc, scale=scale, rot=rot, u=u, vv=vv, colour=colour, smooth_shade=True)
    import bmesh
    low = [x for x in p.since() if x.co.z < z_floor - .005]
    if low:
        bmesh.ops.delete(p.bm, geom=low, context='VERTS')


# ---------------------------------------------------------------- tools and carts
def shovel(p, x, y, lean=(.0, .25), z0=0.0, yaw=0.0):
    """A wooden-handled spade, blade down, leaning by `lean` (dx, dy) at the top."""
    top = (x + lean[0], y + lean[1], z0 + 1.05)
    p.limb((x, y, z0 + .2), top, .02, .02, seg=5, colour=C["plank_dark"])
    p.box((.08, .03, .04), loc=(top[0], top[1], top[2] - .02), rot=(0, 0, yaw), colour=C["plank_dark"])   # grip
    p.box((.2, .03, .24), loc=(x, y - lean[1] * .02, z0 + .12), rot=(0, 0, yaw), colour=C["iron"], bevel=.008)


def rake(p, x, y, lean=(.0, .25), yaw=0.0):
    top = (x + lean[0], y + lean[1], 1.3)
    p.limb((x, y, .1), top, .018, .018, seg=5, colour=C["plank_dark"])
    p.box((.42, .05, .05), loc=(x, y, .1), rot=(0, 0, yaw), colour=C["plank_dark"])
    a = _at(x, y, yaw)
    for k in range(5):
        p.box((.025, .025, .1), loc=a(-.18 + k * .09, 0, .04), rot=(0, 0, yaw), colour=C["iron"])


def wheelbarrow(p, x, y, yaw=0.0, load=None):
    """A plank wheelbarrow: tray, wheel at the front (+u), handles back. load: a colour for a heap in it."""
    a = _at(x, y, yaw)
    p.box((.62, .48, .05), loc=a(0, 0, .3), rot=(0, 0, yaw), colour=C["plank"], bevel=.01)
    for v in (-1, 1):
        p.box((.62, .04, .2), loc=a(0, v * .23, .4), rot=(.25 * v, 0, yaw), colour=C["plank_dark"], bevel=.008)
    p.box((.04, .48, .2), loc=a(.31, 0, .4), rot=(0, .35, yaw), colour=C["plank_dark"], bevel=.008)
    p.box((.04, .48, .16), loc=a(-.31, 0, .38), rot=(0, -.2, yaw), colour=C["plank_dark"], bevel=.008)
    p.cyl(.15, .15, .05, loc=a(.5, 0, .15), rot=(math.pi / 2, 0, yaw), seg=10, colour=C["plank_dark"], smooth_shade=False)
    p.cyl(.03, .03, .1, loc=a(.5, 0, .15), rot=(math.pi / 2, 0, yaw), seg=6, colour=C["iron"])
    for v in (-1, 1):
        p.limb(a(.5, v * .09, .15), a(-.65, v * .2, .42), .025, .022, seg=5, colour=C["plank_dark"])
        p.limb(a(-.25, v * .18, .28), a(-.3, v * .2, 0), .02, .02, seg=4, colour=C["plank_dark"])   # legs
    if load is not None:
        p.sphere(.24, loc=a(0, 0, .38), scale=(1.1, .85, .5), ico=1, jitter=.2, seed=int(x * 9 + y * 5),
                 colour=load, smooth_shade=True)


def bucket(p, x, y, colour=None):
    p.cyl(.11, .09, .2, loc=(x, y, .1), seg=8,
          colour=lambda co, n: C["iron"] if abs(co.z - .16) < .025 else C["plank_dark"])
    if colour is not None:
        p.cyl(.1, .1, .02, loc=(x, y, .19), seg=8, colour=colour)


# ---------------------------------------------------------------- clay pit
def pit_step(p, cx, cy, hw_out, hw_in, back_out, back_in, front, top, colour, outer=None):
    """One U-shaped terrace (left, right, back) of a pit opening to the front (-y), from the ground up to `top`.
    hw_*: half widths, back_*: y of the back edge (relative to cy), front: y of the open front edge."""
    side_w = hw_out - hw_in
    depth = back_out - front
    if outer is not None:   # faces pointing away from the pit get the outer colour (turf bank)
        inner = colour

        def colour(co, n):
            dx, dy = co.x - cx, co.y - (cy + (back_out + front) / 2)
            if n.z < .6 and n.x * dx + n.y * max(0.0, dy) > .05 and n.y > -.5:
                return outer(co, n)
            return inner(co, n)
    for sx in (-1, 1):
        p.box((side_w, depth, top), loc=(cx + sx * (hw_in + side_w / 2), cy + front + depth / 2, top / 2),
              colour=colour, bevel=.04)
    p.box((2 * hw_in, back_out - back_in, top), loc=(cx, cy + (back_out + back_in) / 2, top / 2), colour=colour, bevel=.04)


def clay_slab_rack(p, x, y, w=1.0, shelves=2, seed=0):
    """An open drying rack: posts, plank shelves, rows of cut clay slabs drying, a little plank roof."""
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.box((.06, .06, 1.05), loc=(x + sx * w / 2, y + sy * .2, .52), colour=C["beam"], wobble=0)
    n = max(3, int(w / .2))
    for k in range(shelves):
        z = .3 + k * .38
        p.box((w + .08, .42, .035), loc=(x, y, z), colour=C["plank_dark"], wobble=0)
        for i in range(n):
            dry = ((i * 7 + k * 3 + seed) % 5) / 4         # drier slabs are paler
            p.box((.15, .28, .09), loc=(x - w / 2 + (i + .5) * w / n, y, z + .065), rot=(0, 0, .06 * ((i + k) % 3 - 1)),
                  colour=mix(C["clay_wet"], mix(C["clay"], C["plaster"], .35), .25 + .6 * dry), bevel=.012, wobble=0)
    p.box((w + .35, .7, .05), loc=(x, y - .02, 1.1), rot=(-.18, 0, 0), colour=C["plank"], bevel=.01)


def lump(p, r, loc, scale, colour, seed=0, rough=.18, u=10, vv=8, yaw=0.0):
    """A rounded, irregular mound of earth sitting on the ground: a dome() with its surface pushed in and
    out by noise (the ground ring stays put)."""
    p.mark()
    dome(p, r, loc, scale, colour, u=u, vv=vv, rot=(0, 0, yaw))
    c = Vector(loc)
    for x in p.since():
        if x.co.z > .01:
            d = x.co - c
            k = 1 + rough * noise.noise(x.co * 2.6 + Vector((seed * 3.7, seed * 1.9, 0)))
            x.co = c + Vector((d.x * k, d.y * k, d.z * (1 + .6 * (k - 1))))
    for f in {f for x in p.since() for f in x.link_faces}:
        f.normal_update()


def dug_bank(p, path, width, top, colour, seed=0, spacing=.42):
    """A U-shaped terrace of overlapping earth lumps along `path` (list of (x, y)), `width` across and
    `top` high. Rounded and irregular, so it reads as dug earth rather than stacked boards."""
    pts = []
    for (x0, y0), (x1, y1) in zip(path, path[1:]):
        L = math.hypot(x1 - x0, y1 - y0)
        n = max(1, int(L / spacing))
        for k in range(n):
            t = k / n
            pts.append((x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, math.atan2(y1 - y0, x1 - x0)))
    pts.append((*path[-1], pts[-1][2]))
    for k, (x, y, yaw) in enumerate(pts):
        # long lumps lying along the bank, overlapping into one rounded, uneven ridge
        j = noise.noise(Vector((k * .71, seed * 1.3, .5)))
        rr = width * (.6 + .1 * j)
        lump(p, rr, (x, y, 0), (1.7 * spacing / rr / 1.1, 1, top * (1 + .12 * j) / rr), colour, seed=seed * 17 + k,
             rough=.12, u=10, vv=6, yaw=yaw + .25 * j)


def spade_cut(p, x, y, z, yaw, colour):
    """A fresh spade cut: a small flat, paler facet of clay sliced into a bank."""
    p.box((.2, .035, .14), loc=(x, y, z), rot=(.55, 0, yaw), colour=colour, wobble=0)


# ---------------------------------------------------------------- kiln
def bottle_kiln(a, x, y, r=1.0, h=3.0, neck=.36, soot=True):
    """A squat brick bottle kiln with a firebox porch on the front (-y).

    Stages: stone footing 1, lower courses 2, body + firebox 3, the neck rises 4.0..4.8, rim 4.9,
    iron hoops 5. Returns the firebox mouth (x, y) for the work socket.
    """
    p = a.p
    s0 = p.stage
    zb = .2
    p.stage = 1
    p.cyl(r + .18, r + .2, zb, loc=(x, y, zb / 2), seg=18, smooth_shade=False,
          colour=lambda co, n: mix(C["stone_dark"], C["stone"], .4 + .6 * max(0, n.z)))
    body_h = h * .42
    p.stage = 2
    z1 = zb + body_h * .35
    p.cyl(r, r * .99, z1 - zb, loc=(x, y, (zb + z1) / 2), seg=18, colour=brick_col, smooth_shade=True)
    p.stage = 3
    z2 = zb + body_h
    p.cyl(r * .99, r * .96, z2 - z1, loc=(x, y, (z1 + z2) / 2), seg=18, colour=brick_col, smooth_shade=True)
    # firebox porch: a brick hood standing out of the front with an arched, glowing mouth
    fy = y - r + .05
    hood = lambda co, n: brick_col(co, n, soot_lo=.35, soot_hi=1.25)
    p.box((.95, .55, 1.05), loc=(x, fy - .15, zb + .5), colour=hood, bevel=.04)
    p.box((1.05, .62, .12), loc=(x, fy - .15, zb + 1.06), colour=C["stone_dark"], bevel=.03)
    p.box((.5, .06, .5), loc=(x, fy - .43, zb + .3), colour=SOOT, wobble=0)                  # dark mouth
    p.cyl(.25, .25, .06, loc=(x, fy - .43, zb + .55), rot=(math.pi / 2, 0, 0), seg=10, colour=SOOT, smooth_shade=False)
    a.wnd.box((.36, .05, .32), loc=(x, fy - .46, zb + .22),
              colour=lambda co, n: mix(C["window_lit"], C["au_light"], smooth(zb + .05, zb + .4, co.z)), wobble=0)
    a.wnd.sphere(.12, loc=(x, fy - .47, zb + .1), scale=(1.3, .4, .6), u=8, vv=4, colour=C["au_light"])  # embers
    # neck: stacked tapering rings, from the eaves up
    n = 6
    zt = h
    for i in range(n):
        p.stage = 4 + .8 * i / n
        t0, t1 = i / n, (i + 1) / n
        ra = neck + (r * .96 - neck) * (1 - t0) ** 1.6
        rb = neck + (r * .96 - neck) * (1 - t1) ** 1.6
        za, zc = z2 + (zt - z2) * t0, z2 + (zt - z2) * t1
        p.cyl(ra, rb, zc - za + .01, loc=(x, y, (za + zc) / 2), seg=18, smooth_shade=True,
              colour=lambda co, n_: brick_col(co, n_, soot_lo=h * .6 if soot else 99, soot_hi=h + .1))
    p.stage = 4.9   # rim and the dark throat
    p.cyl(neck + .1, neck + .08, .16, loc=(x, y, zt + .06), seg=16, smooth_shade=False,
          colour=lambda co, n_: mix(C["stone_dark"], SOOT, .55))
    p.cyl(neck - .04, neck - .04, .04, loc=(x, y, zt + .13), seg=14, colour=SOOT)
    p.stage = 5     # iron hoops holding the bottle together
    for zh, rr in ((z1 - .05, r * .99), (z2 - .15, r * .965), (z2 + (zt - z2) * .3, None)):
        if rr is None:
            rr = neck + (r * .96 - neck) * (1 - .3) ** 1.6
        p.cyl(rr + .03, rr + .03, .06, loc=(x, y, zh), seg=18, colour=C["iron"], smooth_shade=True)
    p.stage = s0
    return x, fy - .45


def green_brick_hack(p, x, y, L=1.3, rows=3, seed=0):
    """A drying hack: rows of pale unfired (green) bricks stacked lattice-wise under a low plank roof.
    Pale clay colours, never the brick red of the bricks good."""
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.box((.06, .06, .78), loc=(x + sx * (L / 2 + .05), y + sy * .3, .39), colour=C["beam"], wobble=0)
    p.box((L + .4, .85, .05), loc=(x, y, .8), rot=(.12, 0, 0), colour=C["plank_dark"], bevel=.01)
    p.box((L + .15, .62, .04), loc=(x, y, .02), colour=C["sand"], wobble=0)
    for k in range(rows):
        nb = int(L / .17)
        for i in range(nb):
            dry = ((i * 5 + k * 3 + seed) % 4) / 3
            col = mix(mix(C["clay"], C["plaster"], .25), mix(C["clay"], C["plaster"], .6), dry)
            if k % 2 == 0:
                p.box((.14, .5, .065), loc=(x - L / 2 + (i + .5) * L / nb, y, .07 + k * .075), colour=col, wobble=0)
            else:
                for v in (-.15, .15):
                    p.box((.15, .14, .065), loc=(x - L / 2 + (i + .5) * L / nb, y + v, .07 + k * .075), colour=col, wobble=0)


def fuel_rack(a, name, x, y, w=.9, d=.7, yaw_sock=0.0):
    """An open fuel store: posts, plank floor and a mono roof. The fuel pile is socket `name`."""
    p = a.p
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.box((.07, .07, 1.0 if sy > 0 else .82), loc=(x + sx * w / 2, y + sy * d / 2, .48 if sy > 0 else .4),
                  colour=C["beam"], wobble=0)
    p.box((w + .1, d + .1, .05), loc=(x, y, .04), colour=C["plank_dark"], bevel=.01)
    p.box((w + .3, d + .35, .06), loc=(x, y - .02, .95), rot=(-.22, 0, 0), colour=C["plank_dark"], bevel=.01)
    a.socket(name, (x, y, .07), yaw_sock)


# ---------------------------------------------------------------- charcoal burner
def clamp(a, x, y, R=1.0, H=.75, seed=0, vents=6):
    """A smouldering charcoal clamp: a turf-covered earth dome over a stack of logs.

    Stages: charred floor 1, the log stack 2, straw/leaf layer 3, earth + turf cover 4..4.6,
    smoke vents 4.8, glow and puffs of smoke 5.
    """
    p = a.p
    s0 = p.stage
    p.stage = 1   # the charred hearth floor
    p.cyl(R + .35, R + .4, .05, loc=(x, y, .02), seg=16, smooth_shade=True,
          colour=lambda co, n: mix(SOOT, C["dirt_dark"], .3 + .5 * noise.noise(co * 3 + kit.NOISE_OFS)))
    p.stage = 2   # logs stood on end around the central pole (the "quandel")
    p.limb((x, y, 0), (x, y, H + .25), .05, .04, seg=6, colour=C["bark_dark"])
    for ring, (rr, hh, nn) in enumerate(((R * .85, H * .55, 12), (R * .5, H * .85, 8))):
        for i in range(nn):
            th = i * 2 * math.pi / nn + ring * .3
            bx, by = x + math.cos(th) * rr, y + math.sin(th) * rr
            p.limb((bx, by, 0), (x + math.cos(th) * rr * .75, y + math.sin(th) * rr * .75, hh), .07, .06, seg=6,
                   colour=C["bark"])
    p.stage = 3   # straw and leaf layer
    dome(p, R * .97, (x, y, 0), (1, 1, H / R * .97), C["thatch_dark"], u=14, vv=8)

    def cover(co, n):
        # turf on the lower skirt, bare black-brown earth above, soot streaks under the vents
        z = (co.z) / H
        nn = noise.noise(co * 2.2 + Vector((seed * 1.3, 0, 0)) + kit.NOISE_OFS)
        turf = mix(C["grass_dark"], C["moss"], .5 + .4 * nn)
        soil = mix(C["dirt_dark"], SOOT, .35 + .35 * nn)
        c = mix(turf, soil, smooth(.15, .55, z + .25 * nn))
        return mix(c, SOOT, .55 * smooth(.6, 1.0, z) * (.6 + .4 * nn))
    for k in range(3):   # earth goes on from the bottom up
        p.stage = 4 + .3 * k
        f = (k + 1) / 3
        dome(p, R, (x, y, 0), (1, 1, H / R * (.45 + .55 * f)), cover, u=16, vv=8)
    p.stage = 4.8   # smoke vents: dark poked holes in a ring near the top, and the crown hole
    for i in range(vents):
        th = i * 2 * math.pi / vents + seed * .7
        rr = R * .55
        zz = H * math.sqrt(max(0.0, 1 - (rr / R) ** 2)) - .02
        p.cyl(.06, .05, .08, loc=(x + math.cos(th) * rr, y + math.sin(th) * rr, zz),
              rot=(-math.sin(th) * .7, math.cos(th) * .7, 0), seg=6, colour=SOOT, smooth_shade=False)
    p.cyl(.09, .08, .06, loc=(x, y, H - .01), seg=8, colour=SOOT, smooth_shade=False)
    p.stage = 5   # glow peeking out at the base on the front half, and wisps of smoke
    for i, th in enumerate((-2.1, -1.45, -.75)):
        th += seed * .12
        a.wnd.sphere(.07, loc=(x + math.cos(th) * (R - .03), y + math.sin(th) * (R - .03), .05), scale=(1.6, 1.0, .45),
                     u=6, vv=3, colour=mix(C["au_light"], C["window_lit"], .5 * (i % 2)))
    # a thin wisp of smoke from the crown, drifting off with the wind
    # three small soot-grey puffs, rising and drifting off to one side, paler as they thin out
    for k, (dx, dz, rs) in enumerate(((.02, .12, .08), (.16, .3, .07), (.34, .45, .055))):
        p.sphere(rs, loc=(x + dx, y + dx * .25, H + dz), scale=(1.4, 1.0, .8), u=6, vv=4, smooth_shade=True,
                 colour=mix(SOOT, C["stone_dark"], .45 + .2 * k))
    p.stage = s0


def clamp_frame(p, x, y, r=.5, h=.9, n=8):
    """The next clamp waiting to be built: a central pole and a ring of stakes on a raked charred floor."""
    p.cyl(r + .2, r + .25, .04, loc=(x, y, .02), seg=12, colour=mix(SOOT, C["dirt_dark"], .5))
    p.limb((x, y, 0), (x, y, h + .3), .045, .035, seg=6, colour=C["bark_dark"])
    for i in range(n):
        th = i * 2 * math.pi / n
        p.limb((x + math.cos(th) * r, y + math.sin(th) * r, 0), (x + math.cos(th) * (r + .03), y + math.sin(th) * (r + .03), h * .55),
               .025, .02, seg=4, colour=C["plank_dark"])


def cone_hut(a, x, y, r=.85, h=1.95, kind="bark", seed=0):
    """A charcoal burner's conical hut of poles, covered with bark slabs, turf or thatch; door porch to the front.
    Stages: stone ring 1, poles 2, porch frame and door 3, cover 4..4.6, cap 4.8."""
    p = a.p
    s0 = p.stage
    p.stage = 1
    for i in range(10):
        th = i * 2 * math.pi / 10 + .2
        p.box((.2, .16, .12), loc=(x + math.cos(th) * (r + .02), y + math.sin(th) * (r + .02), .06), rot=(0, 0, th),
              colour=mix(C["stone_dark"], C["stone"], .3 + .1 * (i % 3)), bevel=.02)
    p.stage = 2
    for i in range(8):
        th = i * 2 * math.pi / 8 + .4
        p.limb((x + math.cos(th) * r, y + math.sin(th) * r, 0), (x - math.cos(th) * .06, y - math.sin(th) * .06, h + .2),
               .04, .03, seg=5, colour=C["bark"])
    p.stage = 3   # porch: two leaning planks and a door
    dy = y - r * .82
    p.box((.52, .07, .78), loc=(x, dy - .05, .42), rot=(-.18, 0, 0), colour=C["door"], bevel=.015)
    p.box((.05, .04, .05), loc=(x + .14, dy - .12, .42), colour=C["iron"])
    for sx in (-1, 1):
        p.box((.1, .5, 1.0), loc=(x + sx * .32, dy - .08, .48), rot=(-.2, sx * -.12, 0), colour=C["beam"], bevel=.015)
    lo, hi = {"bark": (C["bark_dark"], C["bark"]), "turf": (C["dirt_dark"], C["grass_dark"]),
              "thatch": (C["thatch_dark"], C["thatch"])}[kind]

    def cov(co, n):
        t = smooth(0, h, co.z)
        c = mix(lo, hi, .35 + .4 * t + .25 * noise.noise(Vector((math.atan2(co.y - y, co.x - x) * 3, co.z * 2, seed)) + kit.NOISE_OFS))
        if kind == "turf":
            c = mix(c, C["moss"], .3 * smooth(.3, 1.0, t))
        return c
    bands = 3
    for k in range(bands):   # the cover goes on in bands from the bottom up
        p.stage = 4 + .3 * k
        z0, z1 = h * k / bands, h * (k + 1) / bands + .05
        r0, r1 = r * (1 - z0 / h) + .05, max(.04, r * (1 - z1 / h) + .05)
        p.cyl(r0, r1, z1 - z0, loc=(x, y, (z0 + z1) / 2), seg=12, colour=cov, smooth_shade=kind != "bark")
        if kind == "bark":   # overlapping slab edges
            p.cyl(r0 + .03, r0 + .01, .08, loc=(x, y, z0 + .05), seg=12, colour=mul(lo, .9), smooth_shade=False)
    p.stage = 4.8   # a smoke-black cap
    p.cyl(.12, .02, .22, loc=(x, y, h + .08), seg=8, colour=mix(lo, SOOT, .6))
    # the door gap cut into the cover: a dark wedge between the porch planks
    p.stage = 4.6
    p.box((.46, .1, .55), loc=(x, dy + .03, .82), rot=(-.4, 0, 0), colour=mix(lo, SOOT, .4), bevel=.01)
    p.stage = s0
    return (x, dy - .2)
