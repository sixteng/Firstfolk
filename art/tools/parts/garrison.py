"""Batch 10 (worker H): shared pieces for the soldiers' buildings, the watchtower and the barracks.

The military mark is the shield board (`shield_board`): a heater-shield-shaped board in player colour with
a dark rim, a pale chevron and an iron boss. Nothing else in the game carries it. Also here: rough coursed
stone walls with a batter, arrow slits, a crenellated or palisaded parapet, a pyramid roof in shingle or
tile, the wind-facing banner, spears, round shields, the straw practice dummy and the pell (a hacked post).

Kit metres, x right, y back, z up, front = -y. Callers set p.stage. `yaw` turns a piece about z:
0 faces the front, pi/2 the right (+x), pi the back, -pi/2 the left.
"""
import math
import kit
from kit import C, mix, mul, smooth, noise, Vector

FACES = {"front": 0.0, "right": math.pi / 2, "back": math.pi, "left": -math.pi / 2}
PALE = mix(C["plank"], C["plaster"], .6)            # painted chevrons and shield faces
SHINGLE = (mix(C["beam"], C["stone_dark"], .4), mix(C["plank_dark"], C["stone"], .5))
TIMBER = mix(C["beam"], C["plank_dark"], .45)       # heavy squared timber


def placer(x, y, yaw):
    """at(u, v, z): u to the right along the wall as seen from outside, v outwards from it."""
    c, s = math.cos(yaw), math.sin(yaw)
    return lambda u, v, z: (x + u * c + v * s, y + u * s - v * c, z)


# ---------------------------------------------------------------- the military mark
def _shield_outline(w, h):
    return [(-w / 2, h * .42), (0, h * .5), (w / 2, h * .42), (w / 2, h * .02), (w * .33, -h * .28), (0, -h * .5),
            (-w * .33, -h * .28), (-w / 2, h * .02)]


def shield_board(p, x, y, z, yaw=0.0, w=.6, h=.75, colour=None):
    """The military mark: a player-colour shield board on a wall (its centre at height z, back at x, y)."""
    at = placer(x, y, yaw)

    def plate(ww, hh, v0, th, col):
        a, b = Vector(at(0, 0, 0)), Vector(at(0, th, 0))
        p.prism([at(u, v0, z + k) for u, k in _shield_outline(ww, hh)], b - a, col)
    plate(w + .12, h + .13, 0, .05, C["beam"])
    keep, p.player = p.player, True
    plate(w, h, .05, .035, colour or C["p_blue"])
    p.player = keep
    out = Vector(at(0, .02, 0)) - Vector(at(0, 0, 0))
    for s in (-1, 1):                                                  # chevron
        p.prism([at(s * w * .46, .085, z - h * .1), at(s * w * .46, .085, z + h * .06),
                 at(0, .085, z + h * .28), at(0, .085, z + h * .12)], out, PALE)
    p.sphere(w * .11, loc=at(0, .09, z - h * .12), u=6, vv=4, colour=C["iron_light"])


def round_shield(p, x, y, z, yaw=0.0, r=.2, tilt=0.0, player=False, face=None):
    """A small round wooden shield with an iron boss, hung on a wall or leaning (tilt)."""
    at = placer(x, y, yaw)
    rot = (math.pi / 2 - tilt, 0, yaw)
    p.cyl(r, r, .04, loc=at(0, .03, z), rot=rot, seg=8, colour=C["iron"], smooth_shade=False)
    keep, p.player = p.player, player
    p.cyl(r * .86, r * .86, .03, loc=at(0, .055, z), rot=rot, seg=8,
          colour=C["p_blue"] if player else (face or C["plank"]), smooth_shade=False)
    p.player = keep
    p.sphere(r * .28, loc=at(0, .075, z), u=6, vv=4, colour=C["iron_light"])


