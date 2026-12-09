"""Shared parts for the animal and cloth buildings (batch 2, worker H): pig farm, butcher,
sheep farm, weaver, tannery.

Everything is drawn in kit metres (x right, y back, z up, front = -y) into a build context `a`
(a.p, a.wnd, a.rng, a.socket). Callers set a.p.stage before each call unless the helper says otherwise.
"""
import math
import kit
from kit import C, mix, mul, smooth
from mathutils import noise, Vector
from parts import settlement as st


def _at(x, y, yaw):
    c, s = math.cos(yaw), math.sin(yaw)
    return lambda u, v, z: (x + u * c - v * s, y + u * s + v * c, z)


# ---------------------------------------------------------------- a small gabled cottage
def cottage(a, cx, cy, w, d, hgt, pitch, walls, roof, door_x, z0=.3, oh=.3, windows=(), chimney=None,
            gable_col=None, door=True, socle_h=None):
    """Plinth (1), frame (2), walls/door/windows (3), roof (4..4.9), chimney (4.5).
    windows: list of (facing, offset) with facing front/left/right/back. chimney: (x, y) or None.
    Returns z0. Leaves a.p.stage at 4.9."""
    p = a.p
    p.stage = 1
    st.plinth(p, w + .26, d + .26, z0, cx=cx, cy=cy)
    if door:
        p.box((.66, .28, .11), loc=(door_x, cy - d / 2 - .24, .055), colour=C["stone"], bevel=.03)
    p.stage = 2
    if walls == "plank":
        kit.plank_walls(p, w, d, hgt, z0, cx=cx, cy=cy)
    else:
        kit.timber_walls(p, w, d, hgt, z0, cx=cx, cy=cy, braces=a.rng.random() < .6)
    p.stage = 3
    if walls == "stone":
        kit.stone_socle(p, w, d, socle_h or min(hgt * .55, .6), z0, cx=cx, cy=cy)
    gc = gable_col or (C["plaster"] if walls == "timber" else C["plank"])
    kit.gable_end(p, w, d, pitch, z0 + hgt, gc, cx=cx, cy=cy)
    if door:
        st.door(a, door_x, cy - d / 2, z0)
    for facing, off in windows:
        if facing == "front":
            st.window(a, cx + off, cy - d / 2, z0 + hgt * .62, "front", shutter=None if a.variant % 3 else False)
        elif facing == "back":
            pass
        else:
            sx = -1 if facing == "left" else 1
            st.window(a, cx + sx * w / 2, cy + off, z0 + hgt * .62, facing)
    p.stage = 4
    kit.gable_roof(p, w, d, pitch, z0 + hgt, oh=oh, kind=roof, cx=cx, cy=cy)
    if chimney:
        p.stage = 4.5
        st.chimney(p, chimney[0], chimney[1], z0 + hgt + pitch * .5, 1.0, s=.28)
    p.stage = 4.9
    return z0


# ---------------------------------------------------------------- fences and walls
def rail_fence(p, pts, post_every=.75, h=.6, rails=2, gate_gap=None):
    """Post and rail fence along a polyline. gate_gap = (segment index, t0, t1) leaves an opening."""
    for k in range(len(pts) - 1):
        (x0, y0), (x1, y1) = pts[k], pts[k + 1]
        L = math.hypot(x1 - x0, y1 - y0)
        yaw = math.atan2(y1 - y0, x1 - x0)
        spans = [(0.0, 1.0)]
        if gate_gap and gate_gap[0] == k:
            spans = [(0.0, gate_gap[1]), (gate_gap[2], 1.0)]
        for t0, t1 in spans:
            sl = L * (t1 - t0)
            if sl < .05:
                continue
            n = max(1, round(sl / post_every))
            for i in range(n + 1):
                t = t0 + (t1 - t0) * i / n
                lean = .04 * math.sin(i * 2.1 + k)
                p.box((.08, .08, h + .04), loc=(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, (h + .04) / 2),
                      rot=(lean, -lean, 0), colour=C["beam"], bevel=.01, wobble=0)
            mx, my = x0 + (x1 - x0) * (t0 + t1) / 2, y0 + (y1 - y0) * (t0 + t1) / 2
            for j in range(rails):
                z = h * (.4 + .5 * j / max(1, rails - 1))
                p.box((sl + .06, .045, .07), loc=(mx, my, z), rot=(.03 * (j % 2), .015 * (k % 2 * 2 - 1), yaw),
                      colour=mix(C["plank_dark"], C["plank"], .2 + .3 * ((j + k) % 2)), bevel=.008, wobble=0)


