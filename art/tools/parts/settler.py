"""The settler: one body that everyone is, posed procedurally.

draw(p, look, pose) draws the settler into piece p and returns its sockets as frames
{name: (position, 3x3 rotation)} in kit metres (Blender axes: x right, y back, z up, front = -y).
The settler faces -y, so its RIGHT hand is on -x.

Every call draws the same parts in the same order, whatever the pose, so all poses of one look
share one topology. That is what the vertex animation bake (art/tools/vat.py) relies on: it calls
draw() once per frame and reads the vertex positions in order. Settler parts therefore never use
position-dependent noise (no box wobble, no sphere jitter): a frame must differ only by the pose.

Hats and tools are separate props (hat-*, tool-*). Their origin is the attach point:
  hat:  origin = the `hat` socket (head centre + HAT_Z), crown up (+z), front -y; band at HAT_LIFT.
  tool: origin = the right-hand grip, handle along +z, the working edge/face toward -y.
"""
import math
from mathutils import Vector, Matrix, Quaternion
import kit
from kit import C, mix, mul

HEAD_R = .165
HAT_Z = -.02          # hat socket height above the head centre (about the ears: flaps and helmets reach down to it)
HAT_LIFT = .125       # hats are modelled around a band at HAT_Z + HAT_LIFT, where the head is HAT_R wide
HAT_R = .132          # inner radius a hat needs at its band to sit on the head

NO_WOB = 0.0


# ---------------------------------------------------------------- look
SKINS = ("skin_light", "skin_mid", "skin_dark", "skin", "skin_dark", "skin_mid")
HAIRS = ("hair_blond", "hair_dark", "hair_red", "hair_grey", "hair_dark", "hair")
STYLES = ("short", "bun", "short", "bald", "long", "tail")
BEARDS = (False, True, False, True, False, True)


def tunic_colour(i):
    return (C["shirt"], C["tunic_green"], mix(C["shirt"], C["leather"], .55))[i % 3]


