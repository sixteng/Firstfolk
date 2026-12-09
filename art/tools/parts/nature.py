"""Shared helpers for nature assets (trees, bushes, rocks, the quarry outcrop, grass, flowers, reeds).

Asset files under art/assets/nature/ are thin: META plus a call into this module.

Seeding: growth stages and depletion stages are separate asset ids, but variant k must stay the SAME
tree (or outcrop) through all its stages. ctx.rng is seeded per id, so these helpers seed their own
rng from (kind, variant) instead. Everything random is drawn before any season branch, so the
summer, autumn and winter meshes of a variant share one shape.

Budgets: nature is 1,500 tris, but there will be thousands on screen, so the targets here are
roughly: grass/flowers < 300, bush/rock < 400, trees 150 (sapling) to ~900 (old). Icosphere ico=1 is 20 tris, 2 is 80, 3 is 320.
"""
import math
import random
import bmesh
from mathutils import Vector, noise
import kit
from kit import C, mix, mul, smooth

GROWTH_STAGES = 4                      # mods/base/mod.json world.trees.stages
STAGE_SCALE = (.3, .55, .8, 1.0)       # overall size per growth stage (sapling .. old)
TAU = 2 * math.pi


def rng(kind, v, salt=""):
    return random.Random(f"{kind}:{v}:{salt}")


# ---------------------------------------------------------------- low-level mesh helpers
def mesh(p, cos, faces, colour, smooth_shade=True):
    """Raw verts + faces (index lists) painted like any kit primitive."""
    vs = [p.bm.verts.new(Vector(c)) for c in cos]
    for f in faces:
        p.bm.faces.new([vs[i] for i in f])
    p.paint(vs, colour, smooth_shade)
    return vs


def blob(p, loc, r, colour, scale=(1, 1, 1), ico=1, jitter=0.0, seed=0, chops=(), floor=None,
         smooth_shade=True, cut=None):
    """Icosphere, jittered by noise (relative to its size), then optionally chopped flat by planes
    (normal, distance as a fraction of r) for crisp rock facets, flattened at z=floor, and sliced
    off cleanly at z=cut with a capped flat top (a quarry cut)."""
    c = Vector(loc)
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=ico, radius=r, matrix=kit.mat(loc, (0, 0, 0), scale))
    off = Vector((seed * 7.13, seed * 3.31, seed * 1.7))
    for v in tmp.verts:
        d = v.co - c
        if jitter:
            d *= 1 + jitter * noise.noise(d / max(r, .05) * 1.2 + off)
        for n, dist in chops:
            k = d.dot(n) - dist * r
            if k > 0:
                d -= n * k
        v.co = c + d
    # slice cleanly (no squashed faces): the floor drops the part under ground, the cut the top
    for z, no in ((floor, (0, 0, -1)), (cut, (0, 0, 1))):
        if z is None or not any((v.co.z - z) * no[2] > 0 for v in tmp.verts):
            continue
        geom = tmp.verts[:] + tmp.edges[:] + tmp.faces[:]
        bmesh.ops.bisect_plane(tmp, geom=geom, plane_co=(0, 0, z), plane_no=no, clear_outer=True)
        edges = [e for e in tmp.edges if e.is_boundary]
        if edges:
            res = bmesh.ops.holes_fill(tmp, edges=edges, sides=0)
            bmesh.ops.triangulate(tmp, faces=res["faces"], quad_method='BEAUTY', ngon_method='EAR_CLIP')
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces[:])
    mp = {t: p.bm.verts.new(t.co) for t in tmp.verts}
    for f in tmp.faces:
        p.bm.faces.new([mp[t] for t in f.verts])
    tmp.free()
    vs = list(mp.values())
    p.paint(vs, colour, smooth_shade)
    return vs


def blade(p, base, tip, w, colour):
    """A thin closed wedge (4 tris): grass blade, reed leaf, flower stem. Reads from every side."""
    b, t = Vector(base), Vector(tip)
    d = t - b
    d.z = 0
    if d.length < 1e-4:
        d = Vector((1, 0, 0))
    side = Vector((-d.y, d.x, 0)).normalized() * w / 2
    back = d.normalized() * -w * .3
    return mesh(p, [b - side, b + side, b + back, t], [(0, 1, 3), (1, 2, 3), (2, 0, 3), (0, 2, 1)],
                colour, smooth_shade=True)


