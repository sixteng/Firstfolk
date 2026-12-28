"""Shared parts for the armourer and the armour good (batch 11): mail, cuirass, kettle caps, the armour
stand, the leather cutting table and the brick riveting forge.

Everything draws through kit primitives into a Piece in kit metres (x right, y back, z up, front = -y).
Callers set p.stage before each call unless the helper says otherwise.
"""
import math
import kit
from kit import C, mix, mul, smooth
from mathutils import Vector, noise

MAIL_DARK = mix(C["iron"], C["iron_bar"], .55)
MAIL_LIGHT = C["iron_light"]
STRAP = mul(C["leather"], .5)


def _at(x, y, yaw):
    c, s = math.cos(yaw), math.sin(yaw)
    return lambda u, v, z: (x + u * c - v * s, y + u * s + v * c, z)


def brick_col(co, n):
    """Weathered, sooty workshop brick: duller than the bricks good, so it never reads as stock."""
    b = mix(C["brick_dark"], C["brick"], .4 + .6 * noise.noise(co * 5 + kit.NOISE_OFS))
    return mix(b, C["stone_dark"], .3)


# ---------------------------------------------------------------- mail, cap, cuirass
def mail_faces(p, verts, parity):
    """Paint every face of a mail surface light or dark by parity(face centre) (0/1): a checker of small
    facets, which reads as rings at play zoom."""
    if not verts:
        return
    p.paint(verts, MAIL_LIGHT, False)
    # face by face: neighbours on a flat stretch share a normal, so a colour function can't tell them apart
    for f in {f for v in verts for f in v.link_faces}:
        c = MAIL_LIGHT if parity(f.calc_center_median()) % 2 else MAIL_DARK
        for loop in f.loops:
            loop[p.col] = (*kit.grime(c, loop.vert.co, f.normal), 1.0)


def mail_ring(p, z0, z1, r0, r1, at, yaw=0.0, flat=.62, seg=12, k=0):
    """One band of a mail shirt, seg-sided and oval; the checker shifts by one from band to band (k)."""
    v = p.cyl(r0, r1, z1 - z0, loc=at(0, 0, (z0 + z1) / 2), rot=(0, 0, yaw), seg=seg, scale=(1, flat, 1),
              smooth_shade=False)
    o = Vector(at(0, 0, 0))
    c, s = math.cos(yaw), math.sin(yaw)

    def parity(m):
        dx, dy = m.x - o.x, m.y - o.y
        return math.floor(math.atan2((dy * c - dx * s) / flat, dx * c + dy * s) / (2 * math.pi) * seg + .01) + k
    mail_faces(p, v, parity)


def cap(p, x, y, z, r=.13, seg=8, rim=True):
    """An iron kettle cap (the soldier's hat without its colours). z = the brim."""
    p.sphere(r, loc=(x, y, z), scale=(1, 1, 1.05), u=seg, vv=6 if seg > 7 else 4,
             colour=lambda co, n: mix(C["iron_bar"], C["iron_light"], smooth(z, z + r, co.z)))
    if rim:
        p.cyl(r * 1.42, r * 1.05, r * .25, loc=(x, y, z), seg=seg, colour=C["iron_bar"], smooth_shade=False)


def cuirass_outline(w, h):
    """Front view of a cuirass as (u, v) points, v = 0 at the waist .. h at the shoulders."""
    half = [(.36, 0), (.40, .18), (.5, .5), (.36, .66), (.38, 1.0), (.2, 1.0), (.12, .8)]
    pts = [(u * w, v * h) for u, v in half]
    return pts + [(-u, v) for u, v in reversed(pts)]