def wind_banner(a, z0, h=1.35, L=.95, fh=.5):
    """A proper banner on a pole at the model origin: a long swallowtail that faces the wind (_MOVE 1,
    hub_0 on the vertical axis; META effects hub_0 = windward)."""
    p = a.p
    p.cyl(.035, .025, h, loc=(0, 0, z0 + h / 2), seg=6, colour=C["plank_dark"])
    p.cyl(.05, 0, .14, loc=(0, 0, z0 + h + .06), seg=4, colour=C["iron_light"], smooth_shade=False)
    zt = z0 + h - .06
    keep_m, p.move = p.move, 1
    keep, p.player = p.player, True
    th = (0, .03, 0)
    p.prism([(.03, -.015, zt), (L * .55, -.015, zt - .03), (L * .55, -.015, zt - fh - .02), (.03, -.015, zt - fh)],
            th, C["p_blue"])
    p.prism([(L * .55, -.015, zt - .03), (L, -.015, zt), (L * .8, -.015, zt - fh * .5), (L, -.015, zt - fh * 1.02),
             (L * .55, -.015, zt - fh - .02)], th, mul(C["p_blue"], .88))
    p.player = keep
    p.prism([(L * .2, -.02, zt - .02), (L * .32, -.02, zt - .025), (L * .32, -.02, zt - fh), (L * .2, -.02, zt - fh)],
            (0, .04, 0), PALE)
    for z in (zt - .02, zt - fh + .02):
        p.cyl(.045, .045, .03, loc=(0, 0, z), seg=6, colour=C["iron"])
    p.move = keep_m
    a.socket("hub_0", (0, 0, zt - fh / 2), yaw=0.0)


# ---------------------------------------------------------------- walls
def stone_colour(rng):
    return mix(mul(C["stone_dark"], 1.05), C["stone"], rng.uniform(.1, 1.0))


def rough_stone(p, rng, w, d, h, z0, cx=0.0, cy=0.0, batter=0.0, course=.28, gaps=(), split=None):
    """Rough coursed stone: a dark core and uneven proud blocks with big corner stones. batter = how much
    each side leans in from foot to top. gaps: (face, u0, u1, z_lo, z_hi), u to the right seen from
    outside. split = (z, stage): courses above z go up at that later stage."""
    n = max(1, round(h / course))
    ch = h / n
    s0 = p.stage
    core = mix(C["stone_dark"], C["mud"], .25)
    for k in range(n):
        zc = z0 + (k + .5) * ch
        p.stage = split[1] if split and zc > split[0] else s0
        lean = batter * (k + .5) / n
        ww, dd = w - 2 * lean, d - 2 * lean
        p.box((ww - .06, dd - .06, ch + .005), loc=(cx, cy, zc), colour=core, wobble=0)
        for fi, (face, yaw) in enumerate(FACES.items()):
            L, off = (ww, dd / 2) if face in ("front", "back") else (dd, ww / 2)
            at = placer(cx, cy, yaw)
            # corner stones: long on alternate faces, so they look bonded
            q = .42 if (k + fi) % 2 else .24
            u, end = -L / 2, L / 2
            spans = [(u, u + q), (end - (.66 - q), end)]
            x = u + q
            while x < end - (.66 - q) - .05:
                b = min(rng.uniform(.3, .52), end - (.66 - q) - x)
                if end - (.66 - q) - x - b < .16:
                    b = end - (.66 - q) - x
                spans.append((x, x + b))
                x += b
            for u0, u1 in spans:
                for g in gaps:                   # trim blocks at openings
                    if g[0] == face and zc + ch * .4 > g[3] and zc - ch * .4 < g[4] and u1 > g[1] and u0 < g[2]:
                        if u0 < g[1]:
                            u1 = g[1]
                        elif u1 > g[2]:
                            u0 = g[2]
                        else:
                            u1 = u0
                if u1 - u0 < .07:
                    continue
                out = rng.uniform(.0, .035)
                p.box((u1 - u0 - .025, .1, ch - .025), loc=at((u0 + u1) / 2, off - .045 + out, zc),
                      rot=(0, rng.uniform(-.02, .02), yaw), colour=stone_colour(rng), wobble=0)
    p.stage = s0


def stone_stack(p, rng, x, y, z0, z1, s=.42, course=.3):
    """A rough stone chimney stack: courses of slightly different size and tone under a flat cap."""
    n = max(1, round((z1 - z0) / course))
    ch = (z1 - z0) / n
    for k in range(n):
        e = s + rng.uniform(-.03, .04)
        p.box((e, s + rng.uniform(-.03, .04), ch - .015), loc=(x, y, z0 + (k + .5) * ch), colour=stone_colour(rng),
              rot=(0, 0, rng.uniform(-.03, .03)), wobble=0)
    p.box((s - .06, s - .06, z1 - z0), loc=(x, y, (z0 + z1) / 2), colour=C["stone_dark"], wobble=0)
    p.box((s + .1, s + .1, .09), loc=(x, y, z1), colour=C["stone_dark"], wobble=0)