def look(v, rng):
    """Variant v -> look. Discrete traits cycle over v; body size from the seeded rng."""
    return {
        "skin": C[SKINS[v % 6]],
        "hair": C[HAIRS[v % 6]],
        "style": STYLES[v % 6],
        "beard": BEARDS[v % 6],
        "tunic": tunic_colour(v + v // 3),
        "trousers": (C["trousers"], mul(C["trousers"], .8), mix(C["trousers"], C["leather"], .4))[(v + 1) % 3],
        "hs": rng.uniform(.93, 1.07),      # height scale (body only; the head stays the same so hats fit)
        "ws": rng.uniform(.9, 1.15),       # width scale
    }


# ---------------------------------------------------------------- maths
def ik(a, t, l1, l2, pole):
    """Two-bone IK: root a, target t, bone lengths, pole direction. Returns the middle joint."""
    a, t, pole = Vector(a), Vector(t), Vector(pole)
    d = t - a
    dist = max(1e-4, min(d.length, (l1 + l2) * .999))
    u = d.normalized()
    t = a + u * dist
    ca = max(-1, min(1, (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist)))
    pp = pole - u * pole.dot(u)
    pp = pp.normalized() if pp.length > 1e-6 else Vector((0, 1, 0))
    return a + u * (l1 * ca) + pp * (l1 * math.sqrt(1 - ca * ca)), t


def frame(z, back):
    """Rotation with +z along z and the 'front' (-y) along -back... i.e. +y along back."""
    z = Vector(z).normalized()
    y = Vector(back)
    y = (y - z * y.dot(z))
    y = y.normalized() if y.length > 1e-6 else Vector((0, 1, 0))
    x = y.cross(z)
    return Matrix((x, y, z)).transposed()


def rot_x(a):
    return Matrix.Rotation(a, 3, 'X')


def rot_z(a):
    return Matrix.Rotation(a, 3, 'Z')


def xform(p, verts, M):
    """Apply 4x4 M to verts (as bmesh.ops.transform would) and fix nothing else."""
    for v in verts:
        v.co = M @ v.co


def mark(p):
    """Snapshot point for since(). bmesh hands out new Python wrappers as the mesh grows, so a set of
    BMVerts can't tell old from new; a generation number in an int layer can. New verts start at 0."""
    lay = p.bm.verts.layers.int.get("tmpgen") or p.bm.verts.layers.int.new("tmpgen")
    g = getattr(p, "_gen", 0) + 1
    p._gen = g
    for v in p.bm.verts:
        if v[lay] == 0:
            v[lay] = g
    return g


def since(p, g):
    """Verts made after mark(p) returned g."""
    lay = p.bm.verts.layers.int["tmpgen"]
    return [v for v in p.bm.verts if v[lay] == 0 or v[lay] > g]


# ---------------------------------------------------------------- poses
def pose_rest():
    return {"root": (0, 0, 0), "lean": 0.0, "twist": 0.0, "head": 0.0,
            "feet": [(-.08, 0, 0, 0), (.08, 0, 0, 0)],          # (x, y, lift, pitch) right, left
            "hands": [(-.2, -.03, -.02), (.2, -.03, -.02)],     # upper-body frame, z relative to hip
            "elbow": [(-.3, 1, -.2), (.3, 1, -.2)],
            "tool": ((0, -.25, -1), (0, -1, .2))}               # (handle dir, working-face dir) upper-body frame


def _walk_legs(ps, ph, stride=.13, lift=.07):
    f = []
    for side, x, off in ((0, -.08, 0.0), (1, .08, math.pi)):
        a = ph + off
        y = stride * math.cos(a)
        up = lift * max(0.0, math.sin(a))
        pitch = .35 * math.sin(a) * (1 if math.sin(a) > 0 else .4)
        f.append((x, y, up, pitch))
    ps["feet"] = f
    ps["root"] = (0, 0, .018 * (abs(math.sin(ph)) - .5))


def pose_idle(t):
    ps = pose_rest()
    ph = 2 * math.pi * t
    b = math.sin(ph)
    ps["root"] = (0, 0, -.004 + .004 * b)
    ps["lean"] = .02 + .012 * b
    ps["head"] = .03 * math.sin(ph + .8)
    ps["hands"] = [(-.2, -.03 + .01 * b, -.02 + .006 * b), (.2, -.03 - .01 * b, -.02 + .006 * b)]
    return ps


def pose_walk(t):
    ps = pose_rest()
    ph = 2 * math.pi * t
    _walk_legs(ps, ph)
    ps["lean"] = .08
    ps["twist"] = .08 * math.cos(ph)
    sw = math.cos(ph)
    # arms swing against the legs
    ps["hands"] = [(-.19, .12 * sw - .02, -.0 + .03 * abs(sw)), (.19, -.12 * sw - .02, .0 + .03 * abs(sw))]
    ps["tool"] = ((0, -.4, -1), (0, -1, .4))
    return ps


def pose_walk_carry(t):
    ps = pose_rest()
    ph = 2 * math.pi * t
    _walk_legs(ps, ph, stride=.11, lift=.06)
    ps["lean"] = .03
    ps["twist"] = .04 * math.cos(ph)
    ps["head"] = .05
    bob = .008 * math.sin(2 * ph)
    ps["hands"] = [(-.15, -.2, .31 + bob), (.15, -.2, .31 + bob)]
    ps["elbow"] = [(-1, .6, -.6), (1, .6, -.6)]
    return ps


def _arc(a, r, shz, x=0.0):
    """A point on a vertical swing arc around the shoulders. a = 0 straight down, pi/2 forward, pi up."""
    return Vector((x, -r * math.sin(a), shz - r * math.cos(a)))


def _ease(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


def pose_chop(t, shz=.27):
    """Two-handed overhead swing (axe, pick). shz = shoulder height above the hip in the upper-body frame."""
    lo, hi = .75, 3.35
    if t < .5:
        a = lo + (hi - lo) * _ease(t / .5)
    elif t < .62:
        k = (t - .5) / .12
        a = hi - (hi - lo) * k * k
    else:
        a = lo + .08 * math.sin((t - .62) / .38 * math.pi)
    up = (a - lo) / (hi - lo)
    ps = pose_rest()
    ps["feet"] = [(-.1, .06, 0, 0), (.1, -.1, 0, 0)]
    ps["root"] = (0, 0, -.03 * (1 - up))
    ps["lean"] = .3 - .38 * up
    ps["head"] = .1 - .2 * up
    ps["twist"] = -.3 * up                     # turn the shoulders so the swing passes the right ear
    r = .3
    d = Vector((0, -math.sin(a), -math.cos(a)))
    side = -.2 * math.sin(min(a, math.pi) / 2) ** 2   # hands go up beside the head, never across the face
    hr = _arc(a, r, shz, -.05 + side)
    hl = hr + d * .11 + Vector((.06, 0, 0))
    ps["hands"] = [tuple(hr), tuple(hl)]
    ps["elbow"] = [(-1, .3, -.6), (1, .3, -.6)]
    ps["tool"] = (tuple(d), (0, math.cos(a), -math.sin(a)))
    return ps


def pose_hammer(t, shz=.27):
    """One-handed hammering at waist height, the other hand steadies the work."""
    lo, hi = 1.05, 2.5
    if t < .55:
        a = lo + (hi - lo) * _ease(t / .55)
    elif t < .7:
        k = (t - .55) / .15
        a = hi - (hi - lo) * k * k
    else:
        a = lo
    ps = pose_rest()
    ps["feet"] = [(-.11, .04, 0, 0), (.11, -.06, 0, 0)]
    ps["root"] = (0, 0, -.045)
    ps["lean"] = .38
    ps["head"] = .15
    d = Vector((0, -math.sin(a), -math.cos(a)))
    hr = _arc(a, .28, shz, -.17)
    ps["hands"] = [tuple(hr), (.12, -.28, .02)]
    ps["elbow"] = [(-1, .5, -.3), (1, .4, -.6)]
    ps["tool"] = (tuple(d), (0, math.cos(a), -math.sin(a)))
    return ps


def pose_prospect(t, shz=.27):
    """Crouched low over a rock, tapping it with a pick in short one-handed strokes (prospector).
    Two taps per loop; the free hand rests on the knee."""
    lo, hi = .55, 1.25
    k = (t * 2) % 1.0
    if k < .6:
        a = lo + (hi - lo) * _ease(k / .6)
    elif k < .75:
        q = (k - .6) / .15
        a = hi - (hi - lo) * q * q
    else:
        a = lo
    ps = pose_rest()
    ps["feet"] = [(-.13, .1, 0, 0), (.12, -.12, 0, 0)]
    ps["root"] = (0, 0, -.2)
    ps["lean"] = .62
    ps["head"] = .3
    ps["twist"] = -.12
    d = Vector((0, -math.sin(a), -math.cos(a)))
    hr = _arc(a, .26, shz - .04, -.15)
    ps["hands"] = [tuple(hr), (.14, -.2, -.1)]
    ps["elbow"] = [(-1, .5, -.3), (1, .3, -.8)]
    ps["tool"] = (tuple(d), (0, math.cos(a), -math.sin(a)))
    return ps


def pose_scythe():
    ps = pose_rest()
    ps["feet"] = [(-.12, .05, 0, 0), (.1, -.1, 0, 0)]
    ps["root"] = (0, 0, -.03)
    ps["lean"] = .25
    ps["twist"] = -.35
    ps["hands"] = [(-.16, -.12, .08), (.1, -.27, .2)]
    ps["elbow"] = [(-1, .5, -.3), (1, .4, -.6)]
    ps["tool"] = ((-.2, -.8, -.42), (-1, 0, -.1))
    return ps


def pose_saw():
    ps = pose_rest()
    ps["feet"] = [(-.12, .08, 0, 0), (.1, -.08, 0, 0)]
    ps["root"] = (0, 0, -.04)
    ps["lean"] = .35
    ps["hands"] = [(-.06, -.3, .0), (.18, -.26, .0)]
    ps["elbow"] = [(-.6, 1, 0), (1, .5, -.5)]
    ps["tool"] = ((-.55, -.5, -.6), (0, -.2, -1))
    return ps


def pose_hold():
    """Standing with a tool over the right shoulder."""
    ps = pose_idle(0)
    ps["hands"] = [(-.17, -.12, .17), (.2, -.03, -.02)]
    ps["elbow"] = [(-1, .4, -.6), (.3, 1, -.2)]
    ps["tool"] = ((.15, .55, .8), (0, -.8, .55))
    return ps


POSES = {"rest": lambda t: pose_rest(), "idle": pose_idle, "walk": pose_walk, "walk-carry": pose_walk_carry,
         "work": pose_chop, "work-hammer": pose_hammer, "work-prospect": pose_prospect}


# ---------------------------------------------------------------- body
def _head(p, lk, c):
    """Head at local centre c. Hair is painted onto the head sphere; styles add a volume or two."""
    hair, skin, style = lk["hair"], lk["skin"], lk["style"]
    low = {"short": -.04, "bun": -.05, "bald": -.03, "long": -.13, "tail": -.06}[style]

    def headcol(co, n):
        r = co - c
        if style == "bald":
            if r.z > .06 or r.y < -.07:
                return skin
            return hair if r.z > low else skin
        t = kit.smooth(-.11, .01, r.y)
        zt = .08 * (1 - t) + low * t
        return hair if r.z > zt else skin
    p.sphere(HEAD_R, loc=c, colour=headcol, u=12, vv=8)
    p.sphere(.034, loc=c + Vector((0, -.158, -.015)), colour=mul(skin, .9), u=6, vv=4)          # nose
    for ex in (-.055, .055):
        p.sphere(.019, loc=c + Vector((ex, -.145, .035)), colour=C["eye"], u=6, vv=4)
    for sx in (-1, 1):
        p.sphere(.03, loc=c + Vector((sx * .16, .0, -.005)), scale=(.6, 1, 1.2), colour=skin, u=6, vv=4)  # ears
    if style == "short":
        p.sphere(.11, loc=c + Vector((0, .06, .07)), scale=(1.35, 1, .7), colour=hair, u=8, vv=5)
    elif style == "bun":
        p.sphere(.065, loc=c + Vector((0, .13, .1)), colour=hair, u=8, vv=6)
    elif style == "long":
        p.sphere(.15, loc=c + Vector((0, .06, -.06)), scale=(1.05, .75, 1.1), colour=hair, u=10, vv=6)
    elif style == "tail":
        p.limb(c + Vector((0, .15, .02)), c + Vector((0, .2, -.2)), .045, .025, seg=6, colour=hair)
    if lk["beard"]:
        p.sphere(.105, loc=c + Vector((0, -.095, -.095)), scale=(1.15, .7, .85), colour=lk["hair"], u=10, vv=6)


def draw(p, lk, ps, extra=None):
    """Draw a settler with look lk in pose ps. extra(p, sockets) may draw props (hat, tool, good) that
    follow the body; it runs before the upper body is leaned, so it can draw in the rest frame.
    Returns sockets {name: (pos, rot3x3)}."""
    hs, ws = lk["hs"], lk["ws"]
    rx, ry, rz = ps["root"]
    ankle_z = .075
    hip = Vector((rx, ry, ankle_z + .3 * hs + rz))
    thigh = shin = .165 * hs

    # legs (world frame)
    for side, (fx, fy, lift, pitch) in zip((-1, 1), ps["feet"]):
        hp = hip + Vector((side * .075 * ws, 0, 0))
        ank = Vector((fx * ws, fy + ry, ankle_z + lift))
        knee, ank = ik(hp, ank, thigh, shin, (0, -1, 0))
        p.limb(hp, knee, .062 * ws, .055, seg=7, colour=lk["trousers"])
        p.limb(knee, ank, .055, .05, seg=7, colour=lk["trousers"])
        p.box((.105, .17, .085), loc=ank + Vector((0, -.03, -.03)), rot=(pitch, 0, 0),
              colour=C["boots"], bevel=.02, wobble=NO_WOB)
        p.sphere(.06, loc=knee, colour=lk["trousers"], u=6, vv=4)

    # upper body, drawn in the rest frame around the hip, then leaned/twisted as one
    before = mark(p)
    shz = .27 * hs
    tun = lk["tunic"]
    p.cyl(.175 * ws, .125 * ws, .36 * hs, loc=hip + Vector((0, 0, .14 * hs)), seg=10, colour=tun)
    p.cyl(.18 * ws, .18 * ws, .045, loc=hip + Vector((0, 0, .03)), seg=10, colour=C["leather"])
    p.box((.05, .02, .04), loc=hip + Vector((0, -.18 * ws, .03)), colour=C["iron"], wobble=NO_WOB)   # buckle
    neck = hip + Vector((0, 0, shz + .02))
    hb = mark(p)
    hc = hip + Vector((0, 0, shz + .19))
    _head(p, lk, hc)
    head_verts = since(p, hb)
    Hm = Matrix.Translation(neck) @ rot_x(-ps["head"]).to_4x4() @ Matrix.Translation(-neck)
    xform(p, head_verts, Hm)

    socks = {}
    for i, side in enumerate((-1, 1)):
        sh = hip + Vector((side * .15 * ws, 0, shz))
        hx, hy, hz = ps["hands"][i]
        tgt = hip + Vector((hx * ws if abs(hx) > .15 else hx, hy, hz))
        el, h = ik(sh, tgt, .16, .15, ps["elbow"][i])
        p.sphere(.06, loc=sh, colour=tun, u=8, vv=5)
        p.limb(sh, el, .055, .05, seg=7, colour=tun)
        p.limb(el, h, .05, .042, seg=7, colour=tun)
        p.sphere(.052, loc=h, colour=lk["skin"], u=7, vv=5)
        if i == 0:
            td, wd = ps["tool"]
            socks["tool"] = (h.copy(), frame(td, -Vector(wd)))
    hands = [Vector(x) for x in ps["hands"]]
    mid = hip + (hands[0] + hands[1]) / 2
    socks["carry"] = (mid + Vector((0, -.03, -.05)), Matrix.Identity(3))
    socks["hat"] = (Hm @ (hc + Vector((0, 0, HAT_Z))), Hm.to_3x3())
    if extra:
        extra(p, socks)
    up = since(p, before)
    R = rot_z(ps["twist"]) @ rot_x(-ps["lean"])
    U = Matrix.Translation(hip) @ R.to_4x4() @ Matrix.Translation(-hip)
    xform(p, up, U)
    return {k: (U @ pos, R @ rot) for k, (pos, rot) in socks.items()}


def at(p, draw_fn, pos, rot):
    """Draw props with draw_fn(p) in their own frame, then move them to (pos, rot)."""
    b = mark(p)
    draw_fn(p)
    xform(p, since(p, b), Matrix.Translation(pos) @ rot.to_4x4())


def yaw_of(rot):
    """Yaw (around z) of a rotation's front (-y) relative to the settler's front."""
    f = rot @ Vector((0, -1, 0))
    return math.atan2(-f.x, -f.y) if abs(f.x) + abs(f.y) > 1e-6 else 0.0


def clean(p):
    """Drop the scratch layer mark() adds; call at the end of build()."""
    t = p.bm.verts.layers.int.get("tmpgen")
    if t:
        p.bm.verts.layers.int.remove(t)


def mark_vids(p):
    """Store each vertex's draw-order index as _VID so the VAT bake can map glTF verts back."""
    clean(p)
    lay = p.bm.verts.layers.float.get("_VID") or p.bm.verts.layers.float.new("_VID")
    for i, v in enumerate(p.bm.verts):
        v[lay] = float(i)