def armour_stand(p, x, y, yaw=0.0, s=1.0, helm=True, look=0):
    """The armourer's job prop: a wooden mannequin on a post wearing a mail shirt under a leather jerkin.
    Faces -y turned by yaw. About 1.45 * s tall. look: 0 full jerkin, 1 laced jerkin with a baldric."""
    at0 = _at(x, y, yaw)

    def at(u, v, z):
        return at0(u * s, v * s, z * s)
    for a_ in (.6, .6 + math.pi / 2):                                  # cross foot
        p.box((.56 * s, .08 * s, .06 * s), loc=at(0, 0, .03), rot=(0, 0, yaw + a_), colour=C["beam"], wobble=0)
    p.cyl(.05 * s, .045 * s, .56 * s, loc=at(0, 0, .3), seg=6, colour=C["plank"], smooth_shade=False)
    # mail shirt: short flared skirt, body, shoulders
    bands = [(.5, .58, .285, .27), (.58, .67, .27, .245), (.67, .78, .245, .25), (.78, .92, .25, .28),
             (.92, 1.05, .28, .25), (1.05, 1.12, .25, .12)]
    for k, (z0, z1, r0, r1) in enumerate(bands):
        mail_ring(p, z0 * s, z1 * s, r0 * s, r1 * s, at0, yaw, k=k)
    # wide mail sleeves hanging open on a straight crossbar whose ends stick out: a stand, not a person
    p.limb(at(-.52, 0, .99), at(.52, 0, .99), .032 * s, .032 * s, seg=5, colour=C["plank"])
    for sx in (-1, 1):
        for k, (u0, u1, zz0, zz1, r0, r1) in enumerate(((.2, .31, 1.0, .965, .1, .11), (.31, .42, .965, .92, .11, .125))):
            v = p.limb(at(sx * u0, 0, zz0), at(sx * u1, 0, zz1), r0 * s, r1 * s, seg=8)
            q = Vector(at(sx * (u0 + u1) / 2, 0, (zz0 + zz1) / 2))
            mail_faces(p, v, lambda m, q=q, k=k: math.floor(math.atan2(m.z - q.z, m.y - q.y) / math.pi * 4 + .2) + k)
    # leather jerkin over the chest, front and back
    lc = lambda co, n: mix(mul(C["leather"], .85), mul(C["leather"], 1.2), .5 + .5 * noise.noise(co * 6 + kit.NOISE_OFS))
    for side in (-1, 1):
        pts = [at(u, side * .135, .62 + v) for u, v in cuirass_outline(.5, .5)]
        d = Vector(at0(0, side * .075 * s, 0)) - Vector(at0(0, 0, 0))
        p.prism(pts, d, lc)
    for sx in (-1, 1):                                                  # shoulder straps joining the two halves
        p.box((.095 * s, .4 * s, .035 * s), loc=at(sx * .145, 0, 1.13), rot=(0, 0, yaw), colour=STRAP, wobble=0)
    p.cyl(.262 * s, .262 * s, .06 * s, loc=at(0, 0, .67), rot=(0, 0, yaw), seg=12, scale=(1, .84, 1), colour=STRAP,
          smooth_shade=False)                                           # belt
    p.box((.1 * s, .03 * s, .09 * s), loc=at(0, -.228, .67), rot=(0, 0, yaw), colour=C["iron_light"], wobble=0)
    if look == 1:                                                       # a row of studs
        for u in (-.1, .1):
            for z in (.8, .95):
                p.box((.04 * s, .03 * s, .04 * s), loc=at(u, -.215, z), rot=(0, 0, yaw), colour=C["iron_light"], wobble=0)
    else:                                                               # front lacing
        for z in (.77, .85, .93):
            p.box((.11 * s, .02 * s, .025 * s), loc=at(0, -.215, z), rot=(0, .3, yaw), colour=C["sack"], wobble=0)
    p.cyl(.05 * s, .05 * s, .12 * s, loc=at(0, 0, 1.17), seg=6, colour=C["plank"])
    p.sphere(.115 * s, loc=at(0, 0, 1.3), scale=(1, 1, 1.15), u=8, vv=6, colour=C["log_end"])   # turned wooden head
    if helm:
        hx, hy, hz = at(0, 0, 1.34)
        cap(p, hx, hy, hz, r=.14 * s)


