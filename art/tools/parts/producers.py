"""Shared parts for producer buildings (sawmill, quarry, and later workshops).

Everything draws through kit primitives into a Piece, so stage tags, weathering and the palette
rules apply as usual. Positions are kit metres (x right, y back, z up, front = -y).
"""
import math
import kit
from kit import C, mix, mul, smooth
from mathutils import noise, Vector


def construction_site_at(p, cx, w, d, z0, hgt, cy=0.0):
    """kit.construction_site centred on (cx, cy) instead of the origin (for off-centre footprints)."""
    before = set(p.bm.verts)
    kit.construction_site(p, w, d, z0, hgt)
    for v in p.bm.verts:
        if v not in before:
            v.co.x += cx
            v.co.y += cy


def lean_to_roof(p, x, y, w, d, front_h, back_h, oh=.25, th=.1, kind="plank"):
    """Mono-pitch roof over (x, y, w, d), high at the front (-y), low at the back. Stage 4..4.9."""
    ang = math.atan2(front_h - back_h, d)
    L = (d + 2 * oh) / math.cos(ang)
    zc = (front_h + back_h) / 2 + th / 2 + .04
    s0 = p.stage
    if kind == "plank":
        n = max(6, int((w + 2 * oh) / .26))
        bw = (w + 2 * oh) / n
        for i in range(n):
            p.stage = s0 + .1 + .8 * i / n
            c = mix(C["plank_dark"], C["plank"], .25 + .6 * ((i * 7) % 5) / 4)
            p.box((bw * 1.02, L, th * (.8 if i % 2 else 1.0)), loc=(x - (w / 2 + oh) + bw * (i + .5), y, zc + (i % 2) * .02),
                  rot=(-ang, 0, 0), colour=c, bevel=.01, sag=.03)
        p.stage = s0 + .9
        for k in (-.3, .3):  # battens
            p.box((w - .1, .07, .05), loc=(x, y + k * d, zc + .06 - k * d * math.tan(ang) * 1.0),
                  rot=(-ang, 0, 0), colour=C["beam"], bevel=.01)
    else:
        lo, hi = (C["thatch_dark"], C["thatch"]) if kind == "thatch" else (C["roof_tile_dark"], C["roof_tile"])
        z_lo, z_hi = back_h, front_h

        def rc(co, n):
            t = smooth(z_lo - oh, z_hi + oh, co.z)
            c = mix(lo, hi, .3 + .7 * t)
            if kind == "thatch":
                c = mul(c, 1 + .25 * kit.WEATHER["amount"] * noise.noise(Vector((co.x * 7, co.y * .8, co.z * .8))))
            m = smooth(.1, .5, noise.noise(co * 1.4 + Vector((2.0, 9.0, 1.0)))) * (1 - t) * kit.WEATHER["moss"] * kit.WEATHER["amount"]
            return mix(c, C["moss"], m * 1.6)
        p.stage = s0
        p.box((w + 2 * oh, L, th), loc=(x, y, zc), rot=(-ang, 0, 0), colour=rc, bevel=.03, sag=kit.WEATHER["roof_sag"])
        courses = 3 if kind == "thatch" else 5
        for i in range(courses):
            p.stage = s0 + .1 + .7 * i / courses      # from the low back eave up to the front
            f = (i + .5) / courses
            yy = y + d / 2 + oh - f * (d + 2 * oh)
            zz = back_h + f * (front_h - back_h) + th * (1.3 if kind == "thatch" else .9) + .04
            p.box((w + 2 * oh + .04, L / courses * 1.12, th * (.7 if kind == "thatch" else .35)), loc=(x, yy, zz),
                  rot=(-ang + .1, 0, 0), colour=rc, bevel=.03 if kind == "thatch" else .012,
                  wobble=.03 if kind == "thatch" else .012)
    p.stage = s0


def trestle(p, x, y, w=.7, h=.6):
    """A saw horse / log trestle: a bar along x on two pairs of crossed legs."""
    for sx in (-1, 1):
        lx = x + sx * (w / 2 - .06)
        p.limb((lx, y - .2, 0), (lx, y + .06, h), .035, .03, seg=5, colour=C["plank_dark"])
        p.limb((lx, y + .2, 0), (lx, y - .06, h), .035, .03, seg=5, colour=C["plank_dark"])
    p.box((w, .11, .09), loc=(x, y, h + .02), colour=C["beam"], bevel=.015)