def arrow_slit(a, x, y, z, yaw=0.0, h=.46, w=.09, frame=None):
    """A tall narrow slit with a stone (or timber) surround; the glow behind it shows at night."""
    p = a.p
    at = placer(x, y, yaw)
    fc = frame or mul(C["stone"], 1.08)
    for s in (-1, 1):
        p.box((.09, .1, h + .02), loc=at(s * (w / 2 + .045), .02, z), rot=(0, 0, yaw), colour=fc, wobble=0)
    for s in (-1, 1):
        p.box((w + .24, .12, .09), loc=at(0, .02, z + s * (h / 2 + .04)), rot=(0, 0, yaw), colour=fc, wobble=0)
    a.wnd.box((w, .05, h), loc=at(0, .02, z), rot=(0, 0, yaw), colour=C["window"], wobble=0)


def timber_storey(p, w, d, h, z0, kind="log", cx=0.0, cy=0.0, stick=.14):
    """A heavy timber storey: log (stacked round logs crossing at the corners), board (thick upright
    planks behind belt rails) or frame (plaster in a stout frame). stick = how far log ends pass the corners. Frame at p.stage, the infill at 3."""
    s0 = p.stage
    top = z0 + h
    if kind == "log":
        r = .11
        n = max(3, round(h / (r * 1.8)))
        step = h / n
        for k in range(n):
            p.stage = max(s0, 2.5 if k < n / 2 else 3)
            z = z0 + (k + .5) * step
            c = mix(C["bark"], C["plank_dark"], .35 + .3 * ((k * 5) % 3) / 2)
            for s in (-1, 1):
                for ax in (0, 1):
                    L = (w if ax == 0 else d) + 2 * stick
                    loc = (cx, cy + s * (d / 2 - .06), z) if ax == 0 else (cx + s * (w / 2 - .06), cy, z + step * .5)
                    if ax == 1 and k == n - 1:
                        loc = (loc[0], loc[1], z + step * .25)
                    p.cyl(r, r, L, loc=loc, rot=(0, math.pi / 2, 0) if ax == 0 else (math.pi / 2, 0, 0), seg=6,
                          colour=lambda co, nn, c=c, ax=ax: C["log_end"] if abs(nn[ax]) > .9 else c)
        p.stage = max(s0, 3)
        p.box((w - .2, d - .2, h), loc=(cx, cy, z0 + h / 2), colour=C["bark_dark"], wobble=0)
    else:
        for sx in (-1, 1):
            for sy in (-1, 1):
                p.box((.18, .18, h), loc=(cx + sx * (w / 2 - .06), cy + sy * (d / 2 - .06), z0 + h / 2),
                      colour=C["beam"], wobble=0)
        for z in (z0 + .07, top - .07):
            for s in (-1, 1):
                p.box((w + .1, .14, .14), loc=(cx, cy + s * (d / 2 - .02), z), colour=C["beam"], wobble=0)
                p.box((.14, d + .1, .14), loc=(cx + s * (w / 2 - .02), cy, z), colour=C["beam"], wobble=0)
        p.stage = max(s0, 3)
        if kind == "board":
            p.box((w - .12, d - .12, h), loc=(cx, cy, z0 + h / 2), colour=C["plank_dark"], wobble=0)
            for face, yaw in FACES.items():
                L, off = (w, d / 2) if face in ("front", "back") else (d, w / 2)
                at = placer(cx, cy, yaw)
                n = round(L / .32)
                for i in range(n):
                    p.box((L / n - .02, .06, h - .2), loc=at(-L / 2 + L * (i + .5) / n, off - .05, z0 + h / 2),
                          rot=(0, 0, yaw), wobble=0,
                          colour=mix(TIMBER, C["plank_dark"], .3 + .7 * ((i * 7 + int(yaw * 3)) % 5) / 4))
                p.box((L, .06, .1), loc=at(0, off - .005, z0 + h * .5), rot=(0, 0, yaw), colour=C["beam"], wobble=0)
        else:
            def plaster(co, n):
                c = mix(C["plaster_shade"], C["plaster"], smooth(z0, top, co.z))
                return mix(c, C["dirt"], .3 * smooth(.0, .5, noise.noise(co * 2.5 + kit.NOISE_OFS)))
            p.box((w - .1, d - .1, h), loc=(cx, cy, z0 + h / 2), colour=plaster)
            for face, yaw in FACES.items():
                L, off = (w, d / 2) if face in ("front", "back") else (d, w / 2)
                at = placer(cx, cy, yaw)
                for s in (-1, 1):              # corner braces
                    ang = math.atan2(h * .75, L * .22)
                    p.box((.1, .06, math.hypot(h * .75, L * .22)), loc=at(s * L * .36, off - .03, z0 + h / 2),
                          rot=(0, s * (math.pi / 2 - ang), yaw), colour=C["beam"], wobble=0)
    p.stage = s0