def rand_chops(r, n, lo=.55, hi=.85, up_bias=.4):
    out = []
    for _ in range(n):
        a = r.uniform(0, TAU)
        z = r.uniform(-.2, 1) * up_bias + r.uniform(-.3, .3)
        out.append((Vector((math.cos(a), math.sin(a), z)).normalized(), r.uniform(lo, hi)))
    return out


# ---------------------------------------------------------------- leafy (broadleaf) tree
AUTUMN = (  # (low, mid, high) per tree; picked per variant so a forest mixes
    ("au_dark", "au", "au_light"),         # orange
    ("au", "au_light", "meadow_yellow"),   # yellow
    ("bark_dark", "au_dark", "au"),        # red-brown
    ("leaf_dark", "au", "au_light"),       # still turning
)


def bare_wood(co, n):
    """Winter bark: dark, with snow lying on the up-facing side of limbs."""
    c = mix(C["bark_dark"], C["bark"], .1)
    return mix(c, C["snow"], .95 * smooth(.45, .7, n.z)) if co.z > .25 else c


def bare_tree(p, r, stage, s, th, tr, lean, top, blobs):
    """Winter broadleaf: each canopy blob gets a limb that forks, ending in a fan of fine twigs that
    fills the blob's volume, so the round crown silhouette survives; small snow caps sit in big forks."""
    depth = (1, 2, 2, 2)[stage]

    def branch(p0, p1, r0, d):
        p.limb(tuple(p0), tuple(p1), r0, r0 * (.62 if d else .45), seg=5 if r0 > .03 else 4, colour=bare_wood)
        if d == 0:
            return
        L = (p1 - p0).length
        dirv = (p1 - p0).normalized()
        side = Vector((-dirv.y, dirv.x, 0))
        if side.length < 1e-3:
            side = Vector((1, 0, 0))
        side.normalize()
        rot = r.uniform(0, TAU)
        kids = 3 if d == 1 else 2       # the last fork fans out into three fine twigs
        for j in range(kids):
            ang = rot + j * TAU / kids
            off = side * math.cos(ang) + dirv.cross(side) * math.sin(ang)
            nd = (dirv + off * r.uniform(.5, .8) + Vector((0, 0, r.uniform(.15, .4)))).normalized()
            branch(p1, p1 + nd * L * r.uniform(.75, .95), max(.006, r0 * .58), d - 1)
        if r0 > .045 * s and r.random() < .45:      # a small snow cap in a big fork
            blob(p, tuple(p1 + Vector((0, 0, r0 * .7))), r0 * 1.2, C["snow"], scale=(1.3, 1.3, .4), ico=1)
    for i, (bx, by, bz, br) in enumerate(blobs):
        z0 = th * r.uniform(.68, .92) if i else th * .97
        p0 = Vector((0, 0, z0)) + lean * z0
        centre = top + Vector((bx, by, bz)) * s
        # first fork about two thirds of the way to the blob centre; the forks reach its surface
        p1 = p0.lerp(centre, .55)
        branch(p0, p1, max(.014, tr * .5), depth)


