"""The raiders' camp (batch 10b, worker C): raider-camp and raider-camp-burnt.

Both ids share one seeded layout per variant (`Layout`), so variant k of the burnt camp is the same camp
after the fire: same tents, same palisade gaps, same pole.

Plan (kit metres, before mirroring; front = -y, the open side):
  back        two or three hide tents or lean-tos round the fire, a stake palisade behind them
  middle      the fire pit, just behind the heap so its light falls on it
  front left  bare trampled ground: out_0..out_5, where the game stacks the stolen goods
  front right the way in (door, entry), with the rag-and-antler pole beside it
Raiders own no player colour: hide, soot, grey poles and dark-red rags only.
"""
import math, random
from mathutils import Vector, noise
import kit
from kit import C, mix, mul, smooth
from parts import goods as gd

TAU = math.tau
FIRE = (.2, .3)
HEAP = [(-1.35, -.62), (-.65, -.62), (.05, -.62), (-1.35, -1.28), (-.65, -1.28), (.05, -1.28)]
DOOR = (.95, -1.0)
ENTRY = (1.05, -1.95)
POLE = (2.02, -.98)


# ================================================================ colours
def _n(co, k, o=0.0):
    return noise.noise(co * k + kit.NOISE_OFS + Vector((o, 3.1, o * .7)))


def smoked_hide(tone, top):
    """Greasy hide, blackened towards the smoke-hole: darker and greyer than the hides good."""
    base = mix(mix(C["hide"], C["boots"], .55), C["stone_dark"], .22 + .2 * tone)

    def col(co, nn):
        c = mix(base, C["soot"], .12 + .5 * smooth(.45, 1.0, co.z / top))
        return mul(c, 1 + .3 * _n(co, 2.6, tone * 9))
    return col


def pole_wood(co, nn):
    return mix(mix(C["beam"], C["stone_dark"], .5), C["soot"], .2 + .25 * _n(co, 3.0, 2.0))


def stake_wood(co, nn):
    c = mix(C["bark"], C["stone_dark"], .5)
    return mix(mul(c, .8 + .35 * _n(co, 2.2, 5.0)), C["soot"], .25)


def char(co, nn):
    return mix(C["coal"], C["charcoal"], .35 + .5 * _n(co, 5.0, 4.0))


def char_pale(co, nn):
    """Charred timber with ash on the faces that look up."""
    return mix(char(co, nn), C["smoke"], .35 * max(0.0, nn.z))


RAG = mix(C["brick_dark"], C["meat"], .5)


def rag_red(k):
    return mix(RAG, C["soot"], .05 + .22 * k)


# ================================================================ mesh helpers
def sheet(p, f, nu, nv, colour, inner=None, th=.035):
    """A closed thin shell over f(u, v) -> point, u and v in 0..1: hide, rag or ash with two sides."""
    P = [[Vector(f(i / nu, j / nv)) for j in range(nv + 1)] for i in range(nu + 1)]

    def normal(i, j):
        du = P[min(i + 1, nu)][j] - P[max(i - 1, 0)][j]
        dv = P[i][min(j + 1, nv)] - P[i][max(j - 1, 0)]
        n = du.cross(dv)
        return n.normalized() if n.length > 1e-6 else Vector((0, 0, 1))
    A = [[p.bm.verts.new(P[i][j]) for j in range(nv + 1)] for i in range(nu + 1)]
    B = [[p.bm.verts.new(P[i][j] - normal(i, j) * th) for j in range(nv + 1)] for i in range(nu + 1)]
    F = p.bm.faces.new
    for i in range(nu):
        for j in range(nv):
            F((A[i][j], A[i + 1][j], A[i + 1][j + 1], A[i][j + 1]))
            F((B[i][j], B[i][j + 1], B[i + 1][j + 1], B[i + 1][j]))
    for i in range(nu):
        F((A[i][0], B[i][0], B[i + 1][0], A[i + 1][0]))
        F((A[i][nv], A[i + 1][nv], B[i + 1][nv], B[i][nv]))
    for j in range(nv):
        F((A[0][j], A[0][j + 1], B[0][j + 1], B[0][j]))
        F((A[nu][j], B[nu][j], B[nu][j + 1], A[nu][j + 1]))
    av, bv = [x for r in A for x in r], [x for r in B for x in r]
    p.paint(av + bv, colour, False)
    if inner is not None:       # the underside is painted last: the rim shares its corners
        ids = set(bv)
        for fc in {fc for x in bv for fc in x.link_faces}:
            if all(x in ids for x in fc.verts):
                for l in fc.loops:
                    l[p.col] = (*inner, 1.0)