def parapet(p, w, z0, kind="crenel", h=.5, rng=None):
    """The breastwork round a square fighting platform of width w: crenel = thick boards with merlons,
    palisade = a row of sharpened stakes."""
    for fi, (face, yaw) in enumerate(FACES.items()):
        at = placer(0, 0, yaw)
        off = w / 2 - .06
        z = z0 + .012 * (fi % 2)          # the sides meet at the corners: never coplanar
        if kind == "crenel":
            p.box((w, .09, h * .62), loc=at(0, off, z + h * .31), rot=(0, 0, yaw), colour=TIMBER, wobble=0)
            p.box((w + .06, .13, .07), loc=at(0, off, z + h * .62), rot=(0, 0, yaw), colour=C["beam"], wobble=0)
            n = 4
            for i in range(n):
                u = -w / 2 + .23 + (w - .46) * i / (n - 1)
                p.box((.42, .1, h * .5), loc=at(u, off, z + h * .88), rot=(0, 0, yaw),
                      colour=mix(TIMBER, C["plank_dark"], .5 + .4 * (i % 2)), wobble=0)
                p.box((.46, .14, .05), loc=at(u, off, z + h * 1.14), rot=(0, 0, yaw), colour=C["beam"], wobble=0)
        else:
            n = 9
            for i in range(n):
                u = -w / 2 + .1 + (w - .2) * i / (n - 1)
                hh = h * ((1.15 if i % 5 in (0, 1) else .82) + .06 * ((i * 7) % 3))
                c = mix(C["bark"], C["plank_dark"], .4 + .5 * ((i * 5) % 4) / 3)
                p.cyl(.135, .125, hh, loc=at(u, off, z + hh / 2), seg=5, colour=c, smooth_shade=False)
                p.cyl(.125, 0, .18, loc=at(u, off, z + hh + .08), seg=5, colour=C["log_end"], smooth_shade=False)
            p.box((w - .1, .06, .09), loc=at(0, off - .13, z + h * .55), rot=(0, 0, yaw), colour=C["beam"], wobble=0)


def pyramid_roof(p, half, rise, z0, kind="shingle", courses=5, sides=4):
    """A steep pointed roof at the origin in lapped courses, eaves first (stage +.1 .. +.8). half = eave
    half-width."""
    lo, hi = SHINGLE if kind == "shingle" else (C["roof_tile_dark"], C["roof_tile"])
    s0 = p.stage
    f = 1 / math.cos(math.pi / sides)
    for i in range(courses):
        p.stage = s0 + .1 + .7 * i / courses
        t0, t1 = i / courses, (i + 1) / courses
        r0, r1 = half * (1 - t0) * f, half * (1 - t1) * f
        ch = rise / courses

        def col(co, n, i=i):
            c = mix(lo, hi, .3 + .2 * (i % 2) + .55 * noise.noise(co * 4 + kit.NOISE_OFS))
            if n.z < -.3:
                return mul(lo, .5)
            return mix(c, C["moss"], .5 * smooth(.1, .5, noise.noise(co * 1.6 + kit.NOISE_OFS)) * (1 - t0))
        p.cyl(r0 + .09, r1 + .02, ch + .05, loc=(0, 0, z0 + ch * (i + .5)), rot=(0, 0, math.pi / sides), seg=sides,
              colour=col, smooth_shade=False)
    p.stage = s0 + .9
    p.cyl(.1, .05, .18, loc=(0, 0, z0 + rise + .03), seg=6, colour=C["iron"], smooth_shade=False)
    p.stage = s0