def cap_shelf(p, x, y, z, L=.9, n=3, facing=-1, mail=True):
    """A shelf on a wall face at y with iron caps in a row, and below it pegs with a mail coif and straps."""
    s = facing
    p.box((L, .24, .045), loc=(x, y + s * .12, z), colour=C["plank"], wobble=0)
    for sx in (-1, 1):
        p.limb((x + sx * L * .4, y, z - .18), (x + sx * L * .4, y + s * .2, z - .02), .02, .02, seg=4, colour=C["beam"])
    for i in range(n):
        cap(p, x - L / 2 + L * (i + .5) / n, y + s * .13, z + .05, r=.095, seg=7)
    if mail:
        at = lambda u, v, zz: (x - L * .2 + u, y + s * .09 + v, zz)
        for k in range(3):
            mail_ring(p, z - .44 + k * .11, z - .33 + k * .11, .17 - .02 * k, .15 - .02 * k, at, flat=.45, seg=8, k=k)
        for k in range(3):
            p.box((.035, .02, .3 - .05 * k), loc=(x + L * (.12 + .11 * k), y + s * .05, z - .2 + .025 * k),
                  colour=C["leather"] if k % 2 else STRAP, wobble=0)


# ---------------------------------------------------------------- the leather side
def cutting_table(p, x, y, yaw=0.0, L=1.0, w=.5, seed=0):
    """A trestle table with a cut hide, straps with iron buckles hanging over the edge, and a knife."""
    at = _at(x, y, yaw)
    h = .52
    for u in (-1, 1):
        for v in (-1, 1):
            p.box((.07, .07, h), loc=at(u * (L / 2 - .1), v * (w / 2 - .06), h / 2), rot=(0, 0, yaw), colour=C["beam"], wobble=0)
    p.box((L, w, .06), loc=at(0, 0, h + .02), rot=(0, 0, yaw), colour=C["plank"], bevel=.01, wobble=.01)
    # a jerkin half cut out of a piece of leather
    pts = [at(-.18 + u, -.16 + v, h + .055) for u, v in cuirass_outline(.42, .34)]
    p.prism(pts, (0, 0, .02), mul(C["leather"], 1.15))
    for k in range(3):                                                   # straps hanging over the front edge
        u = .1 + .13 * k
        ln = .26 + .05 * ((k + seed) % 3)
        p.box((.06, w * .7, .02), loc=at(u, -w * .17, h + .062), rot=(0, 0, yaw), colour=STRAP if k % 2 else C["leather"], wobble=0)
        p.box((.06, .02, ln), loc=at(u, -w / 2 - .015, h + .07 - ln / 2), rot=(0, 0, yaw), colour=STRAP if k % 2 else C["leather"], wobble=0)
        p.box((.09, .035, .07), loc=at(u, -w / 2 - .02, h + .08 - ln), rot=(0, 0, yaw), colour=C["iron_light"], wobble=0)
    p.box((.15, .025, .015), loc=at(-.36, .12, h + .06), rot=(0, 0, yaw + .7), colour=C["iron_light"], wobble=0)


def strap_rail(p, x, y, yaw=0.0, L=1.0, h=1.0, n=6, seed=0):
    """Two posts and a rail with cut leather straps and one jerkin back hung up to dry after oiling."""
    at = _at(x, y, yaw)
    for u in (-1, 1):
        p.box((.07, .07, h), loc=at(u * L / 2, 0, h / 2), rot=(0, 0, yaw), colour=C["beam"], wobble=0)
    p.box((L + .16, .06, .06), loc=at(0, 0, h - .03), rot=(0, 0, yaw), colour=C["beam"], wobble=0)
    pts = [at(-L * .22 + u, -.02, h - .55 + v) for u, v in cuirass_outline(.42, .5)]
    p.prism(pts, Vector(at(0, .04, 0)) - Vector(at(0, 0, 0)), mul(C["leather"], 1.1))
    for i in range(n):
        ln = .38 + .1 * ((i * 5 + seed) % 3)
        p.box((.05, .03, ln), loc=at(L * .08 + i * L * .38 / max(1, n - 1), 0, h - .02 - ln / 2), rot=(0, 0, yaw),
              colour=(C["leather"], STRAP, C["hide"])[(i + seed) % 3], wobble=0)