def wattle_fence(p, pts, h=.55, bevel=.01):
    """Woven hurdle fence (stakes with horizontal withies), a lower and denser look than rails."""
    for k in range(len(pts) - 1):
        (x0, y0), (x1, y1) = pts[k], pts[k + 1]
        L = math.hypot(x1 - x0, y1 - y0)
        yaw = math.atan2(y1 - y0, x1 - x0)
        n = max(1, round(L / .55))
        for i in range(n + 1):
            t = i / n
            p.box((.06, .06, h + .1), loc=(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, (h + .1) / 2),
                  colour=C["bark"], wobble=0)
        mx, my = (x0 + x1) / 2, (y0 + y1) / 2
        for j in range(4):
            p.box((L, .05, h / 4 * .95), loc=(mx, my, h / 8 + j * h / 4), rot=(0, 0, yaw),
                  colour=mix(C["bark"], C["thatch_dark"], .25 + .3 * (j % 2)), bevel=bevel, wobble=.01)


def stone_wall(p, pts, h=.5, seed=0):
    """Dry-stone wall: a lumpy core with a darker cap course of tilted stones."""
    for k in range(len(pts) - 1):
        (x0, y0), (x1, y1) = pts[k], pts[k + 1]
        L = math.hypot(x1 - x0, y1 - y0)
        yaw = math.atan2(y1 - y0, x1 - x0)
        p.box((L + .2, .34, h), loc=((x0 + x1) / 2, (y0 + y1) / 2, h / 2), rot=(0, 0, yaw), bevel=.05, wobble=.05,
              colour=lambda co, n: mix(C["stone_dark"], C["stone"],
                                       .35 + .5 * noise.noise(co * 5 + Vector((seed, 3, 1))) + .25 * max(0, n.z)))
        n = max(2, int(L / .2))
        for i in range(n):
            t = (i + .5) / n
            p.box((.2, .34, .1), loc=(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, h + .02),
                  rot=(0, .12 * (1 if i % 2 else -1), yaw + .1 * ((i * 7) % 3 - 1)),
                  colour=C["stone_dark"] if i % 3 else C["stone"], bevel=.02, wobble=0)


# ---------------------------------------------------------------- ground patches
def patch(p, x, y, rx, ry, lo, hi, seed=0, f=3.0, z=-.03, h=.07):
    """A flat irregular ground patch (mud, grass, trodden earth)."""
    p.sphere(1.0, loc=(x, y, z), scale=(rx, ry, h), ico=2, jitter=.12, seed=seed, smooth_shade=True,
             colour=lambda co, n: mix(lo, hi, .5 + .5 * noise.noise(co * f + Vector((seed, 1, 2)))))


def mud(p, x, y, rx, ry, seed=0, puddles=3):
    """The pig pen's wallow: a dark mud patch with a few wet puddles."""
    patch(p, x, y, rx, ry, mix(C["mud"], C["coal"], .15), C["mud"], seed=seed, f=2.2, h=.08)
    for i in range(puddles):
        ang = seed + i * 2.2
        px, py = x + math.cos(ang) * rx * .4, y + math.sin(ang) * ry * .35
        p.sphere(1.0, loc=(px, py, .02), scale=(.32 - .06 * i, .22 - .04 * i, .03), ico=1, jitter=.1, seed=seed + i,
                 colour=mix(C["mud"], C["water_deep"], .3))