class Frame:
    """Local tent axes: x across, y towards the back, turned by yaw (0 = opening faces the front)."""
    def __init__(self, x, y, yaw):
        self.o, self.c, self.s = Vector((x, y, 0)), math.cos(yaw), math.sin(yaw)

    def __call__(self, u, v, z):
        return self.o + Vector((u * self.c - v * self.s, u * self.s + v * self.c, z))


# ================================================================ layout shared by both states
class Layout:
    def __init__(self, v):
        r = self.r = random.Random(f"raider-camp:{v}")
        self.v = v
        self.mirror = v % 2 == 1
        # (kind, x, y, yaw, width, length, height)
        j = lambda k: r.uniform(-k, k)
        big = ("ridge", -1.2 + j(.08), 1.12 + j(.06), .62 + j(.12), 1.5, 1.55, 1.5 + j(.1))
        lean = ("lean", 1.45 + j(.08), .92 + j(.08), -.75 + j(.12), 1.45, 1.05, 1.2 + j(.08))
        ridge2 = ("ridge", 1.4 + j(.08), 1.1 + j(.06), -.62 + j(.12), 1.3, 1.4, 1.3 + j(.08))
        lean2 = ("lean", -1.35 + j(.06), .95 + j(.06), .8 + j(.1), 1.6, 1.1, 1.3 + j(.08))
        small = ("ridge", .12 + j(.08), 1.95 + j(.05), j(.15), 1.0, .95, 1.05)
        self.tents = [[big, lean], [big, ridge2, small], [lean2, ridge2], [big, lean, small],
                      [lean2, ridge2, small], [big, ridge2]][v % 6]
        # palisade: (angle from +x, radius, height, lean); a crooked arc round the back with gaps
        self.stakes = []
        a0, a1 = [(-.02, 3.35), (.15, 3.5), (-.1, 3.2), (.1, 3.45), (-.05, 3.3), (.2, 3.5)][v % 6]
        gap = r.uniform(1.0, 2.1)
        a = a0
        while a < a1:
            if abs(a - gap) > .13:
                self.stakes.append((a, 2.5 + j(.11), r.uniform(.9, 1.5), r.uniform(.05, .24), r.uniform(-.12, .12)))
            a += r.uniform(.075, .125)
        self.pole_h = r.uniform(3.0, 3.3)
        self.pole_lean = (r.uniform(-.1, -.03), r.uniform(0, .07))
        self.tone = r.random()


# ================================================================ shared pieces
def ground(p, seed, rim, mid, rx=2.42, ry=2.25, cy=.1, z=.035, ash=(), rings=5):
    """Trampled bare earth: a very low disc with a ragged edge that dips under the grass.
    ash: (x, y, radius) patches burnt pale, one where each tent stood."""
    seg = 30
    rows = []
    for i in range(1, rings + 1):
        t = i / rings
        row = []
        for k in range(seg):
            a = k * TAU / seg
            e = 1 + (.2 * noise.noise(Vector((math.cos(a) * 1.7, math.sin(a) * 1.7, seed * 3.3)))
                     + .13 * noise.noise(Vector((math.cos(a) * 5, math.sin(a) * 5, seed * 1.3)))) * t
            row.append(p.bm.verts.new((math.cos(a) * rx * t * e, cy + math.sin(a) * ry * t * e,
                                       z - (.075 if i == rings else 0) + .012 * noise.noise(Vector((a, t * 4, seed))))))
        rows.append(row)
    c = p.bm.verts.new((0, cy, z))
    F = p.bm.faces.new
    for k in range(seg):
        F((c, rows[0][k], rows[0][(k + 1) % seg]))
        for i in range(rings - 1):
            F((rows[i][k], rows[i + 1][k], rows[i + 1][(k + 1) % seg], rows[i][(k + 1) % seg]))
    F(list(reversed(rows[-1])))

    def col(co, nn):
        d = math.hypot(co.x / rx, (co.y - cy) / ry) + .22 * _n(co, 1.9, seed)
        c = mix(mid, rim, smooth(.45, .95, d))
        for x, y, rad in ash:
            t = 1 - math.hypot(co.x - x, co.y - y) / rad + .7 * _n(co, 3.4, seed + 2.0)
            c = mix(c, mix(C["charcoal"], C["smoke"], .5), .75 * smooth(.1, .6, t))
        return c
    p.paint([c] + [x for r_ in rows for x in r_], col, True)