def tree_leafy(a, stage):
    p, v, season = a.p, a.variant, a.season
    r = rng("tree-leafy", v)
    shape = ("round", "tall", "wide", "round", "wide", "tall")[v % 6]
    s = STAGE_SCALE[stage] * r.uniform(.9, 1.08)
    th = r.uniform(1.0, 1.2) * (1.15 if shape == "tall" else 1.0) * s * (1.25 if stage == 0 else 1)
    tr = (.05 / s if stage == 0 else .17) * s * (1.25 if stage == 3 else 1)
    lean = Vector((r.uniform(-.09, .09), r.uniform(-.09, .09), 0))
    top = Vector((0, 0, th)) + lean * th
    # canopy blobs in units of s, around the trunk top: (dx, dy, dz, radius)
    main_r = {"round": .74, "tall": .6, "wide": .7}[shape]
    blobs = [(0, 0, .48, main_r)]
    n_extra = (1, 2, 3, 4)[stage] + (1 if shape == "wide" and stage else 0)
    a0 = r.uniform(0, TAU)
    for i in range(n_extra):
        ang = a0 + i * TAU / n_extra + r.uniform(-.4, .4)
        dist = r.uniform(.36, .5) * (1.3 if shape == "wide" else .85 if shape == "tall" else 1)
        dz = r.uniform(.1, .5) + (.25 if shape == "tall" else 0)
        blobs.append((math.cos(ang) * dist, math.sin(ang) * dist, dz, r.uniform(.4, .52)))
    if shape == "tall" and stage:
        blobs.append((r.uniform(-.1, .1), r.uniform(-.1, .1), 1.05, .46))
    seeds = [r.randrange(1000) for _ in blobs]
    tints = [r.uniform(-1, 1) for _ in blobs]
    autumn = AUTUMN[(v + r.randrange(2)) % len(AUTUMN)]
    green_shift = r.uniform(0, .3)
    twig = [(r.uniform(.6, .9), r.uniform(-.6, .6), r.uniform(.55, .95)) for _ in blobs]

    def bark(co, n):
        return mix(C["bark_dark"], C["bark"], smooth(0, th * .6, co.z) * .8 + .2 * max(0, n.z))

    # trunk + root flare
    winter = season == "winter"
    p.limb((0, 0, -.04), tuple(top), tr, tr * (.45 if winter else .6), seg=6 if stage else 5,
           colour=bare_wood if winter else bark)
    if stage:
        p.cyl(tr * 1.35, tr * .85, .1 * s, loc=(0, 0, .05 * s), seg=6, colour=C["bark_dark"])

    if season == "winter":  # bare: forked limbs into each canopy blob, a snow on top
        bare_tree(p, rng("tree-leafy-winter", v), stage, s, th, tr, lean, top, blobs)
        return

    if season == "autumn":
        lo, mid, hi = (C[k] for k in autumn)
        alt = C["au_dark"] if autumn[1] != "au_dark" else C["au_light"]
    else:
        lo = mix(C["leaf_dark"], C["pine_dark"], green_shift)
        mid, hi = C["leaf"], mix(C["leaf_light"], C["meadow_yellow"], green_shift * .5)
        alt = C["leaf_dark"]

    if stage >= 2:  # a couple of visible boughs under the canopy
        for i in (1, 2):
            if i < len(blobs):
                bx, by, bz, _ = blobs[i]
                z0 = th * .75
                p.limb(tuple(Vector((0, 0, z0)) + lean * z0), tuple(top + Vector((bx, by, bz * .5)) * s),
                       tr * .45, tr * .25, seg=5, colour=bark)

    zbot, ztop = th - .3 * s, th + 1.5 * s
    for i, (bx, by, bz, br) in enumerate(blobs):
        tint = tints[i]

        def leafcol(co, n, tint=tint):
            t = smooth(zbot, ztop, co.z)
            up = max(0.0, n.z)
            c = mix(lo, mid, t * 1.25 + .1)
            c = mix(c, hi, max(0.0, up * t - .2) * 1.5)
            return mix(c, alt, max(0.0, tint) * .25)
        big = i == 0 and stage >= 2
        blob(p, tuple(top + Vector((bx, by, bz)) * s), br * s, leafcol, ico=3 if big else 2,
                 jitter=.14, seed=seeds[i])


# ---------------------------------------------------------------- conifers
def tier(p, base, r, h, seg, droop, rr, colour):
    """One bough tier: a star-shaped skirt (2*seg rim verts: drooping tips and tucked notches),
    a slightly convex mid ring, apex, and a recessed underside. 8*seg tris."""
    tw = rr.uniform(0, TAU)
    rim, midr = [], []
    for i in range(seg * 2):
        ang = tw + i * math.pi / seg
        tip = i % 2 == 0
        rad = r * (rr.uniform(.9, 1.08) if tip else .74)
        z = -droop * rr.uniform(.7, 1.25) if tip else h * .05
        rim.append(base + Vector((math.cos(ang) * rad, math.sin(ang) * rad, z)))
        midr.append(base + Vector((math.cos(ang) * rad * .6, math.sin(ang) * rad * .6, h * .42)))
    apex = base + Vector((rr.uniform(-.03, .03) * r, rr.uniform(-.03, .03) * r, h))
    under = base + Vector((0, 0, h * .2))
    n = seg * 2
    cos = rim + midr + [apex, under]
    A, U = 2 * n, 2 * n + 1
    faces = []
    for i in range(n):
        j = (i + 1) % n
        faces.append((i, j, n + j, n + i))
        faces.append((n + i, n + j, A))
        faces.append((j, i, U))
    return mesh(p, cos, faces, colour, smooth_shade=True)