def low_roof(p, w, d, rise, z0, oh=.22, kind="shingle", tone=0, cx=0.0, cy=0.0):
    """A plain broad roof, ridge along x: lapped shingle courses, or boards running down the slope with a
    batten over the lower half. Always dark wood; tone 0..2 picks the shade. Stage +0 .. +.9."""
    lo, hi = ((C["beam"], C["plank_dark"]), SHINGLE, (C["bark_dark"], mix(C["bark"], C["plank_dark"], .6)))[tone % 3]
    ang = math.atan2(rise, d / 2)
    L = (d / 2 + oh) / math.cos(ang)
    W = w + 2 * oh
    s0 = p.stage

    def moss(c):
        return lambda co, n: mix(c, C["moss"], .55 * smooth(.1, .5, noise.noise(co * 1.5 + kit.NOISE_OFS)))
    for side in (-1, 1):
        def at(u, t, lift):      # t runs down the slope from the ridge
            return (cx + u, cy + side * (t * math.cos(ang) + lift * math.sin(ang)),
                    z0 + rise - t * math.sin(ang) + lift * math.cos(ang))
        p.stage = s0
        p.box((W - .04, L - .02, .06), loc=at(0, L / 2, .03), rot=(-side * ang, 0, 0), colour=lo, wobble=0)
        if kind == "shingle":
            n = 5
            for i in range(n):
                p.stage = s0 + .1 + .7 * (n - 1 - i) / n
                p.box((W, L / n * 1.18, .06), loc=at(0, L * (i + .5) / n, .1), rot=(-side * (ang - .09), 0, 0),
                      colour=moss(mix(lo, hi, .35 + .4 * (i % 2) + .1 * i / n)), wobble=.014, sag=.02)
        else:
            n = 10
            for i in range(n):
                p.stage = s0 + .1 + .7 * i / n
                p.box((W / n - .015, L + .03 * (i % 2), .06), loc=at(-W / 2 + W * (i + .5) / n, L / 2 + .01, .08 + .025 * (i % 2)),
                      rot=(-side * ang, 0, 0), colour=moss(mix(lo, hi, .3 + .6 * ((i * 7) % 5) / 4)), wobble=0)
            p.box((W + .02, .1, .05), loc=at(0, L * .72, .15), rot=(-side * ang, 0, 0), colour=lo, wobble=0)
    p.stage = s0 + .9
    p.box((W + .06, .2, .12), loc=(cx, cy, z0 + rise + .13), colour=mul(lo, .85), wobble=0)
    p.stage = s0


# ---------------------------------------------------------------- arms and drill gear
def straw_target(p, x, y, yaw=0.0, r=.36):
    """A round straw butt on a leaning trestle with painted rings and a spear stuck in it."""
    at = placer(x, y, yaw)
    for s in (-1, 1):
        p.limb(at(s * .3, .06, 0), at(s * .1, -.04, 1.12), .035, .03, seg=4, colour=C["beam"])
    p.limb(at(0, -.45, 0), at(0, -.04, 1.05), .035, .03, seg=4, colour=C["beam"])
    rot = (math.pi / 2 - .15, 0, yaw)
    for k, (rr, col) in enumerate(((r, C["thatch"]), (r * .68, PALE), (r * .32, C["roof_tile_dark"]))):
        p.cyl(rr, rr, .14 if k == 0 else .03, loc=at(0, .08 + (.075 + .015 * k if k else 0), .72), rot=rot, seg=10, colour=col,
              smooth_shade=False)
    p.limb(at(.06, .16, .76), at(.22, .75, 1.0), .018, .018, seg=4, colour=C["plank"])


def spear(p, p0, p1):
    """A spear from butt p0 towards p1 with a leaf-shaped iron head."""
    p0, p1 = Vector(p0), Vector(p1)
    d = (p1 - p0).normalized()
    p.limb(p0, p1, .02, .018, seg=4, colour=C["plank"])
    p.limb(p1 - d * .02, p1 + d * .07, .02, .05, seg=4, colour=C["iron"])
    p.limb(p1 + d * .07, p1 + d * .25, .05, .004, seg=4, colour=C["iron_light"])