def stake(p, a, rad, h, lean, twist, colour, r=.075, tip=True):
    foot = Vector((math.cos(a) * rad, .1 + math.sin(a) * rad * .93, 0))
    out = Vector((math.cos(a + twist * 3), math.sin(a + twist * 3), 0))
    top = foot + out * lean * h + Vector((0, 0, h))
    neck = foot.lerp(top, .7)
    p.limb(tuple(foot - Vector((0, 0, .04))), tuple(neck), r, r * .88, seg=6, colour=colour)
    if tip:
        p.limb(tuple(neck), tuple(top), r * .88, .006, seg=6, colour=colour)
    return foot, neck, top


def rag(p, at, w, l, drift, k, colour=None):
    """A torn strip of cloth hanging from a point, blown a little to one side, with a ragged tip."""
    at, drift = Vector(at), Vector(drift)
    side = Vector((-drift.y, drift.x, 0)).normalized() if drift.length > 1e-4 else Vector((1, 0, 0))

    def f(u, v):
        ww = w * (1 - .45 * v)
        return at + side * ((u - .5) * ww + .03 * math.sin(v * 5 + k)) + drift * v * (1 + .4 * math.sin(v * 4 + k)) \
            + Vector((0, 0, -l * v * (1 - (.22 if (u > .4) == (k % 2 == 0) else 0) * v)))
    sheet(p, f, 2, 4, colour or rag_red((k * .37) % 1), th=.018)


def antlers(p, base, s, yaw, colour):
    """A pair of antlers: two curved beams with tines, no skull."""
    base = Vector(base)
    cx, sx = math.cos(yaw), math.sin(yaw)

    def at(u, v, z):
        return base + Vector((u * cx - v * sx, u * sx + v * cx, z)) * s
    p.limb(tuple(at(-.1, 0, 0)), tuple(at(.1, 0, 0)), .05 * s, .05 * s, seg=5, colour=colour)
    for m in (-1, 1):
        beam = [(m * .08, 0, 0), (m * .3, .06, .16), (m * .46, .02, .42), (m * .42, -.08, .72)]
        for i in range(3):
            p.limb(tuple(at(*beam[i])), tuple(at(*beam[i + 1])), .046 * s * (1 - .22 * i), .046 * s * (.78 - .24 * i),
                   seg=5, colour=colour)
        for q, t in ((1, (m * .5, -.2, .3)), (2, (m * .72, -.06, .62)), (2, (m * .28, .02, .66))):
            p.limb(tuple(at(*beam[q])), tuple(at(*t)), .034 * s, .008 * s, seg=4, colour=colour)


def ring_stones(p, r, soot):
    fx, fy = FIRE
    for i in range(9):
        a = i * TAU / 9 + r.uniform(-.12, .12)
        gd.lump(p, .11, (fx + math.cos(a) * .4, fy + math.sin(a) * .36, .05), (1.2, 1, .8),
                lambda co, nn: mix(C["stone_dark"], C["soot"], soot), seed=r.randrange(999), jitter=.22)