CONIFER = {
    #            radius, height, bare trunk, tiers per stage, seg, droop, colours (low, high)
    "pine":   dict(R=1.0, H=3.3, trunk=.42, tiers=(2, 3, 4, 5), seg=7, droop=.13,
                   lo="pine_dark", hi="pine"),
    "spruce": dict(R=.68, H=4.1, trunk=.28, tiers=(3, 4, 6, 7), seg=6, droop=.22,
                   lo="pine_dark", hi="pine"),
}


def conifer(a, stage, kind):
    p, v, season = a.p, a.variant, a.season
    cf = CONIFER[kind]
    r = rng("tree-" + kind, v)
    look = ("full", "slim", "full", "sparse", "slim", "full")[v % 6]
    s = STAGE_SCALE[stage] * r.uniform(.9, 1.1)
    R = cf["R"] * s * r.uniform(.9, 1.08) * {"full": 1.0, "slim": .84, "sparse": .95}[look]
    H = cf["H"] * s * r.uniform(.9, 1.1) * {"full": 1.0, "slim": 1.06, "sparse": .98}[look]
    n = cf["tiers"][stage] - (1 if look == "sparse" and stage >= 2 else 0)
    z0 = cf["trunk"] * s * (1.4 if look == "sparse" else 1)
    lean = Vector((r.uniform(-.04, .04), r.uniform(-.04, .04), 0))
    tier_rngs = [random.Random(r.randrange(1 << 30)) for _ in range(n)]
    jit = [(r.uniform(-.04, .04), r.uniform(-.04, .04), r.uniform(.92, 1.08)) for _ in range(n)]
    snow_seed = r.uniform(0, 50)
    winter = season == "winter"
    lo, hi = C[cf["lo"]], C[cf["hi"]]
    if kind == "spruce":   # darker, bluer, so the north reads differently from a pine stand
        lo, hi = mix(lo, C["water_deep"], .12), mix(lo, hi, .55)
    if season == "autumn":  # evergreen, just a touch duller
        hi = mix(hi, C["moss"], .2)

    tr = max(.04, (.12 if kind == "pine" else .1) * s)
    p.limb((0, 0, -.04), tuple(Vector((0, 0, H * .8)) + lean * H * .8), tr, tr * .4, seg=6,
           colour=lambda co, nn: mix(C["bark_dark"], C["bark"], .3 + .5 * max(0, nn.z)))
    if stage:
        p.cyl(tr * 1.6, tr * .8, .12 * s, loc=(0, 0, .06 * s), seg=6, colour=C["bark_dark"])

    span = H - z0
    step = span * .8 / n
    for i in range(n):
        t = i / n
        base = Vector((jit[i][0] * s, jit[i][1] * s, z0 + step * i)) + lean * (z0 + step * i)
        h = (H - (z0 + step * i)) if i == n - 1 else step * 2.0
        rad = R * (1 - .72 * t) * jit[i][2]
        zt0, ht = base.z, h

        def col(co, nn, zt0=zt0, ht=ht, t=t):
            f = (co.z - zt0) / ht              # 0 at the rim, 1 at the apex
            c = mix(lo, hi, .2 + .55 * smooth(0, 1, f) + .25 * t)
            if nn.z < -.1:                    # underside
                return mul(lo, .72)
            if winter:
                k = noise.noise(co * 3.1 + Vector((snow_seed, 0, 0)))
                amt = smooth(.14, .34, f + .2 * k) * smooth(.05, .3, nn.z)
                c = mix(c, C["snow"], .97 * amt)
            return c
        tier(p, base, rad, h, cf["seg"], cf["droop"] * s, tier_rngs[i], col)