# ---------------------------------------------------------------- the iron side
def brick_forge(a, x, y, top, w=.9, d=.95, stack="plain", move=0):
    """A small brick riveting forge built against a gable: a hearth with live coals open to the front, two
    cheeks, a tapering hood and the brick stack up to height `top`, with bellows on the right.
    Stages: hearth 1, cheeks and fire 3, hood 4, stack 4.5, bellows 5 (restores the stage).
    Returns {"flue", "bellows", "glow"} for the sockets."""
    p = a.p
    s0 = p.stage
    h, open_h = .6, .55
    yf = y - d / 2
    p.stage = 1
    p.box((w, d, h), loc=(x, y, h / 2), colour=brick_col, wobble=.015)
    p.box((w + .08, .2, .07), loc=(x, yf + .06, h + .01), colour=C["stone"], bevel=.015, wobble=0)       # stone lip
    p.stage = 3
    p.box((w * .74, d * .7, .05), loc=(x, y - .02, h + .02), colour=C["coal"], wobble=0)
    a.fire.sphere(.2, loc=(x, yf + .3, h + .05), scale=(1.35, 1.0, .5), u=8, vv=4,
                  colour=lambda co, n: mix(C["ember"], C["fire"], smooth(h + .02, h + .12, co.z)))
    a.fire(.55).box((w * .66, .03, open_h * .7), loc=(x, y + d * .3, h + open_h * .4), colour=C["ember"], wobble=0)
    for sx in (-1, 1):
        p.box((.14, d * .82, open_h), loc=(x + sx * (w / 2 - .07), y + d * .09, h + open_h / 2), colour=brick_col,
              bevel=.015, wobble=0)
    p.box((w, .1, open_h), loc=(x, y + d / 2 - .05, h + open_h / 2), colour=brick_col, wobble=0)
    zl = h + open_h
    p.box((w + .06, .16, .13), loc=(x, yf + .2, zl + .02), colour=C["soot"], bevel=.015, wobble=0)       # sooty lintel
    p.stage = 4
    sw, sd = .46, .52
    q = math.sqrt(2) / 2
    zh = zl + .55
    ys = y + .16

    def hood(co, n):
        return mix(brick_col(co, n), C["soot"], .55 * smooth(zl + .35, zl, co.z))
    db = d * .84                                                       # hood: a tapering brick box
    v = p.box((w, db, zh - zl), loc=(x, y + d * .08, (zl + zh) / 2), colour=hood, wobble=0)
    for t in v:
        if t.co.z > (zl + zh) / 2:
            t.co.x = x + (t.co.x - x) * sw / w
            t.co.y = ys + (t.co.y - (y + d * .08)) * sd / db
    if v:
        p.paint(v, hood, False)
    p.stage = 4.5

    def stk(co, n):
        return mix(brick_col(co, n), C["soot"], .7 * smooth(top - .4, top + .05, co.z))
    p.box((sw, sd, top - zh + .04), loc=(x, ys, (top + zh) / 2), colour=stk, bevel=.02, wobble=.012)
    # corbelled brick courses: the stack's own profile
    rings = {"plain": ((top - .1, .1),), "stepped": ((zh + .1, .1), (top - .1, .1)),
             "corbel": ((top - .3, .06), (top - .2, .12), (top - .1, .18))}[stack]
    for z, o in rings:
        p.box((sw + o, sd + o, .1), loc=(x, ys, z), colour=stk, wobble=0)
    for i in range(5):                                                 # a few proud bricks break the flat faces
        z = zh + .22 + (top - zh - .6) * i / 4
        c = mix(C["brick_dark"], C["brick"], .3 + .35 * (i % 3))
        c = mix(c, C["stone_dark"], .15)
        off = ((i * 5) % 3 - 1) * .12
        p.box((.15, .04, .07), loc=(x + off, ys - sd / 2 - .005, z), colour=c, wobble=0)
        p.box((.04, .15, .07), loc=(x + sw / 2 + .005, ys - off, z + .08), colour=c, wobble=0)
        p.box((.15, .04, .07), loc=(x - off, ys + sd / 2 + .005, z), colour=c, wobble=0)
    p.cyl(.13, .11, .2, loc=(x, ys, top + .06), seg=8, colour=C["soot"], smooth_shade=False)
    p.stage = 5
    bx, by, bz = x + w / 2 + .3, y + .1, .5                            # bellows on a stand, nozzle into the hearth
    for v_ in (-.16, .16):
        p.box((.4, .05, bz - .08), loc=(bx, by + v_, (bz - .08) / 2), colour=C["plank_dark"], wobble=0)
    p.prism([(bx - .24, by - .2, bz - .08), (bx + .24, by - .2, bz - .08), (bx + .28, by - .2, bz + .12),
             (bx - .24, by - .2, bz + .04)], (0, .4, 0), C["leather"])
    m0, p.move = p.move, move
    p.box((.58, .44, .04), loc=(bx + .02, by, bz + .12), rot=(0, -.14, 0), colour=C["plank"], wobble=0)
    p.limb((bx + .25, by, bz + .15), (bx + .5, by, bz + .28), .022, .022, seg=4, colour=C["plank_dark"])
    p.move = m0
    p.limb((bx - .22, by, bz - .02), (x + w / 2 - .03, by, bz - .04), .035, .025, seg=5, colour=C["iron"])
    p.stage = s0
    return {"flue": (x, ys, top + .18), "bellows": (bx, by, bz + .12), "glow": (x, yf - .3, 0)}