# ================================================================ tents
def ridge_tent(p, t, tone, seed):
    _, x, y, yaw, w, L, h = t
    F = Frame(x, y, yaw)
    hw = w / 2
    hide = smoked_hide(tone, h)

    def skin(u, v):
        s = u * 2 - 1                                   # -1 left hem .. 0 ridge .. 1 right hem
        k = abs(s)
        zz = h * (1 - k) - .07 * math.sin(math.pi * k)          # slack between ridge and hem
        zz -= .13 * math.sin(math.pi * v) * (1 - k) + .1 * v * (1 - k)      # sagging ridge, lower at the back
        hem = .05 * noise.noise(Vector((s * 2, v * 5, seed)))
        return F(s * hw * (1.05 - .1 * v), -L / 2 + L * v + hem, max(.02, zz))
    sheet(p, skin, 8, 5, hide, inner=C["soot"])
    # back wall, and a front flap hanging half open: the rest of the opening is dark
    b = [F(-hw * .93, L / 2 - .05, .02), F(hw * .93, L / 2 - .05, .02), F(0, L / 2 - .05, h * .9)]
    p.prism([tuple(q) for q in b], tuple(F(0, .04, 0) - F(0, 0, 0)), hide)
    d = [F(-hw * .9, -L / 2 + .3, .02), F(hw * .9, -L / 2 + .3, .02), F(0, -L / 2 + .3, h * .86)]
    p.prism([tuple(q) for q in d], tuple(F(0, .03, 0) - F(0, 0, 0)), C["soot"])
    sheet(p, lambda u, v: F(-hw * (1 - v) * (1 - u * .62) - .04 * v, -L / 2 + .02 - .16 * u * (1 - v), .03 + (h - .1) * v),
          3, 4, mul(mix(C["hide"], C["boots"], .45), .85), inner=C["soot"], th=.025)
    # a stitched patch of another hide on each slope
    for m, uu, vv in ((-1, .42, .55), (1, .5, .35)):
        def patch(u, v, m=m, uu=uu, vv=vv):
            q = skin(.5 + m * .5 * (uu + (u - .5) * .34), vv + (v - .5) * .34)
            return q + (F(m * .55, 0, .6) - F(0, 0, 0)) * .035
        sheet(p, patch, 2, 2, mix(C["leather"], C["soot"], .38 if m < 0 else .15), th=.02)
    # crossed poles poking out over both ends
    for e, over in ((-L / 2 + .05, .42), (L / 2 - .08, .3)):
        zt = h - (.1 if e > 0 else 0)
        for m in (-1, 1):
            foot, apex = F(m * hw * 1.02, e, 0), F(0, e, zt)
            p.limb(tuple(foot), tuple(apex + (apex - foot).normalized() * over), .042, .03, seg=5, colour=pole_wood)
    p.limb(tuple(F(0, -L / 2 - .18, h + .02)), tuple(F(0, L / 2 + .12, h - .1)), .035, .035, seg=5, colour=pole_wood)


def lean_to(p, t, tone, seed):
    _, x, y, yaw, w, L, h = t
    F = Frame(x, y, yaw)
    hw = w / 2
    hide = smoked_hide(tone, h * 1.1)

    def skin(u, v):                                     # v: 0 front edge (high) .. 1 back hem on the ground
        z = h * (1 - v) ** .85 - .1 * math.sin(math.pi * v) - .07 * math.sin(math.pi * u) * (1 - v)
        return F((u - .5) * w * 1.08, -L / 2 - .1 + (L + .15) * v + .05 * noise.noise(Vector((u * 4, v * 3, seed))), max(.02, z))
    sheet(p, skin, 5, 6, hide, inner=C["soot"])
    for m in (-1, 1):                                    # side hides, tied short of the front
        side = [F(m * hw * .97, -L / 2 + .3, .02), F(m * hw * .97, L / 2 - .02, .02), F(m * hw * .97, -L / 2 + .3, h * .68)]
        p.prism([tuple(q) for q in side], tuple(F(.03, 0, 0) - F(0, 0, 0)), mul(mix(C["hide"], C["boots"], .6), .8))
        foot = F(m * hw, -L / 2 - .02, 0)
        p.limb(tuple(foot), tuple(F(m * hw * .96, -L / 2, h + .22)), .045, .032, seg=5, colour=pole_wood)
        p.limb(tuple(F(m * hw * .5, -L / 2 - .2, h + .1)), tuple(F(m * hw * .55, L / 2 + .16, .0)), .03, .03, seg=5, colour=pole_wood)
    p.limb(tuple(F(-hw - .18, -L / 2, h + .01)), tuple(F(hw + .18, -L / 2, h - .03)), .04, .036, seg=5, colour=pole_wood)
    # bedding: a dark fur thrown on the ground under the roof
    q = F(0, 0, 0)
    p.sphere(1, loc=(q.x, q.y, .05), scale=(hw * .75, L * .3, .09), rot=(0, 0, yaw), ico=2, jitter=.2, seed=seed,
             colour=lambda co, nn: mix(C["bark_dark"], C["soot"], .4 + .4 * _n(co, 7.0)))
    # a fur hung over the front beam
    sheet(p, lambda u, v: F(hw * (.15 + .5 * u), -L / 2 - .05 - .04 * math.sin(3 * v), h + .02 - (.42 + .1 * math.sin(u * 7)) * v), 3, 3,
          mix(C["leather"], C["soot"], .45), th=.03)