# ---------------------------------------------------------------- felled stump
def stump(a):
    p, r, v = a.p, rng("stump", a.variant), a.variant
    leafy = v % 2 == 0
    rad = (.21 if leafy else .16) * r.uniform(.85, 1.15)
    h = r.uniform(.18, .3)
    roots = [(r.uniform(0, TAU), r.uniform(1.5, 1.9)) for _ in range(3 + v % 2)]
    old = v % 4 == 3

    def side(co, n):
        if n.z > .9:
            return mix(C["log_end"], C["plank_dark"], .35 if old else 0)
        c = C["bark"] if leafy else mix(C["bark"], C["au_dark"], .18)   # pine bark is redder
        return mix(C["bark_dark"], c, smooth(0, h, co.z))
    p.cyl(rad, rad * .9, h, loc=(0, 0, h / 2), seg=8, colour=side)
    p.cyl(rad * .5, rad * .5, .012, loc=(0, 0, h + .004), seg=7,
          colour=mix(C["log_end"], C["plank_dark"], .5 if old else .3))   # heartwood
    for ang, ln in roots:
        d = Vector((math.cos(ang), math.sin(ang), 0))
        p.limb(tuple(d * rad * .5 + Vector((0, 0, h * .35))), tuple(d * rad * ln + Vector((0, 0, -.01))),
               rad * .38, .03, seg=5, colour=C["bark_dark"])
    if not old:  # fresh chips around a newly felled stump
        for _ in range(4):
            ang, dd = r.uniform(0, TAU), r.uniform(rad * 1.5, rad * 3)
            p.box((.07, .04, .015), loc=(math.cos(ang) * dd, math.sin(ang) * dd, .008),
                  rot=(0, 0, r.uniform(0, 3)), colour=C["log_end"])
    else:        # an old stump: weathered, mossy top
        blob(p, (rad * .3, -rad * .2, h + .01), rad * .45, C["moss"], scale=(1, 1, .3), ico=2)


# ---------------------------------------------------------------- bush
def bush(a):
    p, v, season = a.p, a.variant, a.season
    r = rng("bush", v)
    kind = ("round", "low", "tall", "juniper", "round", "low")[v % 6]
    s = r.uniform(.85, 1.15)
    n = {"round": 4, "low": 5, "tall": 4, "juniper": 4}[kind]
    blobs = []
    for i in range(n):
        ang = i * TAU / n + r.uniform(-.4, .4)
        dist = {"round": .22, "low": .34, "tall": .16, "juniper": .14}[kind] * r.uniform(.8, 1.2)
        rad = {"round": .32, "low": .27, "tall": .26, "juniper": .24}[kind] * r.uniform(.85, 1.15)
        z = {"round": .26, "low": .17, "tall": .28 + .22 * (i % 2), "juniper": .2 + .22 * i}[kind]
        blobs.append((math.cos(ang) * dist * s, math.sin(ang) * dist * s, z * s, rad * s, r.randrange(1000)))
    jun = [(random.Random(r.randrange(1 << 30)), r.uniform(.9, 1.1)) for _ in range(3)]
    berries = kind == "round" and v % 2 == 0
    twigs = [(r.uniform(0, TAU), r.uniform(.2, .45), r.uniform(.3, .6)) for _ in range(11)]
    evergreen = kind == "juniper"

    if season == "winter" and not evergreen:   # bare twigs
        for ang, out, up in twigs:
            d = Vector((math.cos(ang), math.sin(ang), 0))
            end = (d * out + Vector((0, 0, up))) * s * (1.3 if kind == "tall" else 1)
            twc = lambda co, n: mix(C["bark_dark"], C["bark"], co.z * 2)
            p.limb((0, 0, 0), tuple(end), .018, .006, seg=4, colour=twc)
            side = Vector((-d.y, d.x, 0)) * .12 * s
            p.limb(tuple(end * .55), tuple(end * .85 + side + Vector((0, 0, .08 * s))), .01, .005, seg=3, colour=twc)
        return
    if evergreen:
        lo, hi = C["pine_dark"], mix(C["pine"], C["moss"], .25)
    elif season == "autumn":
        lo, hi = ((C["au_dark"], C["au"]), (C["au"], C["au_light"]))[v % 2]
    else:
        lo, hi = C["leaf_dark"], mix(C["leaf"], C["leaf_light"], .5)

    def col(co, n):
        c = mix(lo, hi, .25 + .65 * max(0.0, n.z) * smooth(0, .5 * s, co.z))
        if season == "winter" and n.z > .3:
            k = noise.noise(co * 4.0 + Vector((v * 3.3, 0, 0)))
            c = mix(c, C["snow"], .9 * smooth(.3, .7, n.z + .3 * k))
        return c
    if evergreen:
        for i, (tr_rng, k) in enumerate(jun):
            t = i / 3
            h = .5 * s * (1 - .25 * t)
            z0 = .02 + .3 * s * i

            def jcol(co, n, z0=z0, h=h, t=t):
                f = (co.z - z0) / h
                c = mix(lo, hi, .2 + .6 * f + .2 * t)
                if n.z < -.1:
                    return mul(lo, .72)
                if season == "winter":
                    k = noise.noise(co * 5.0 + Vector((v * 3.3, 0, 0)))
                    c = mix(c, C["snow"], .97 * smooth(.18, .4, f + .2 * k) * smooth(.05, .3, n.z))
                return c
            tier(p, Vector((0, 0, z0)), .42 * s * (1 - .3 * t) * k, h, 6, .05 * s, tr_rng, jcol)
        return
    for x, y, z, rr, sd in blobs:
        blob(p, (x, y, z), rr, col, scale=(1, 1, .85 if kind != "tall" else 1.1), ico=2, jitter=.18, seed=sd,
             floor=0.0)
    if berries and season == "summer":
        for _ in range(6):
            x, y, z, rr, _ = blobs[r.randrange(len(blobs))]
            ang = r.uniform(0, TAU)
            p.sphere(.035, loc=(x + math.cos(ang) * rr * .9, y + math.sin(ang) * rr * .9, z + rr * .3),
                     colour=C["roof_tile"], ico=1, smooth_shade=False)


