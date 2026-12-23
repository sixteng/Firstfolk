"""Batch 10 (worker G): parts for the open timber lookout (the guard tower): splayed log legs, a square
pyramid roof in courses, a railed platform and a leaning ladder. Kit metres, front = -y."""
import math
import kit
from kit import C, mix, mul, noise, smooth

SIDES = ((0, -1), (1, 0), (0, 1), (-1, 0))     # front, right, back, left (outward x/y)


def on_side(side, u, out):
    """The point `u` along a side (left to right seen from outside) and `out` from the tower's axis."""
    ox, oy = side
    return -oy * u + ox * out, ox * u + oy * out


def _frustum(p, hw0, z0, hw1, z1, colour, k=3, lip=.05, wob=.02):
    """A square, slightly uneven roof course: half-width hw0 at z0 up to hw1 at z1, with a lip under it."""
    if p.hidden():
        return
    ring = [on_side(s, -1 + 2 * i / k, 1) for s in SIDES for i in range(k)]
    rows = []
    for hw, z in ((hw0 - .1, z0 + .015), (hw0, z0 - lip), (hw0 - .015, z0 + .02), (hw1, z1)):
        row = []
        for x, y in ring:
            q = kit.Vector((x * hw, y * hw, z))
            q += noise.noise_vector(q * 2.3 + kit.NOISE_OFS) * wob
            row.append(p.bm.verts.new(q))
        rows.append(row)
    n = len(ring)
    for a, b in zip(rows, rows[1:]):
        for i in range(n):
            p.bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    p.bm.faces.new(rows[-1])
    p.bm.faces.new(list(reversed(rows[0])))
    p.paint([v for row in rows for v in row], colour, False)


def pyramid_roof(p, hw, z0, rise, kind="thatch"):
    """A steep four-sided roof laid in courses from the eaves up (stages +0 .. +.8), with rolls (thatch)
    or boards (shingle) down the hips and a tied cap at the peak. Returns the height of the peak."""
    s0 = p.stage
    lo, hi = (C["thatch_dark"], C["thatch"]) if kind == "thatch" else \
        (mix(C["plank_dark"], C["stone_dark"], .45), mix(C["plank"], C["stone"], .45))   # weathered grey
    n = 4 if kind == "thatch" else 5
    lift = .07 if kind == "thatch" else .045
    for i in range(n):
        p.stage = s0 + .8 * i / n
        t0, t1 = i / n, min(1, (i + 1.15) / n)
        tone = .35 + .5 * t0 + .12 * (i % 2)

        def col(co, nn, tone=tone):
            along = co.x if abs(nn.y) > abs(nn.x) else co.y     # streaks run down the slope
            c = mul(mix(lo, hi, tone), 1 + .3 * noise.noise(kit.Vector((along * 6, i * 3.1, 0)) + kit.NOISE_OFS))
            if nn.z < 0:
                return mul(c, .55)
            return mix(c, C["moss"], .5 * smooth(.15, .5, noise.noise(co * 1.6 + kit.NOISE_OFS)) * (1 - t0))
        _frustum(p, hw * (1 - t0) + lift, z0 + rise * t0, max(.04, hw * (1 - t1)) + .01, z0 + rise * t1, col,
                 k=4 if i < 2 else 3 if i < 3 else 2, lip=lift)
    p.stage = s0 + .85
    r = .06 if kind == "thatch" else .04
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.limb((sx * (hw + .05), sy * (hw + .05), z0 + .02), (sx * .05, sy * .05, z0 + rise + .02), r, r * .8, seg=5,
                   colour=mul(lo, .9))
    p.cyl(.13, .05, .26, loc=(0, 0, z0 + rise + .02), seg=6, colour=mul(lo, .8))
    p.stage = s0
    return z0 + rise


def rail(p, hw, z, side, u0, u1, h=.62, fill="bars"):
    """One run of platform railing on a side, from u0 to u1: posts, a handrail and a filling
    ('bars' = a middle rail, 'cross' = crossed poles, 'boards' = low upright boards)."""
    ox, oy = side
    along = abs(oy)          # 1 when the run goes along x
    L, um = u1 - u0, (u0 + u1) / 2

    def bar(zz, t, d, c):
        x, y = on_side(side, um, hw)
        p.box((L if along else d, d if along else L, t), loc=(x, y, zz), colour=c, wobble=.012)
    for u in (u0, u1):
        x, y = on_side(side, u, hw)
        p.box((.09, .09, h + .04), loc=(x, y, z + h / 2), colour=C["beam"], wobble=.01)
    bar(z + h, .07, .1, C["plank"])
    if fill == "bars" or L < .7:
        bar(z + h * .5, .06, .05, C["plank_dark"])
    elif fill == "cross":
        n = max(1, round(L / .95))
        for i in range(n):
            a, b = u0 + L * i / n, u0 + L * (i + 1) / n
            for v0, v1 in ((a, b), (b, a)):
                p.limb((*on_side(side, v0, hw), z + .06), (*on_side(side, v1, hw), z + h - .04), .024, .024, seg=4,
                       colour=C["plank_dark"])
    else:
        n = max(2, round(L / .24))
        for i in range(n):
            x, y = on_side(side, u0 + L * (i + .5) / n, hw)
            hh = h * (.74 + .1 * ((i * 5) % 3 - 1))
            p.box((.19 if along else .035, .035 if along else .19, hh), loc=(x, y, z + hh / 2), wobble=.01,
                  colour=mix(C["plank_dark"], C["plank"], .3 + .6 * ((i * 7) % 5) / 4))


def ladder(p, foot, head, half=.19, step=.3):
    """A pole ladder leaning in x from foot to head (points on its centre line), rungs along y."""
    f, h = kit.Vector(foot), kit.Vector(head)
    d = kit.Vector((0, half, 0))
    for s in (-1, 1):
        p.limb(f + d * s, h + d * s * .85, .042, .036, seg=5, colour=C["bark"])
    n = int((h - f).length / step)
    for i in range(1, n):
        q = f.lerp(h, i / n)
        p.box((.045, 2 * half + .08, .045), loc=q, colour=C["log_end"], wobble=0)


def windward_pennant(a, z, hub, L=.72, h=.34, pole=1.1):
    """A long player-colour pennant on a pole on the tower's axis (x = y = 0): it turns to the wind about
    socket hub_<hub>."""
    p = a.p
    p.cyl(.03, .022, pole, loc=(0, 0, z + pole / 2 - .1), seg=5, colour=C["plank_dark"])
    p.sphere(.045, loc=(0, 0, z + pole - .08), u=6, vv=4, colour=C["log_end"])
    keep, p.move, p.player = (p.move, p.player), hub + 1, True
    zt = z + pole - .14
    p.prism([(.02, -.015, zt), (L * .55, -.015, zt - h * .22), (L, -.015, zt - h * .5), (L * .55, -.015, zt - h * .78),
             (.02, -.015, zt - h)], (0, .03, 0), C["p_blue"])
    p.move, p.player = keep
    a.socket(f"hub_{hub}", (0, 0, zt - h / 2))