# ---------------------------------------------------------------- props
def trough(p, x, y, yaw=0.0, L=1.1, fill=None):
    """A plank trough on little feet; fill is the colour of what's in it (None = empty)."""
    at = _at(x, y, yaw)
    for v in (-1, 1):
        p.box((L, .05, .22), loc=at(0, v * .15, .2), rot=(v * .18, 0, yaw), colour=C["plank_dark"], bevel=.008)
    p.box((L, .26, .05), loc=at(0, 0, .1), rot=(0, 0, yaw), colour=C["plank_dark"], bevel=.008)
    for u in (-1, 1):
        p.box((.05, .38, .26), loc=at(u * (L / 2 - .02), 0, .17), rot=(0, 0, yaw), colour=C["beam"], bevel=.008)
    if fill:
        p.box((L - .1, .26, .04), loc=at(0, 0, .22), rot=(0, 0, yaw), colour=fill)


def bucket(p, x, y, s=1.0):
    p.cyl(.11 * s, .09 * s, .2 * s, loc=(x, y, .1 * s), seg=8,
          colour=lambda co, n: C["iron"] if abs(co.z - .15 * s) < .02 else C["plank_dark"])
    p.box((.2 * s, .012, .012), loc=(x, y, .24 * s), colour=C["iron"], wobble=0)


def straw(p, x, y, rx=.5, ry=.4, seed=0):
    patch(p, x, y, rx, ry, C["thatch_dark"], C["thatch"], seed=seed, f=6, z=0, h=.08)


def shelter(p, x, y, w, d, hf, hb, kind="plank"):
    """An open lean-to shelter on four posts (pig hut, loom shed). High side at the front (-y)."""
    for sx in (-1, 1):
        for sy, hh in ((-1, hf), (1, hb)):
            p.box((.1, .1, hh), loc=(x + sx * (w / 2 - .05), y + sy * (d / 2 - .05), hh / 2), colour=C["beam"], bevel=.012)
    s0 = p.stage
    p.stage = max(s0, 4)
    from parts import producers as pr
    pr.lean_to_roof(p, x, y, w, d, hf, hb, oh=.15, th=.08, kind=kind)
    p.stage = s0


def hay_rack(p, x, y, yaw=0.0, L=1.0):
    """V-shaped wooden hay rack on legs, filled with hay."""
    at = _at(x, y, yaw)
    for u in (-1, 1):
        for v in (-1, 1):
            p.limb(at(u * L / 2, v * .05, 0), at(u * L / 2, v * .32, .85), .03, .03, seg=5, colour=C["beam"])
    for v in (-1, 1):
        p.box((L + .1, .05, .05), loc=at(0, v * .32, .85), rot=(0, 0, yaw), colour=C["beam"], wobble=0)
        for i in range(5):
            u = (i - 2) / 4 * L
            p.limb(at(u, v * .06, .35), at(u, v * .3, .84), .015, .015, seg=4, colour=C["plank_dark"])
    p.sphere(1, loc=at(0, 0, .72), scale=(L / 2, .3, .2), rot=(0, 0, yaw), ico=2, jitter=.25, seed=int(x * 10),
             colour=lambda co, n: mix(C["thatch_dark"], C["meadow_yellow"], .4 + .5 * noise.noise(co * 6)))


def fleece(p, x, y, z, s=1.0, seed=0):
    p.sphere(.26 * s, loc=(x, y, z), scale=(1.2, .9, .35), ico=2, jitter=.25, seed=seed,
             colour=lambda co, n: mix(C["sack"], C["wool"], .55 + .45 * noise.noise(co * 9)))