# ---------------------------------------------------------------- small rock
def rock_col(moss_amt, seed):
    def rc(co, n):
        k = noise.noise(co * 3.5 + Vector((seed, 0, 0)))
        c = mix(C["stone_dark"], C["stone"], .05 + .5 * max(0, n.z) + .25 * k)
        if moss_amt and n.z > .1:
            c = mix(c, C["moss"], moss_amt * smooth(.2, .65, n.z + .5 * k))
        return c
    return rc


def rock(a):
    p, v = a.p, a.variant
    r = rng("rock", v)
    kind = ("boulder", "pair", "slab", "standing", "cluster", "boulder")[v % 6]
    moss = (0, .7, .3, 0, .5, .8)[v % 6]
    rc = rock_col(moss, v * 5.1)
    s = r.uniform(.85, 1.15)
    parts = {
        "boulder": [((0, 0, .12), .42, (1.2, 1, .75))],
        "pair": [((-.12, 0, .1), .36, (1.1, 1, .8)), ((.28, .12, .06), .22, (1, 1.1, .8))],
        "slab": [((0, 0, .04), .45, (1.4, 1, .32))],
        "standing": [((0, 0, .3), .3, (.8, .7, 1.45)), ((.25, -.15, .04), .14, (1, 1, .7))],
        "cluster": [((-.15, .05, .06), .24, (1, 1, .8)), ((.15, -.08, .05), .2, (1.1, 1, .8)),
                    ((.05, .22, .04), .16, (1, 1, .9))],
    }[kind]
    for i, (loc, rad, sc) in enumerate(parts):
        rot_sc = tuple(x * r.uniform(.9, 1.1) for x in sc)
        blob(p, tuple(Vector(loc) * s), rad * s, rc, scale=rot_sc, ico=2, jitter=.2, seed=r.randrange(1000),
             chops=rand_chops(r, 3), floor=-.04, smooth_shade=False)


# ---------------------------------------------------------------- quarry stone outcrop
DEPLETION = 4    # full, worked, half gone, rubble