def spear_rack(p, x, y, yaw=0.0, L=1.0, n=5, h=1.25):
    """Two posts and two rails with spears standing in it, and a shield leaning at its foot."""
    at = placer(x, y, yaw)
    for s in (-1, 1):
        p.box((.09, .09, .95), loc=at(s * L / 2, 0, .475), rot=(0, 0, yaw), colour=C["beam"], wobble=0)
        p.box((.08, .42, .07), loc=at(s * L / 2, 0, .04), rot=(0, 0, yaw), colour=C["beam"], wobble=0)
    p.box((L + .16, .08, .08), loc=at(0, 0, .84), rot=(0, 0, yaw), colour=C["plank_dark"], wobble=0)
    p.box((L, .2, .06), loc=at(0, .05, .14), rot=(0, 0, yaw), colour=C["plank_dark"], wobble=0)
    for i in range(n):
        u = -L / 2 + .13 + (L - .26) * i / max(1, n - 1)
        spear(p, at(u, .12, .16), at(u + .03 * ((i * 3) % 3 - 1), .02, h + .05 * ((i * 2) % 3)))


def straw_dummy(p, x, y, yaw=0.0):
    """The drill yard's practice dummy: a straw man on a post, arms out, with a sack head, a battered
    round shield and a belt. The barracks' job prop, so it is drawn big."""
    at = placer(x, y, yaw)

    def straw(co, n):
        return mix(C["thatch_dark"], C["thatch"], .55 + .5 * noise.noise(Vector((co.x * 9, co.y * 9, co.z * 2))))
    p.cyl(.05, .05, .5, loc=(x, y, .25), seg=6, colour=C["beam"])
    for s in (-1, 1):                                                       # cross foot
        p.limb(at(s * .3, 0, .03), at(0, 0, .3), .03, .03, seg=4, colour=C["beam"])
        p.limb(at(0, s * .3, .03), at(0, 0, .3), .03, .03, seg=4, colour=C["beam"])
    p.cyl(.15, .23, .55, loc=(x, y, .72), seg=8, colour=straw)               # body
    p.cyl(.2, .15, .06, loc=(x, y, .43), seg=8, colour=C["thatch_dark"])     # frayed hem
    p.cyl(.2, .2, .05, loc=(x, y, .68), seg=8, colour=C["sack_tie"])         # rope belt
    p.limb(at(-.5, 0, .92), at(.5, 0, .92), .035, .035, seg=5, colour=C["beam"])
    for s in (-1, 1):
        p.limb(at(s * .16, 0, .92), at(s * .44, 0, .92), .1, .07, seg=6, colour=straw)
        p.cyl(.085, .085, .03, loc=at(s * .36, 0, .92), rot=(0, math.pi / 2, yaw), seg=6, colour=C["sack_tie"])
    p.sphere(.17, loc=(x, y, 1.18), u=8, vv=6, colour=C["sack"])
    p.cyl(.09, .09, .05, loc=(x, y, 1.02), seg=6, colour=C["sack_tie"])
    for s in (-1, 1):                                                       # stitched eyes
        p.box((.032, .02, .032), loc=at(s * .06, .162, 1.2), rot=(0, .7, yaw), colour=C["eye"], wobble=0)
    p.cyl(.18, .02, .16, loc=(x, y, 1.36), seg=8, colour=C["iron"])         # dented iron cap
    round_shield(p, *at(-.44, .06, .84), yaw=yaw, r=.2, face=C["plank"])


def pell(p, x, y, seed=0):
    """A pell: a stout chopping post, hacked pale by practice blows, with an axe stuck in the top."""
    p.cyl(.15, .14, .85, loc=(x, y, .42), seg=7, colour=lambda co, n: C["log_end"] if n.z > .9 else C["bark"])
    for k in range(5):
        t = 1.1 * k + seed - 2.2
        p.box((.12, .05, .05), loc=(x + .13 * math.sin(t), y - .13 * math.cos(t), .4 + .08 * k),
              rot=(0, .5 - .3 * k, t), colour=C["log_end"], wobble=0)
    p.limb((x, y, .86), (x + .28, y - .05, 1.12), .02, .02, seg=4, colour=C["plank_dark"])
    p.box((.05, .05, .2), loc=(x - .01, y, .9), rot=(0, .5, 0), colour=C["iron_light"], wobble=0)