def riveting_anvil(p, x, y, yaw=0.0):
    """A slim stake anvil on a tall log with a half-riveted cap on it: smaller than the smiths' big anvils.
    Returns the height of the work."""
    p.cyl(.15, .17, .46, loc=(x, y, .23), seg=8, colour=lambda co, n: C["log_end"] if n.z > .9 else C["bark_dark"],
          smooth_shade=False)
    p.cyl(.162, .162, .04, loc=(x, y, .38), seg=8, colour=C["iron"], smooth_shade=False)
    p.box((.08, .08, .16), loc=(x, y, .53), rot=(0, 0, yaw), colour=C["iron"], wobble=0)
    p.box((.32, .1, .07), loc=(x, y, .63), rot=(0, 0, yaw), colour=C["iron_bar"], bevel=.012, wobble=0)
    c, s = math.cos(yaw), math.sin(yaw)
    p.sphere(.12, loc=(x - c * .1, y - s * .1, .67), scale=(1, 1, .95), u=8, vv=4, colour=C["iron_light"])
    return .72


# ---------------------------------------------------------------- sign
def cuirass_sign(p, x, y, z, colour, out=-1, size=.5):
    """The usual workshop sign (player-colour board on an iron bracket) with an iron cuirass on both faces.
    Hangs from a wall corner at (x, y, z), reaching out along x (out = -1 left, 1 right)."""
    p.box((size + .22, .05, .05), loc=(x + out * (size + .22) / 2, y, z), colour=C["iron"], wobble=0)
    p.limb((x, y, z - .3), (x + out * .3, y, z - .01), .016, .016, seg=4, colour=C["iron"])
    cx = x + out * (size / 2 + .14)
    for k in (-1, 1):
        p.box((.02, .02, .1), loc=(cx + k * size * .35, y, z - .06), colour=C["iron"], wobble=0)
    keep, p.player = p.player, True
    p.box((size, .05, size), loc=(cx, y, z - .1 - size / 2), colour=colour, bevel=.01, wobble=0)
    p.player = keep
    zb = z - .1 - size * .9
    for side in (-1, 1):
        p.prism([(cx + u, y + side * .024, zb + v) for u, v in cuirass_outline(size * .8, size * .78)],
                (0, side * .025, 0), C["iron_light"])