def shearing_bench(p, x, y, yaw=0.0, seed=0):
    """Low slatted bench with a fresh fleece on it and shears on the end."""
    at = _at(x, y, yaw)
    p.box((1.1, .45, .07), loc=at(0, 0, .42), rot=(0, 0, yaw), colour=C["plank"], bevel=.01)
    for u in (-1, 1):
        for v in (-1, 1):
            p.box((.07, .07, .4), loc=at(u * .45, v * .16, .2), rot=(0, 0, yaw), colour=C["plank_dark"], wobble=0)
    fleece(p, *at(-.12, 0, .5), seed=seed)
    # shears: two bright blades on a bow spring
    p.box((.24, .035, .02), loc=at(.38, -.06, .47), rot=(0, 0, yaw + .15), colour=C["iron_light"], wobble=0)
    p.box((.24, .035, .02), loc=at(.38, .02, .47), rot=(0, 0, yaw - .15), colour=C["iron_light"], wobble=0)
    p.cyl(.04, .04, .03, loc=at(.5, -.02, .47), seg=6, colour=C["iron"])


def wool_bale(p, x, y, z=0.0, yaw=0.0):
    """One tied wool sack (a woolpack), lying down. Decoration by the bench, not the stock pile."""
    at = _at(x, y, yaw)
    p.sphere(1, loc=at(0, 0, z + .2), scale=(.38, .26, .2), rot=(0, 0, yaw), u=10, vv=6,
             colour=lambda co, n: mix(C["sack"], C["wool"], .3 + .3 * noise.noise(co * 5)))
    for u in (-.18, .18):
        p.cyl(.215, .215, .04, loc=at(u, 0, z + .2), rot=(0, math.pi / 2, yaw), seg=8, colour=C["sack_tie"],
              scale=(1.0, 1.25, 1))


def crook(p, x, y, lean=.2):
    p.limb((x, y, 0), (x + lean, y, 1.25), .02, .02, seg=4, colour=C["plank_dark"])
    p.cyl(.07, .07, .03, loc=(x + lean + .05, y, 1.3), rot=(math.pi / 2, 0, 0), seg=8, colour=C["plank_dark"])


def chopping_block(p, x, y, cleaver=True):
    """The butcher's block: a fat, short log round on three stubby legs, a cleaver bitten into it."""
    for i in range(3):
        a = i * 2.09 + .3
        p.limb((x + math.cos(a) * .22, y + math.sin(a) * .22, 0), (x + math.cos(a) * .14, y + math.sin(a) * .14, .25),
               .045, .04, seg=5, colour=C["beam"])
    p.cyl(.3, .3, .34, loc=(x, y, .42), seg=10, smooth_shade=False,
          colour=lambda co, n: C["log_end"] if n.z > .9 else C["bark"])
    if cleaver:
        p.box((.2, .025, .14), loc=(x + .05, y - .04, .64), rot=(0, .15, .35), colour=C["iron_light"], bevel=.005)
        p.limb((x + .14, y - .01, .67), (x + .36, y + .07, .72), .022, .022, seg=5, colour=C["beam"])