def outcrop(a, stage):
    """A natural crag of layered grey rock. Quarrying cuts it down in flat benches: each depletion
    stage lowers the cut, so the pale fresh-cut tops and the chips around show the work, and the
    last stage is a low stump of rock in rubble. Stays clearly not a pile of stone goods."""
    p, v = a.p, a.variant
    r = rng("stone-outcrop", v)
    yaw = r.uniform(0, TAU)
    ax = Vector((math.cos(yaw), math.sin(yaw), 0))
    H = r.uniform(1.35, 1.6)
    crags = [((0, 0, H * .32), .95, (1.15, .85, H * .8), r.randrange(1000), rand_chops(r, 4, .62, .85, .2))]
    for i in range(r.randint(3, 4)):   # lower boulders leaning on the main crag
        ang = yaw + (i - 1.5) * 1.2 + r.uniform(-.3, .3)
        d = Vector((math.cos(ang), math.sin(ang), 0)) * r.uniform(.75, 1.0)
        sz = r.uniform(.4, .55)
        crags.append(((d.x, d.y, sz * .35), sz, (1.2, 1, r.uniform(.8, 1.15)), r.randrange(1000),
                      rand_chops(r, 3, .6, .85, .3)))
    strata = r.uniform(14, 20)
    moss_seed = r.uniform(0, 40)
    step_side = 1 if r.random() < .5 else -1
    chips = [(r.uniform(0, TAU), r.uniform(.75, 1.4), r.uniform(.06, .12), r.randrange(1000)) for _ in range(16)]
    cut = (None, H * .72, H * .45, H * .16)[stage]

    def ceil(co):          # flat quarry benches: boulders on one side are cut a step lower
        if cut is None:
            return 99.0
        return cut - (.22 if co.dot(ax) * step_side > .3 and stage < 3 else 0)

    def col(co, n):
        k = noise.noise(co * 2.4 + Vector((moss_seed, 0, 0)))
        band = .5 + .5 * math.sin(co.z * strata + k * 1.5)
        c = mix(C["stone_dark"], C["stone"], .15 + .45 * max(0, n.z) + .25 * band + .1 * k)
        if cut is not None and n.z > .9 and co.z > ceil(co) - .3:
            return mix(C["stone_block"], C["stone"], .4 + .2 * k)        # fresh cut
        if n.z > .35:
            c = mix(c, C["moss"], (.75 if stage == 0 else .4) * smooth(.45, .9, n.z + .4 * k))
        return c
    for i, (loc, rad, sc, sd, ch) in enumerate(crags):
        # each block its own cut height: coplanar overlapping caps would z-fight
        blob(p, loc, rad, col, scale=sc, ico=3 if rad > .9 else 2, jitter=.18, seed=sd, chops=ch,
             floor=-.04, cut=None if cut is None else ceil(Vector(loc)) - .045 * i, smooth_shade=False)
    nchips = (2, 7, 11, 16)[stage]
    for ang, dist, sz, sd in chips[:nchips]:
        blob(p, (math.cos(ang) * dist, math.sin(ang) * dist * .85, sz * .2), sz,
             lambda co, n: mix(C["stone"], C["stone_block"], .3 + .5 * max(0, n.z)), scale=(1.2, 1, .6),
             ico=1, jitter=.1, seed=sd, floor=0.0, smooth_shade=False)


# ---------------------------------------------------------------- grass, flowers, reeds
def grass_cols(season, dry=0.0):
    if season == "winter":
        return C["thatch_dark"], mix(C["thatch"], C["plaster_shade"], .3)
    if season == "autumn":
        return C["grass_dark"], mix(C["meadow_yellow"], C["thatch"], .45 + .3 * dry)
    return C["grass_dark"], mix(C["grass_light"], C["meadow_yellow"], dry)


def grass_tuft(a):
    p, v, season = a.p, a.variant, a.season
    r = rng("grass-tuft", v)
    kind = ("dense", "tall", "seeded", "dense", "tall", "seeded")[v % 6]
    n = {"dense": 14, "tall": 9, "seeded": 11}[kind]
    hmax = {"dense": .32, "tall": .55, "seeded": .42}[kind] * r.uniform(.85, 1.15)
    dry = r.uniform(0, .35)
    bl = []
    for i in range(n):
        ang = i * TAU / n + r.uniform(-.3, .3)
        rad = r.uniform(.02, .12)
        hh = hmax * r.uniform(.55, 1.0)
        lean = r.uniform(.15, .45) * hh
        bl.append((ang, rad, hh, lean, r.uniform(.035, .05)))
    heads = [r.random() < .5 for _ in bl]
    lo, hi = grass_cols(season, dry)
    winter = season == "winter"
    for (ang, rad, hh, lean, w), head in zip(bl, heads):
        if winter:
            hh *= .7
            lean *= 1.6
        d = Vector((math.cos(ang), math.sin(ang), 0))
        base = d * rad
        tip = d * (rad + lean) + Vector((0, 0, hh))
        blade(p, base, tip, w, lambda co, nn, hh=hh: mix(lo, hi, smooth(0, hh, co.z) * .9 + .1))
        if kind == "seeded" and head and not winter:
            p.cyl(.018, .008, .07, loc=tuple(tip + Vector((0, 0, .03))), seg=4,
                  colour=mix(C["grain"], C["thatch"], .5 if season == "autumn" else .1))


FLOWER = ("snow", "grain", "poppy", "cornflower", "pink", "mixed")


def flower_colour(name, r):
    if name == "mixed":
        name = r.choice(FLOWER[:-1])
    return {
        "snow": C["snow"],
        "grain": C["grain"],
        "poppy": mix(C["roof_tile"], C["au_dark"], .2),
        "cornflower": mix(C["water"], C["snow"], .2),
        "pink": mix(C["roof_tile"], C["plaster"], .55),
    }[name]