def burnt_ridge(p, t, r):
    """Two charred pole crosses, one of them down, with a rag of scorched hide and a mound of ash."""
    _, x, y, yaw, w, L, h = t
    F = Frame(x, y, yaw)
    hw = w / 2
    e = L / 2 - .1                                         # the back cross still stands, crooked
    ap = F(.12, e + .1, h * .82)
    for m in (-1, 1):
        foot = F(m * hw, e, 0)
        p.limb(tuple(foot), tuple(ap + (ap - foot).normalized() * (.34 if m > 0 else .1)), .045, .02, seg=5, colour=char)
    e = -L / 2 + .1                                        # the front one: a leaning snag and a fallen pole
    p.limb(tuple(F(-hw, e, 0)), tuple(F(-hw * .45, e - .05, h * .58)), .045, .015, seg=5, colour=char)
    p.limb(tuple(F(hw * 1.1, e - .1, .04)), tuple(F(-hw * .5, e + .45, .2)), .042, .025, seg=5, colour=char_pale)
    p.limb(tuple(ap), tuple(F(-.2, -L * .28, .1)), .038, .026, seg=5, colour=char)    # ridge pole, one end down
    # scorched hide still caught on the standing cross
    sheet(p, lambda u, v: ap.lerp(F(hw * .95, e_back(L), 0), .12 + .62 * u) + Vector((0, 0, -.42 * v * (1 - .6 * u) + .03))
          + (F(-.1, -.22, 0) - F(0, 0, 0)) * v, 3, 2, lambda co, nn: mix(char(co, nn), C["boots"], .3), th=.025)


def e_back(L):
    return L / 2 - .1


def burnt_lean(p, t, r):
    _, x, y, yaw, w, L, h = t
    F = Frame(x, y, yaw)
    hw = w / 2
    p.limb(tuple(F(-hw, -L / 2, 0)), tuple(F(-hw * .9, -L / 2 + .05, h * .95)), .048, .018, seg=5, colour=char)
    p.limb(tuple(F(hw, -L / 2, 0)), tuple(F(hw * 1.12, -L / 2 - .08, h * .45)), .048, .02, seg=5, colour=char)
    p.limb(tuple(F(-hw * .92, -L / 2 + .02, h * .8)), tuple(F(hw * .85, -L / 2 - .05, .05)), .042, .028, seg=5, colour=char)
    for k in (-.45, .1, .55):                              # rafters fallen flat, back ends still up a little
        p.limb(tuple(F(hw * k, -L / 2 + .2 * r.random(), .05)), tuple(F(hw * (k + r.uniform(-.2, .2)), L / 2 + .1, .1 + .22 * r.random())),
               .034, .022, seg=5, colour=char_pale)
    sheet(p, lambda u, v: F(-hw * .85 + .55 * u, -L / 2 + .1 + .75 * v, .5 * (1 - v) * (1 - u * .8) + .05 + .03 * math.sin(6 * v)), 3, 3,
          lambda co, nn: mix(char(co, nn), C["boots"], .35), th=.025)