def hook_rack(p, x, y, yaw=0.0, L=1.3, h=1.7, hams=1, seed=0):
    """A gallows rack: two posts, a beam with iron hooks, a ham or two and a string of sausages."""
    at = _at(x, y, yaw)
    for u in (-1, 1):
        p.box((.11, .11, h), loc=at(u * L / 2, 0, h / 2), rot=(0, 0, yaw), colour=C["beam"], bevel=.012)
        p.limb(at(u * L / 2, 0, h - .35), at(u * (L / 2 - .3), 0, h - .05), .03, .03, seg=5, colour=C["beam"])
    p.box((L + .2, .1, .1), loc=at(0, 0, h), rot=(0, 0, yaw), colour=C["beam"], bevel=.012)
    n = 5
    for i in range(n):
        u = (i - (n - 1) / 2) * L / (n + .5)
        p.box((.015, .015, .14), loc=at(u, 0, h - .1), colour=C["iron"], wobble=0)
        p.box((.04, .015, .015), loc=at(u + .015, 0, h - .17), colour=C["iron"], wobble=0)
    for k in range(hams):
        u = (-1.5 + 2 * k) * L / (n + .5)
        p.sphere(.17, loc=at(u, 0, h - .42), scale=(.85, .7, 1.4), u=8, vv=6,
                 colour=lambda co, n: mix(C["meat"], C["bread"], .55 + .2 * noise.noise(co * 8)))
        p.cyl(.03, .02, .12, loc=at(u, 0, h - .2), seg=5, colour=C["fat"])
    # a string of sausages, looped
    u0 = 1.0 * L / (n + .5)
    for j in range(4):
        p.sphere(.045, loc=at(u0 + (j - 1.5) * .07, 0, h - .2 - .09 * (1.6 - abs(j - 1.5))), scale=(1, 1, 1.5),
                 u=5, vv=4, colour=mix(C["meat"], C["bark"], .35))


def counter_shutter(a, x, y, z0, w=1.2, flap_col=None):
    """A wide shop opening in a front wall (-y face at y): sill counter below, a dark interior, and the
    top-hinged shutter flap propped out on two sticks as an awning. Stage 3 for the opening, 5 for the flap."""
    p = a.p
    s0 = p.stage
    p.stage = 3
    zc = z0 + .55
    p.box((w, .06, .55), loc=(x, y - .02, zc + .3), colour=mix(C["beam"], C["window"], .55))   # dark interior
    p.box((w + .16, .1, .1), loc=(x, y - .03, zc + .6), colour=C["beam"], bevel=.01)          # lintel
    for sx in (-1, 1):
        p.box((.1, .1, .65), loc=(x + sx * (w / 2 + .03), y - .03, zc + .27), colour=C["beam"], bevel=.01)
    p.stage = 5
    p.box((w + .3, .42, .07), loc=(x, y - .22, zc), colour=C["plank"], bevel=.012)              # counter board
    for sx in (-1, 1):
        p.limb((x + sx * w * .4, y - .05, z0 + .05), (x + sx * w * .4, y - .38, zc - .03), .025, .025, seg=4,
               colour=C["beam"])
    fc = flap_col or C["plank_dark"]
    p.box((w + .2, .62, .05), loc=(x, y - .3, zc + .74), rot=(-.32, 0, 0), colour=fc, bevel=.01)   # flap awning
    for sx in (-1, 1):
        p.limb((x + sx * w * .45, y - .05, zc + .05), (x + sx * w * .45, y - .56, zc + .66), .018, .018, seg=4,
               colour=C["plank_dark"])
    p.stage = s0


def hanging_sign(p, x, y, z, colour, out=(-1, 0), size=.42):
    """Wall bracket with a hanging board in the player colour (shop sign)."""
    dx, dy = out
    p.box((abs(dx) * .7 + .05, abs(dy) * .7 + .05, .05), loc=(x + dx * .35, y + dy * .35, z), colour=C["iron"], wobble=0)
    p.limb((x, y, z - .35), (x + dx * .5, y + dy * .5, z - .02), .015, .015, seg=4, colour=C["iron"])
    for k in (.15, .55):
        p.box((.012, .012, .12), loc=(x + dx * k, y + dy * k, z - .07), colour=C["iron"], wobble=0)
    keep, p.player = p.player, True
    if dy == 0:
        p.box((size, .05, size * .7), loc=(x + dx * .35, y, z - .13 - size * .35), colour=colour, bevel=.01)
    else:
        p.box((.05, size, size * .7), loc=(x, y + dy * .35, z - .13 - size * .35), colour=colour, bevel=.01)
    p.player = keep