def flowers(a):
    p, v, season = a.p, a.variant, a.season
    r = rng("flowers", v)
    kind = FLOWER[v % len(FLOWER)]
    n = r.randint(6, 9)
    fl = []
    for i in range(n):
        ang, dist = r.uniform(0, TAU), .4 * math.sqrt(r.random())
        fl.append((math.cos(ang) * dist, math.sin(ang) * dist, r.uniform(.15, .26), r.uniform(-.04, .04),
                   r.uniform(-.04, .04), flower_colour(kind, r), r.random()))
    leaves = [(r.uniform(0, TAU), r.uniform(0, .3), r.uniform(.08, .16)) for _ in range(6)]
    stem = mix(C["leaf_dark"], C["grass_dark"], .5)
    if season == "winter":
        stem = C["thatch_dark"]
    elif season == "autumn":
        stem = mix(stem, C["thatch"], .5)
    for ang, dist, hh in leaves:
        if season == "winter":
            continue
        d = Vector((math.cos(ang), math.sin(ang), 0))
        lo, hi = grass_cols(season)
        blade(p, d * dist, d * (dist + .08) + Vector((0, 0, hh)), .05,
              lambda co, nn, hh=hh: mix(lo, hi, smooth(0, hh, co.z)))
    for x, y, hh, lx, ly, col, k in fl:
        if season == "winter" and k > .6:
            continue
        top = Vector((x + lx, y + ly, hh))
        blade(p, (x, y, 0), tuple(top), .022, stem)
        if season == "summer" or (season == "autumn" and k < .4):
            if season == "autumn":
                col = mix(col, C["thatch"], .35)
            p.cyl(.05, .035, .025, loc=tuple(top + Vector((0, 0, .01))), seg=5, colour=col, smooth_shade=False)
            centre = C["au"] if kind in ("snow", "pink") else C["bark_dark"] if kind == "poppy" else C["grain"]
            p.cyl(.018, .012, .02, loc=tuple(top + Vector((0, 0, .027))), seg=4, colour=centre, smooth_shade=False)
        else:  # seed head
            p.sphere(.025, loc=tuple(top + Vector((0, 0, .015))), colour=C["bark"] if season == "winter" else C["thatch_dark"],
                     ico=1, smooth_shade=False)


def reeds(a):
    p, v, season = a.p, a.variant, a.season
    r = rng("reeds", v)
    n = (13, 17, 11, 15)[v % 4]
    spread = (.35, .45, .28, .4)[v % 4] * r.uniform(.9, 1.1)
    st = []
    for i in range(n):
        ang, dist = r.uniform(0, TAU), spread * math.sqrt(r.random())
        hh = r.uniform(.75, 1.35)
        st.append((math.cos(ang) * dist, math.sin(ang) * dist, hh, r.uniform(-.12, .12), r.uniform(-.12, .12),
                   r.random() < .35, r.random(), r.uniform(0, TAU)))
    if season == "winter":
        lo, hi = mix(C["thatch_dark"], C["bark"], .3), mix(C["thatch"], C["plaster_shade"], .4)
    elif season == "autumn":
        lo, hi = mix(C["grass_dark"], C["thatch_dark"], .5), C["thatch"]
    else:
        lo, hi = C["grass_dark"], mix(C["leaf_light"], C["meadow_yellow"], .35)
    for x, y, hh, lx, ly, cat, k, la in st:
        if season == "winter" and k < .4:      # broken, bent stalks
            hh *= .6
            lx, ly = lx * 3, ly * 3
        top = Vector((x + lx, y + ly, hh))
        blade(p, (x, y, 0), tuple(top), .035, lambda co, nn, hh=hh: mix(lo, hi, smooth(0, hh, co.z)))
        if cat:
            c = mix(C["bark"], C["bark_dark"], .4) if season != "winter" else mix(C["thatch"], C["plaster"], .4)
            p.cyl(.03, .028, .15, loc=tuple(Vector((x, y, 0)).lerp(top, .82)), seg=5, colour=c)
        elif k > .6 and season != "winter":   # a long arching leaf
            d = Vector((math.cos(la), math.sin(la), 0))
            blade(p, (x, y, 0), tuple(Vector((x, y, 0)) + d * .35 + Vector((0, 0, hh * .6))), .05,
                  lambda co, nn: mix(lo, hi, smooth(0, .8, co.z)))