def frame_saw(p, x, y, h=2.4):
    """A tall upright frame saw: two posts, cross heads, a sash with a bright blade. Blade plane = y-z."""
    span = 1.2
    for sx in (-1, 1):
        p.box((.19, .22, h), loc=(x + sx * span / 2, y, h / 2), colour=C["plank"], bevel=.025)
        p.box((.3, .55, .16), loc=(x + sx * span / 2, y, .08), colour=C["beam"], bevel=.02)   # foot
    p.box((span + .45, .24, .19), loc=(x, y, h + .02), colour=C["plank"], bevel=.02)            # top head
    p.box((span + .1, .14, .12), loc=(x, y, .28), colour=C["beam"], bevel=.015)                # bottom rail
    # sash: a lighter wooden rectangle that runs in the posts, holding the blade taut
    sz0, sz1 = .95, h - .35
    for z in (sz0, sz1):
        p.box((span - .12, .1, .09), loc=(x, y, z), colour=C["beam"], bevel=.012)
    for sx in (-1, 1):
        p.box((.08, .09, sz1 - sz0 + .05), loc=(x + sx * (span / 2 - .1), y, (sz0 + sz1) / 2), colour=C["beam"], bevel=.01)
    p.box((.05, .26, sz1 - sz0 + .45), loc=(x, y, (sz0 + sz1) / 2 - .15), colour=C["iron_light"], bevel=.006)  # blade
    for z in (sz0 - .02, sz1 + .02):  # iron straps
        p.box((.09, .14, .06), loc=(x, y, z), colour=C["iron"])
    # crank wheel on the side post: the thing that drives the sash
    p.cyl(.32, .32, .07, loc=(x + span / 2 + .14, y, 1.35), rot=(0, math.pi / 2, 0), seg=12, colour=C["plank_dark"], smooth_shade=False, bevel=.01)
    p.cyl(.07, .07, .14, loc=(x + span / 2 + .16, y, 1.35), rot=(0, math.pi / 2, 0), seg=6, colour=C["iron"])
    p.limb((x + span / 2 + .22, y + .22, 1.5), (x + span / 2 + .2, y + .02, sz0 + .2), .025, .025, seg=4, colour=C["iron"])  # pitman rod


def sawdust(p, x, y, r=.4):
    """A low, pale heap of sawdust and shavings on the ground (decoration, not stock)."""
    p.sphere(r, loc=(x, y, 0), scale=(1, .8, .18), ico=2, jitter=.18, seed=int(x * 13 + y * 7),
             colour=lambda co, n: mix(C["sand"], C["plank"], .35 + .3 * noise.noise(co * 5)), smooth_shade=True)


def grindstone(p, x, y):
    for sx in (-1, 1):
        p.box((.06, .3, .5), loc=(x + sx * .14, y, .25), colour=C["plank_dark"], bevel=.01)
    p.cyl(.24, .24, .12, loc=(x, y, .45), rot=(0, math.pi / 2, 0), seg=12, colour=C["stone"], smooth_shade=False)
    p.limb((x - .2, y, .45), (x + .25, y, .45), .025, .025, seg=4, colour=C["iron"])


# ---------------------------------------------------------------- quarry / stone yard
def chippings(p, x, y, rx=1.0, ry=.8, seed=0):
    """A flat patch of stone chippings and dust with a few loose chips on it."""
    p.sphere(1.0, loc=(x, y, -.03), scale=(rx, ry, .07), ico=2, jitter=.15, seed=seed, smooth_shade=True,
             colour=lambda co, n: mix(C["paved"], C["stone"], .5 + .5 * noise.noise(co * 4 + Vector((seed, 0, 0)))))
    for i in range(7):
        a = i * 2.39 + seed
        d = .35 + (i * .37 % 1) * .5
        p.box((.09, .07, .05), loc=(x + math.cos(a) * rx * d, y + math.sin(a) * ry * d, .04),
              rot=(.3 * i, .2 * i, a), colour=C["stone_dark"] if i % 2 else C["stone"], bevel=.01, wobble=0)


def rough_stone(p, loc, size, seed=0, yaw=0.0):
    """An undressed boulder (not a good): grey, lumpy, flat-shaded."""
    p.sphere(1.0, loc=loc, scale=size, rot=(0, 0, yaw), ico=1, jitter=.22, seed=seed, smooth_shade=False,
             colour=lambda co, n: mix(C["stone_dark"], C["stone"], .45 + .5 * max(0, n.z)))