def vat(p, x, y, r=.38, h=.55, liquid=None, sunk=False):
    """Round tanning vat: a flared stave tub with iron hoops, a thick rim and dark liquor at the top."""
    z0 = -.05 if sunk else 0
    hh = h - (.25 if sunk else 0)
    p.cyl(r * .86, r, hh, loc=(x, y, z0 + hh / 2), seg=12, smooth_shade=False,
          colour=lambda co, n: C["iron"] if any(abs(co.z - (z0 + hh * f)) < .025 for f in (.25, .78))
          else mix(C["plank_dark"], C["beam"], .4 + .4 * noise.noise(co * 9)))
    p.cyl(r + .03, r + .03, .06, loc=(x, y, z0 + hh), seg=12, smooth_shade=False, colour=C["beam"])   # rim
    lq = liquid or mix(C["mud"], C["coal"], .45)
    p.cyl(r * .82, r * .82, .02, loc=(x, y, z0 + hh + .03), seg=12, colour=lq, smooth_shade=True)


def hide_frame(p, x, y, yaw=0.0, w=1.0, h=1.15, tilt=.25, hide=None, seed=0):
    """A square pole frame leaned back on a prop, with a hide laced and stretched inside it."""
    at = _at(x, y, yaw)
    # frame in its own plane, leaning back by `tilt`
    ct, stt = math.cos(tilt), math.sin(tilt)

    def fp(u, z):
        return at(u, z * stt, z * ct)
    for u in (-w / 2, w / 2):
        p.limb(fp(u, 0), fp(u, h), .045, .04, seg=5, colour=C["bark"])
    for z in (.18, h - .06):
        p.limb(fp(-w / 2 - .08, z), fp(w / 2 + .08, z), .04, .04, seg=5, colour=C["bark"])
    p.limb(fp(0, h * .8), at(0, h * .8 * stt + .5, 0), .025, .025, seg=4, colour=C["bark"])   # prop behind
    hc = hide or mix(C["hide"], C["sack"], .35)    # the pale flesh side faces out
    zc = (h + .18) / 2
    hv = p.sphere(1, loc=fp(0, zc), scale=(w * .36, .025, (h - .3) * .4), rot=(-tilt, 0, yaw), ico=2, jitter=.15,
                  seed=seed, smooth_shade=True,
                  colour=lambda co, n: mix(mul(hc, .85), hc, .5 + .5 * noise.noise(co * 4 + Vector((seed, 0, 0)))))
    for su in (-1, 1):   # the four leg flaps pulled out to the corners
        for sz in (-1, 1):
            p.sphere(1, loc=fp(su * w * .33, zc + sz * (h - .3) * .38), scale=(.12, .02, .07),
                     rot=(-tilt, su * sz * .7, yaw), u=6, vv=4, colour=mul(hc, .92))
    for i in range(4):  # lacing
        for u in (-1, 1):
            z = .3 + i * (h - .5) / 3
            p.limb(fp(u * (w / 2 - .01), z), fp(u * w * .34, z), .008, .008, seg=3, colour=C["thatch_dark"])
    return hv


def drying_rail(p, x, y, yaw=0.0, L=1.6, h=1.35, cloths=(), seed=0):
    """Two posts and a pole; each cloth is (u, width, drop, colour) hanging over the pole."""
    at = _at(x, y, yaw)
    for u in (-1, 1):
        p.box((.09, .09, h), loc=at(u * L / 2, 0, h / 2), rot=(0, 0, yaw), colour=C["beam"], bevel=.01)
        p.limb(at(u * L / 2, -.25, 0), at(u * L / 2, -.02, h * .55), .025, .025, seg=4, colour=C["beam"])
    p.limb(at(-L / 2 - .1, 0, h + .02), at(L / 2 + .1, 0, h + .02), .03, .03, seg=6, colour=C["plank_dark"])
    for u, cw, drop, col in cloths:
        for side in (-1, 1):
            dz = drop * (1.0 if side < 0 else .7)
            p.box((cw, .025, dz), loc=at(u, side * .045, h - dz / 2 + .02), rot=(side * .06, 0, yaw),
                  colour=lambda co, n, c=col: mix(mul(c, .85), c, .4 + .6 * smooth(h - 1.2, h, co.z)),
                  bevel=.005, wobble=.02 if side < 0 else 0)