# ================================================================ the two camps
def camp(a):
    p = a.p
    L = Layout(a.variant)
    a.mirror = L.mirror
    r = random.Random(f"camp-details:{a.variant}")
    p.stage = 5        # camps appear whole: nobody builds them
    ground(p, a.variant, C["trodden"], mix(C["dirt"], C["mud"], .45))
    for i, t in enumerate(L.tents):
        (ridge_tent if t[0] == "ridge" else lean_to)(p, t, (L.tone + i * .37) % 1, a.variant * 5 + i)
    tops = [stake(p, *s, stake_wood, r=.07 + .02 * r.random()) for s in L.stakes]
    # two crooked rails lashed along the stakes
    for i in range(0, len(tops) - 3, 3):
        q0, q1 = tops[i], tops[i + 3]
        if (q0[0] - q1[0]).length < 1.5:
            z0, z1 = r.uniform(.4, .6), r.uniform(.4, .6)
            p.limb(tuple(q0[0].lerp(q0[2], z0) * 1.0), tuple(q1[0].lerp(q1[2], z1)), .038, .034, seg=5, colour=pole_wood)
    for i in range(2, len(tops), 7):                        # rags on a few stakes
        f, n, _ = tops[i]
        rag(p, n + Vector((0, -.09, .03)), .16, .42, (.06, -.04, 0), i)
    # fire pit: stones, crossed logs, flames; sitting logs round the back of it
    fx, fy = FIRE
    ring_stones(p, r, .45)
    a.fire(.5).cyl(.3, .28, .05, loc=(fx, fy, .06), seg=9, colour=C["ember"], smooth_shade=False)
    for i in range(5):
        g = i * TAU / 5 + .3
        p.limb((fx + math.cos(g) * .34, fy + math.sin(g) * .3, .06), (fx - math.cos(g) * .03, fy - math.sin(g) * .03, .32), .045, .03,
               seg=5, colour=char)
    # ember rather than bright flame colour underneath: the renderer adds the glow while raiders are home,
    # and with nobody in, the faces dull to a dead fire
    flame = mix(C["fire"], C["ember"], .7)
    a.fire.cyl(.16, .01, .44, loc=(fx, fy, .3), seg=6, colour=flame, smooth_shade=False)
    a.fire.cyl(.1, .008, .3, loc=(fx + .13, fy - .05, .23), rot=(.15, .22, 0), seg=5, colour=flame, smooth_shade=False)
    a.fire.cyl(.09, .008, .27, loc=(fx - .12, fy - .06, .21), rot=(.1, -.25, 0), seg=5, colour=C["ember"], smooth_shade=False)
    p.limb((fx - .35, fy + .72, .1), (fx + .4, fy + .66, .1), .1, .09, seg=7, colour=C["bark_dark"])
    a.socket("glow_0", (fx, fy - .5, 0))
    a.socket("smoke_0", (fx, fy, .75))
    # the marker by the way in: a leaning pole with antlers and dark-red rags
    marker(p, L, r)
    # crossed sharpened stakes guarding the left front corner
    for i, (sx, sy) in enumerate(((-2.2, -.35), (-2.12, -.85))):
        for m in (-1, 1):
            p.limb((sx + .26 * m, sy + .05 * m, 0), (sx - .3 * m, sy - .1, .82), .05, .008, seg=5, colour=stake_wood)
    # rough spears leaning on the first tent side of the way in
    for i in range(2 + a.variant % 2):
        x = 2.05 + .12 * i
        p.limb((x, -.12 + .1 * i, 0), (x - .28, .3 + .1 * i, 1.32), .02, .018, seg=4, colour=pole_wood)
        p.limb((x - .28, .3 + .1 * i, 1.32), (x - .33, .375 + .1 * i, 1.54), .04, .004, seg=4, colour=mix(C["iron"], C["ore_rust"], .3))
    sockets(a)


def marker(p, L, r):
    x, y = POLE
    h = L.pole_h
    top = Vector((x + L.pole_lean[0] * h, y + L.pole_lean[1] * h, h))
    foot = Vector((x, y, 0))
    p.limb((x, y, -.04), tuple(top), .065, .045, seg=7, colour=pole_wood)
    for i in range(5):
        g = i * TAU / 5
        gd.lump(p, .1, (x + math.cos(g) * .15, y + math.sin(g) * .14, .05), (1.2, 1, .8),
                lambda co, nn: mix(C["stone_dark"], C["soot"], .25), seed=i + 7, jitter=.25)
    bar = foot.lerp(top, .8)
    p.limb((bar.x - .42, bar.y - .02, bar.z - .05), (bar.x + .42, bar.y + .02, bar.z + .06), .036, .032, seg=5, colour=pole_wood)
    antlers(p, top - Vector((0, 0, .02)), 1.08, r.uniform(-.25, .25), mix(C["log_end"], C["plaster"], .45))
    for i, k in enumerate((-.36, -.13, .14, .35)):
        rag(p, (bar.x + k, bar.y - .045, bar.z + k * .13), .2, r.uniform(.6, 1.05), (.1 + .05 * i, -.08, 0), i)
    for z, k in ((.9, 5), (.42, 6)):                         # one tied high, one low: colour from every side
        q = foot.lerp(top, z)
        rag(p, (q.x, q.y + .06, q.z), .2, .55, (.16, .12, 0), k)