def shear_hoist(p, x, y, h=2.6, spread=.9, seed=0):
    """Three-legged shear hoist with a pulley, rope, hook and a rough block hanging from it."""
    apex = (x, y + .05, h)
    feet = [(x - spread, y - spread * .55, 0), (x + spread, y - spread * .55, 0), (x, y + spread * 1.05, 0)]
    for f in feet:
        p.limb(f, (apex[0] + (f[0] - x) * .05, apex[1] + (f[1] - y) * .05, h + .12), .06, .045, seg=6, colour=C["bark"])
    p.box((.18, .18, .14), loc=(x, y + .05, h + .05), colour=C["beam"], bevel=.02)        # head lashing block
    p.cyl(.1, .1, .07, loc=(x, y - .02, h - .12), rot=(0, math.pi / 2, 0), seg=10, colour=C["iron"])  # pulley
    rope_lo = 1.05
    p.limb((x, y - .02, h - .2), (x, y - .02, rope_lo + .1), .018, .018, seg=4, colour=C["thatch_dark"])
    p.limb((x, y - .02, h - .1), (x + spread * .55, y - spread * .3, .95), .016, .016, seg=4, colour=C["thatch_dark"])  # to winch
    p.box((.05, .1, .14), loc=(x, y - .02, rope_lo + .02), colour=C["iron"])           # hook
    rough_stone(p, (x, y - .02, rope_lo - .22), (.32, .26, .22), seed=seed)
    # winch drum on the front legs
    wx, wy = x + spread * .6, y - spread * .33
    p.cyl(.09, .09, .5, loc=(wx, wy, .9), rot=(math.pi / 2, 0, .5), seg=8, colour=C["plank_dark"])
    p.limb((wx - .1, wy - .2, .9), (wx - .1, wy - .25, .62), .02, .02, seg=4, colour=C["beam"])  # crank handle


def stone_sledge(p, x, y, yaw=0.0):
    """A wooden sledge for dragging blocks: two upturned runners and a plank deck."""
    ca, sa = math.cos(yaw), math.sin(yaw)

    def at(u, v, z):
        return (x + u * ca - v * sa, y + u * sa + v * ca, z)
    for v in (-.28, .28):
        p.box((1.3, .08, .1), loc=at(0, v, .05), rot=(0, 0, yaw), colour=C["beam"], bevel=.015)
        p.box((.3, .08, .1), loc=at(.72, v, .13), rot=(0, -.6, yaw), colour=C["beam"], bevel=.015)
    for i in range(5):
        p.box((.2, .7, .05), loc=at(-.5 + i * .23, 0, .13), rot=(0, 0, yaw), colour=C["plank"] if i % 2 else C["plank_dark"], bevel=.008)
    p.limb(at(.85, -.25, .2), at(1.25, 0, .25), .02, .02, seg=4, colour=C["thatch_dark"])   # tow rope
    p.limb(at(.85, .25, .2), at(1.25, 0, .25), .02, .02, seg=4, colour=C["thatch_dark"])


def banker(p, x, y, yaw=0.0, seed=0):
    """A mason's banker: a heavy low bench with a half-dressed block, mallet and chisel."""
    ca, sa = math.cos(yaw), math.sin(yaw)

    def at(u, v, z):
        return (x + u * ca - v * sa, y + u * sa + v * ca, z)
    for u in (-.42, .42):
        p.box((.2, .5, .5), loc=at(u, 0, .25), rot=(0, 0, yaw), colour=C["stone_dark"], bevel=.03)   # stone trestles
    p.box((1.15, .6, .12), loc=at(0, 0, .56), rot=(0, 0, yaw), colour=C["beam"], bevel=.02)          # oak top
    # the workpiece: rough on the left, dressed and squared on the right
    rough_stone(p, at(-.18, 0, .78), (.24, .22, .2), seed=seed, yaw=yaw)
    p.box((.3, .3, .26), loc=at(.17, 0, .75), rot=(0, 0, yaw + .05), colour=C["stone"], bevel=.03)
    p.limb(at(.42, -.18, .64), at(.62, -.05, .64), .02, .02, seg=4, colour=C["plank_dark"])          # mallet handle
    p.cyl(.06, .06, .14, loc=at(.42, -.18, .66), rot=(0, math.pi / 2, yaw + .6), seg=6, colour=C["plank_dark"])
    p.box((.2, .025, .025), loc=at(-.35, -.22, .64), rot=(0, 0, yaw + .3), colour=C["iron_light"])  # chisel