def loom(p, x, y, yaw=0.0, w=1.15, cloth=None, move=0):
    """A big floor loom: four posts, beams, the warp as a pale sheet with the woven cloth rolled at the
    front, a heddle frame hanging from the top, the beater (a reed bar on two swords hanging from the
    side frames, just in front of the heddles) and a bench. Front of the loom (weaver side) faces -y.
    move: _MOVE tag for the beater, which swings back and forth along the loom's y (pump). Returns the
    beater's hub."""
    at = _at(x, y, yaw)
    for u in (-1, 1):
        for v, hh in ((-.35, .85), (.35, 1.45)):
            p.box((.08, .08, hh), loc=at(u * w / 2, v, hh / 2), rot=(0, 0, yaw), colour=C["beam"], bevel=.01)
        p.box((.07, .78, .07), loc=at(u * w / 2, 0, .82), rot=(0, 0, yaw), colour=C["beam"], wobble=0)
        p.box((.07, .07, .7), loc=at(u * w / 2, .35, 1.1), rot=(0, 0, yaw), colour=C["beam"], wobble=0)
    p.box((w + .14, .08, .08), loc=at(0, .35, 1.45), rot=(0, 0, yaw), colour=C["beam"], wobble=0)   # top crossbar
    cc = cloth or C["cloth"]
    p.cyl(.07, .07, w, loc=at(0, .35, 1.0), rot=(0, math.pi / 2, yaw), seg=8, colour=C["plank_dark"])   # warp beam
    p.cyl(.1, .1, w - .1, loc=at(0, -.35, .78), rot=(0, math.pi / 2, yaw), seg=8, colour=cc)   # cloth beam (woven roll)
    # warp threads: pale sheet from the warp beam to the cloth beam, woven part in cloth colour near the front
    ang = math.atan2(1.0 - .82, .7)
    p.box((w - .14, .7, .015), loc=at(0, 0, .91), rot=(ang, 0, yaw), colour=C["wool"], wobble=0)
    p.box((w - .14, .28, .02), loc=at(0, -.21, .86), rot=(ang, 0, yaw), colour=cc, wobble=0)
    for i in range(4):  # warp lines (4, to pay for the beater's triangles)
        u = (i - 1.5) / 1.5 * (w / 2 - .12)
        p.box((.012, .72, .02), loc=at(u, 0, .925), rot=(ang, 0, yaw), colour=C["sack"], wobble=0)
    # heddle frame hanging from the crossbar
    p.box((w - .1, .04, .3), loc=at(0, .05, 1.15), rot=(0, 0, yaw), colour=C["plank"], bevel=.005)
    # (the two hair-thin heddle cords went: invisible at game zoom, and the beater needed the triangles)
    # the beater: two swords from the side frames down to a heavy reed bar across the warp
    keep, p.move = p.move, move
    for u in (-1, 1):
        p.box((.05, .05, .42), loc=at(u * (w / 2 - .09), -.12, 1.17), rot=(0, 0, yaw), colour=C["plank_dark"], wobble=0)
    p.box((w - .12, .1, .12), loc=at(0, -.12, 1.0), rot=(0, 0, yaw), colour=C["beam"], wobble=0)    # reed bar
    p.move = keep
    # weaver's bench
    p.box((w * .8, .25, .05), loc=at(0, -.68, .42), rot=(0, 0, yaw), colour=C["plank"], bevel=.01)
    for u in (-1, 1):
        p.box((.06, .2, .4), loc=at(u * w * .32, -.68, .2), rot=(0, 0, yaw), colour=C["plank_dark"], wobble=0)
    return at(0, -.12, 1.1)