def burnt(a):
    with gd.carried():        # less of the kit's brown ground grime: it would turn the soot to mud
        _burnt(a)


def _burnt(a):
    p = a.p
    L = Layout(a.variant)
    a.mirror = L.mirror
    r = random.Random(f"burnt-details:{a.variant}")
    p.stage = 5
    ground(p, a.variant, mix(C["dirt_dark"], C["soot"], .7), mix(C["coal"], C["soot"], .3), rings=9,
           ash=[(t[1], t[2], .5 * t[4]) for t in L.tents])
    for t in L.tents:
        (burnt_ridge if t[0] == "ridge" else burnt_lean)(p, t, r)
    for i, (g, rad, h, lean, tw) in enumerate(L.stakes):
        k = r.random()
        if k < .2:                                            # burnt off: a black stub
            stake(p, g, rad, h * .28, lean, tw, char_pale, r=.072, tip=False)
        elif k < .34:                                         # fallen
            f = Vector((math.cos(g) * rad, .1 + math.sin(g) * rad * .93, .06))
            e = f + Vector((math.cos(g + 2.2), math.sin(g + 2.2), 0)) * h * .7 + Vector((0, 0, .02))
            p.limb(tuple(f), tuple(e), .07, .03, seg=6, colour=char_pale)
        else:                                                 # eaten to a thin black point
            stake(p, g, rad, h * r.uniform(.45, .85), lean * 1.3, tw, char, r=.064)
    fx, fy = FIRE
    ring_stones(p, r, .7)
    p.cyl(.3, .24, .06, loc=(fx, fy, .06), seg=9, colour=C["smoke_soot"], smooth_shade=False)
    for i in range(3):
        g = i * TAU / 3 + .8
        p.limb((fx + math.cos(g) * .32, fy + math.sin(g) * .28, .08), (fx - math.cos(g) * .1, fy - math.sin(g) * .1, .13), .04, .025, seg=5, colour=char_pale)
    a.socket("smoke_0", (fx, fy, .3))
    # the marker, burnt through: a stump, and the top lying with its antlers and one scorched rag
    x, y = POLE
    p.limb((x, y, -.04), (x - .06, y + .02, .62), .065, .02, seg=7, colour=char)
    p.limb((x + .3, y - .28, .06), (x - .75, y - .95, .07), .058, .04, seg=6, colour=char_pale)
    antlers(p, (x - .8, y - .99, .09), .75, 2.1, mix(C["log_end"], C["soot"], .6))
    sheet(p, lambda u, v: (x - .1 + .3 * u + .1 * v, y - .55 - .36 * v + .1 * u, .1 + .025 * math.sin(7 * u + 4 * v) - .05 * v), 3, 3,
          mix(RAG, C["soot"], .6), th=.02)
    # flakes of ash and charred ends scattered over the ground, clear of the pile spots
    for i in range(12):
        g, d = r.uniform(0, TAU), r.uniform(.75, 2.15)
        q = Vector((math.cos(g) * d, .1 + math.sin(g) * d * .9, .05))
        if q.y < -.25 and q.x < .5:
            continue
        gd.lump(p, r.uniform(.05, .1), tuple(q), (1.3, 1, .45), C["smoke"] if i % 3 == 0 else C["charcoal"], seed=i, jitter=.3)
    sockets(a)


def sockets(a):
    a.socket("door", (*DOOR, 0))
    a.socket("entry", (*ENTRY, 0))
    for i, (x, y) in enumerate(HEAP):
        a.socket(f"out_{i}", (x, y, .04))
