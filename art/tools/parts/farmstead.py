"""Shared parts for water, fish and field assets (batch 2, worker F): well, fisher, farm, field crops.

Everything draws through kit primitives into a Piece (kit metres: x right, y back, z up, front = -y),
so stage tags, weathering and the palette rules apply as usual.
"""
import math
import kit
from kit import C, mix, mul, smooth
from mathutils import noise, Vector

SQ3 = math.sqrt(3)


def _at(x, y, yaw):
    ca, sa = math.cos(yaw), math.sin(yaw)

    def at(u, v, z):
        return (x + u * ca - v * sa, y + u * sa + v * ca, z)
    return at


# ---------------------------------------------------------------- small props
def bucket(p, x, y, z=0.0, s=1.0, tipped=False):
    """Wooden bucket with iron hoops (and a handle). tipped: lying on its side."""
    if tipped:
        p.cyl(.12 * s, .1 * s, .24 * s, loc=(x, y, .11 * s + z), rot=(math.pi / 2, 0, .4), seg=8,
              colour=lambda co, n: C["iron"] if abs(n.y) < .3 and False else C["plank_dark"], smooth_shade=False)
        return
    h = .24 * s
    p.cyl(.1 * s, .125 * s, h, loc=(x, y, z + h / 2), seg=8, smooth_shade=False,
          colour=lambda co, n: C["iron"] if abs(co.z - (z + h * .25)) < .02 * s or abs(co.z - (z + h * .8)) < .02 * s
          else (mul(C["plank_dark"], .55) if n.z > .9 else C["plank_dark"]))
    p.limb((x - .12 * s, y, z + h), (x, y, z + h + .1 * s), .008, .008, seg=3, colour=C["iron"])
    p.limb((x, y, z + h + .1 * s), (x + .12 * s, y, z + h), .008, .008, seg=3, colour=C["iron"])


def water_surface(p, x, y, w, d, z, colour=None, yaw=0.0):
    """A flat, still water surface (inside a trough or the well shaft)."""
    p.box((w, d, .02), loc=(x, y, z), rot=(0, 0, yaw), colour=colour or C["water"], wobble=0)


def trough(p, x, y, L=1.1, kind="stone", yaw=0.0):
    """A long drinking trough with water in it. kind: stone (hollowed block) or wood (boards + hoops)."""
    at = _at(x, y, yaw)
    h, d = .36, .42
    if kind == "stone":
        p.box((L, d, h), loc=at(0, 0, h / 2), rot=(0, 0, yaw), bevel=.04,
              colour=lambda co, n: mix(C["stone_dark"], C["stone"], .45 + .5 * max(0, n.z)))
        water_surface(p, x, y, L - .16, d - .14, h + .005, yaw=yaw)
    else:
        p.box((L, d, h * .85), loc=at(0, 0, h * .85 / 2 + .06), rot=(0, 0, yaw), colour=C["plank_dark"], bevel=.015)
        for u in (-L / 2 + .1, L / 2 - .1):
            p.box((.08, d + .1, .1), loc=at(u, 0, .05), rot=(0, 0, yaw), colour=C["beam"], wobble=0)  # feet
        for u in (-L * .25, L * .25):
            p.box((.04, d + .02, h * .85 + .01), loc=at(u, 0, h * .85 / 2 + .06), rot=(0, 0, yaw), colour=C["iron"], wobble=0)
        water_surface(p, x, y, L - .12, d - .1, h * .85 + .065, yaw=yaw)


def winch(p, x, y, span, z, crank_side=1, rope_to=.95, move=0):
    """Winch drum between two posts (along x), a crank handle outside one post and the rope down
    to a bucket hanging in the shaft. move: _MOVE tag for the drum and crank (they turn about x);
    the rope and bucket stay still."""
    keep, p.move = p.move, move
    p.cyl(.1, .1, span, loc=(x, y, z), rot=(0, math.pi / 2, 0), seg=8, colour=C["plank_dark"])
    for k in (-.2, .05, .25):  # rope wound on the drum
        p.cyl(.115, .115, .07, loc=(x + k * span * .6, y, z), rot=(0, math.pi / 2, 0), seg=8, colour=C["thatch_dark"])
    ex = x + crank_side * (span / 2 + .06)
    p.limb((ex - crank_side * .05, y, z), (ex + crank_side * .05, y, z), .025, .025, seg=4, colour=C["iron"])
    p.limb((ex + crank_side * .04, y, z), (ex + crank_side * .04, y - .05, z - .3), .022, .022, seg=4, colour=C["iron"])
    p.limb((ex + crank_side * .04, y - .05, z - .3), (ex + crank_side * .2, y - .05, z - .3), .03, .03, seg=5, colour=C["plank_dark"])
    p.move = keep
    p.limb((x, y - .1, z - .02), (x, y - .1, rope_to + .32), .014, .014, seg=4, colour=C["thatch_dark"])
    bucket(p, x, y - .1, rope_to, s=.95)


def hay_rick(p, x, y, r=.7, h=1.7, seed=0):
    """A round hay rick: a fat drum of hay with a conical thatched top and a pole through the tip."""
    def hay(co, n):
        c = mix(C["thatch_dark"], C["thatch"], .35 + .5 * smooth(0, h, co.z))
        return mul(c, 1 + .2 * noise.noise(Vector((co.x * 5 + seed, co.y * 5, co.z * 1.5))))
    hb = h * .45
    p.cyl(r * .92, r, hb, loc=(x, y, hb / 2), seg=12, colour=hay)
    p.cyl(r * 1.04, .06, h - hb, loc=(x, y, hb + (h - hb) / 2 - .04), seg=12, colour=hay)
    p.cyl(r * 1.06, r * .98, .1, loc=(x, y, hb + .02), seg=12, colour=mul(C["thatch_dark"], .9))  # skirt
    p.limb((x, y, h - .3), (x + .03, y, h + .35), .03, .025, seg=5, colour=C["beam"])
    for i in range(3):  # weight ropes over the cap, with stones
        a = i * 2.1 + seed
        p.limb((x + math.cos(a) * .1, y + math.sin(a) * .1, h - .05),
               (x + math.cos(a) * r * 1.0, y + math.sin(a) * r * 1.0, hb + .1), .012, .012, seg=3, colour=C["sack_tie"])
        p.box((.1, .1, .09), loc=(x + math.cos(a) * r * 1.05, y + math.sin(a) * r * 1.05, hb + .02), colour=C["stone"], wobble=0)


def hay_cart(p, x, y, yaw=0.0, loaded=False):
    """Two-wheeled farm cart with ladder sides, shafts resting on the ground."""
    at = _at(x, y, yaw)
    p.box((1.3, .8, .07), loc=at(0, 0, .55), rot=(0, 0, yaw), colour=C["plank"], bevel=.01)
    for sv in (-1, 1):
        p.box((1.35, .05, .05), loc=at(0, sv * .42, .9), rot=(0, 0, yaw), colour=C["plank_dark"], wobble=0)   # ladder rail
        for i in range(5):
            p.box((.04, .04, .36), loc=at(-.6 + i * .3, sv * .42, .74), rot=(0, 0, yaw), colour=C["plank_dark"], wobble=0)
        p.cyl(.36, .36, .07, loc=at(.1, sv * .5, .36), rot=(math.pi / 2, 0, yaw), seg=12, colour=C["plank_dark"], smooth_shade=False)
        p.cyl(.08, .08, .12, loc=at(.1, sv * .5, .36), rot=(math.pi / 2, 0, yaw), seg=6, colour=C["iron"])
        p.limb(at(-.6, sv * .3, .52), at(-1.55, sv * .22, .05), .035, .03, seg=5, colour=C["plank_dark"])    # shafts
    p.limb(at(.1, -.55, .36), at(.1, .55, .36), .04, .04, seg=5, colour=C["beam"])                           # axle
    p.box((.08, .08, .5), loc=at(.62, 0, .3), rot=(0, 0, yaw), colour=C["beam"], wobble=0)                  # prop leg
    if loaded:
        p.sphere(.55, loc=at(0, 0, .75), scale=(1.2, .7, .55), ico=2, jitter=.15, seed=3,
                 colour=lambda co, n: mix(C["thatch_dark"], C["thatch"], .4 + .5 * max(0, n.z)))


def plough(p, x, y, yaw=0.0):
    """A wheeled mouldboard plough: long beam, two handles, an iron share, a small front wheel."""
    at = _at(x, y, yaw)
    p.limb(at(-.7, 0, .45), at(.75, 0, .28), .05, .045, seg=6, colour=C["beam"])           # beam
    for sv in (-1, 1):
        p.limb(at(-.4, 0, .12), at(-1.0, sv * .22, .8), .03, .028, seg=5, colour=C["plank_dark"])  # handles
    p.limb(at(-.38, 0, .45), at(-.42, 0, .08), .04, .04, seg=5, colour=C["beam"])             # stilt
    p.box((.45, .07, .14), loc=at(-.35, .06, .09), rot=(0, .25, yaw + .25), colour=C["plank_dark"], bevel=.01)  # mouldboard
    p.prism([at(-.15, -.02, .03), at(.1, -.02, .03), at(-.15, -.02, .16)], (0, 0, 0) if False else
            (-math.sin(yaw) * .05, math.cos(yaw) * .05, 0), C["iron_light"])                  # share
    p.limb(at(.2, 0, .35), at(.2, 0, .1), .025, .025, seg=4, colour=C["iron"])                 # coulter
    p.cyl(.22, .22, .05, loc=at(.75, .1, .22), rot=(math.pi / 2, 0, yaw), seg=10, colour=C["plank_dark"], smooth_shade=False)


def flail_and_sieve(p, x, y):
    """Threshing gear leaned against a wall: a flail and a round winnowing sieve."""
    p.limb((x, y, 0), (x + .1, y + .12, 1.05), .02, .02, seg=4, colour=C["plank"])
    p.limb((x + .1, y + .12, 1.05), (x + .28, y + .1, .6), .03, .03, seg=5, colour=C["plank_dark"])
    p.cyl(.28, .28, .07, loc=(x + .45, y + .1, .3), rot=(1.35, 0, 0), seg=12, colour=C["thatch_dark"], smooth_shade=False)


# ---------------------------------------------------------------- boats and nets
def rowboat(p, x, y, yaw=0.0, L=1.7, wd=.62, colour=None, oars=True):
    """A small clinker rowboat pulled up on the shore: a half-ellipsoid hull with a dark hollow,
    a gunwale rail, two thwarts and the oars laid in."""
    at = _at(x, y, yaw)
    hc = .32
    body = colour or C["plank"]
    vs = p.sphere(1.0, loc=at(0, 0, hc), scale=(L / 2, wd / 2, hc), rot=(0, 0, yaw), u=14, vv=8, smooth_shade=True,
                  colour=lambda co, n: mul(C["plank_dark"], .6) if co.z > hc + .01 else
                  (mix(body, C["plank_dark"], .35) if abs(co.z - hc * .55) < .05 else body))
    for v in vs:      # flatten the top half into the deck plane: the dark hollow inside the hull
        if v.co.z > hc:
            v.co.z = hc + .015 * smooth(.0, .5, (v.co - Vector(at(0, 0, hc))).length)
        if v.co.z < .02:
            v.co.z = .02
    p.cyl(1.0, 1.0, .05, loc=at(0, 0, hc + .02), rot=(0, 0, yaw), seg=14, scale=(L / 2 + .01, wd / 2 + .01, 1),
          colour=C["plank_dark"], smooth_shade=False)                      # gunwale rail (thin rim disc)
    p.sphere(1.0, loc=at(0, 0, hc + .03), scale=(L / 2 - .07, wd / 2 - .06, .01), rot=(0, 0, yaw), u=12, vv=3,
             colour=mul(C["plank_dark"], .55))                              # keep the hollow dark over the rim
    for u in (-.25, .3):
        p.box((.12, wd - .08, .04), loc=at(u * L / 1.7, 0, hc + .07), rot=(0, 0, yaw), colour=C["plank"], wobble=0)
    if oars:
        for sv in (-1, 1):
            p.limb(at(-L * .35, sv * .12, hc + .1), at(L * .42, sv * .05, hc + .12), .02, .02, seg=4, colour=C["plank"])
            p.box((.28, .1, .02), loc=at(L * .42, sv * .05, hc + .12), rot=(0, 0, yaw), colour=C["plank"], wobble=0)


def net_rack(p, x, y, L=1.6, h=1.45, yaw=0.0, nets=2, seed=0):
    """Two forked poles and a cross pole with fishing nets hung over it to dry: each net a sagging
    curtain of twine strands with a row of floats along its lower edge."""
    at = _at(x, y, yaw)
    for u in (-L / 2, L / 2):
        p.limb(at(u, 0, 0), at(u, 0, h + .12), .04, .035, seg=5, colour=C["bark"])
    p.limb(at(-L / 2 - .1, 0, h), at(L / 2 + .1, 0, h), .03, .03, seg=5, colour=C["bark"])
    twine = mix(C["thatch_dark"], C["sack_tie"], .4)
    for k in range(nets):
        u0, u1 = -L / 2 + .12 + k * (L - .2) / nets, -L / 2 + .02 + (k + 1) * (L - .2) / nets
        n = 5
        drop = h * (.62 + .12 * ((seed + k) % 2))
        for side in (-1, 1):                 # draped over the pole: a front and a back curtain
            off = side * .06
            for i in range(n + 1):
                u = u0 + (u1 - u0) * i / n
                sag = .12 * math.sin(math.pi * i / n)
                p.limb(at(u, off, h - .02), at(u + .03, off + side * .05, h - drop + sag), .012, .012, seg=3, colour=twine)
            p.box((u1 - u0, .012, drop - .1), loc=at((u0 + u1) / 2, off + side * .025, h - drop / 2 + .02),
                  rot=(side * .05, 0, yaw), colour=mul(twine, .7), wobble=.02)          # the mesh, a dark sheet
            for z in (.3, .6, .85):
                zz = h - drop * z
                p.box((u1 - u0, .015, .018), loc=at((u0 + u1) / 2, off + side * .05 * z, zz + .1 * math.sin(math.pi * .5) * (1 - z) * 0),
                      rot=(0, 0, yaw), colour=twine, wobble=0)
            for i in range(4):               # floats along the bottom
                u = u0 + (u1 - u0) * (i + .5) / 4
                p.sphere(.045, loc=at(u, off + side * .05, h - drop + .08 * math.sin(math.pi * (i + .5) / 4)),
                         scale=(1.4, 1, 1), u=5, vv=3, colour=C["log_end"])


def jetty(p, x, y0, y1, w=.75, z=.38, posts_every=.8):
    """Plank jetty along -y from y0 (shore) to y1 (its end, over the water). Posts are stage 2,
    planks stage 3 (the caller's stage is restored)."""
    s0 = p.stage
    L = y0 - y1
    n = max(2, round(L / posts_every))
    p.stage = max(s0, 2)
    for i in range(n + 1):
        yy = y0 - L * i / n
        for sx in (-1, 1):
            p.cyl(.06, .055, z + .12, loc=(x + sx * (w / 2 - .02), yy, (z + .12) / 2 - .02), seg=6, colour=C["bark"],
                  smooth_shade=False)
    for sx in (-1, 1):
        p.box((.08, L, .1), loc=(x + sx * (w / 2 - .1), (y0 + y1) / 2, z - .06), colour=C["beam"], wobble=0)
    p.stage = max(s0, 3)
    k = int(L / .2)
    for i in range(k):
        yy = y0 - .1 - i * L / k
        c = mix(C["plank_dark"], C["plank"], .3 + .6 * ((i * 7) % 5) / 4)
        p.box((w + (.04 if i % 3 else -.04), L / k * .9, .05), loc=(x + (.02 if i % 2 else -.02), yy, z), colour=c, wobble=0,
              rot=(0, 0, .03 * ((i * 5) % 3 - 1)))
    p.stage = s0


# ---------------------------------------------------------------- roofs
def gable_roof_y(p, w, d, rise, z0, oh=.25, kind="thatch", cx=0.0, cy=0.0):
    """Gable roof with the ridge along Y (gable end towards the camera), e.g. a barn. Slabs at
    p.stage, eave-to-ridge courses up to +.8, ridge cap +.9."""
    lo, hi = {"thatch": (C["thatch_dark"], C["thatch"]), "tile": (C["roof_tile_dark"], C["roof_tile"]),
              "plank": (C["plank_dark"], C["plank"])}[kind]
    ang = math.atan2(rise, w / 2)
    L = (w / 2 + oh) / math.cos(ang)
    th = {"thatch": .14, "tile": .09, "plank": .08}[kind]

    def rc(co, n):
        t = smooth(z0 - oh, z0 + rise, co.z)
        c = mix(lo, hi, .3 + .7 * t)
        if kind == "thatch":
            c = mul(c, 1 + .25 * kit.WEATHER["amount"] * noise.noise(Vector((co.x * .8, co.y * 7, co.z * .8))))
        m = smooth(.1, .5, noise.noise(co * 1.4 + Vector((2.0, 9.0, 1.0)))) * (1 - t) * kit.WEATHER["moss"] * kit.WEATHER["amount"]
        return mix(c, C["moss"], m * 1.6)
    s0 = p.stage
    courses = 3 if kind == "thatch" else 4
    for side in (-1, 1):
        p.stage = s0
        xc = cx + side * (L / 2 * math.cos(ang))
        zc = z0 + rise - L / 2 * math.sin(ang)
        p.box((L + .04, d + 2 * oh, th), loc=(xc, cy, zc + th / 2), rot=(0, side * ang, 0), colour=rc,
              bevel=.03 if kind == "thatch" else .012, sag=kit.WEATHER["roof_sag"])
        for i in range(courses):
            p.stage = s0 + .1 + .7 * (courses - 1 - i) / courses
            f = (i + .5) / courses
            dist = L * (f - .5)
            lift = th * (.9 if kind == "thatch" else .55)
            p.box((L / courses * 1.12, d + 2 * oh + .04, th * (.7 if kind == "thatch" else .35)),
                  loc=(xc + side * math.cos(ang) * dist - side * math.sin(ang) * lift * 0 + side * 0,
                       cy, zc - math.sin(ang) * dist + math.cos(ang) * lift),
                  rot=(0, side * (ang - .1), 0), colour=rc, bevel=.03 if kind == "thatch" else .01,
                  wobble=.03 if kind == "thatch" else .01)
    p.stage = s0 + .9
    p.cyl(.09, .09, d + 2 * oh + .04, loc=(cx, cy, z0 + rise + .06), rot=(math.pi / 2, 0, 0), seg=6, colour=mul(lo, .85))
    p.stage = s0


def gable_tri_y(p, w, z0, rise, y, colour, cx=0.0, thick=.06):
    """The triangular gable wall at y (front or back of a ridge-along-Y building)."""
    p.prism([(cx - w / 2, y, z0), (cx + w / 2, y, z0), (cx, y, z0 + rise)], (0, thick, 0), colour)


def board_walls(p, w, d, hgt, z0, cx=0.0, cy=0.0, n=None):
    """Vertical-board barn walls: corner posts (caller's stage), then a dark core and vertical boards
    with battens (stage 3)."""
    s0 = p.stage
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.box((.12, .12, hgt + .02), loc=(cx + sx * w / 2, cy + sy * d / 2, z0 + hgt / 2), colour=C["beam"], bevel=.015)
    p.stage = max(s0, 3)
    p.box((w - .02, d - .02, hgt), loc=(cx, cy, z0 + hgt / 2), colour=C["plank_dark"], wobble=0)
    for sy in (-1, 1):
        k = n or int(w / .32)
        for i in range(k):
            xx = cx - w / 2 + (i + .5) * w / k
            c = mix(C["plank_dark"], C["plank"], .25 + .55 * ((i * 7) % 5) / 4)
            p.box((w / k * .96, .04, hgt), loc=(xx, cy + sy * (d / 2 + .01), z0 + hgt / 2), colour=c, wobble=0)
    for sx in (-1, 1):
        k = int(d / .4)
        for i in range(k):
            yy = cy - d / 2 + (i + .5) * d / k
            c = mix(C["plank_dark"], C["plank"], .25 + .55 * ((i * 3) % 5) / 4)
            p.box((.04, d / k * .96, hgt), loc=(cx + sx * (w / 2 + .01), yy, z0 + hgt / 2), colour=c, wobble=0)
    p.stage = s0


# ---------------------------------------------------------------- field crops (nature)
HEX_R = 1.97      # kit metres; one hex = 2 m outer radius, a hair smaller so neighbours don't z-fight
ROW = .375        # row spacing: 3 m (the pointy-top hex row offset) / 8, so furrows line up across hexes


def hex_half_width(y, R=HEX_R):
    """Half the width (along x) of a pointy-top hex at height y."""
    ay = abs(y)
    if ay <= R / 2:
        return R * SQ3 / 2
    return max(0.0, (R - ay) * SQ3)


def soil_plate(p, colour, R=HEX_R, h=.07):
    """The hex of tilled soil: a flat pointy-top hexagon (vertices on +-y) sitting on the ground."""
    p.cyl(R, R, h, loc=(0, 0, h / 2 - .03), seg=6, colour=colour, smooth_shade=False)
    return h - .03


def rows_y(R=HEX_R):
    k = int(R / ROW)
    return [i * ROW for i in range(-k, k + 1) if hex_half_width(i * ROW, R) > .25]


def furrow(p, y, z0, h, width, colour, R=HEX_R, inset=.04):
    """A ploughed ridge along x: triangular cross-section, clipped to the hex width at that row."""
    hw = hex_half_width(y, R) - inset
    hw = min(hw, hex_half_width(y - width / 2, R) - inset, hex_half_width(y + width / 2, R) - inset)
    if hw < .1:
        return
    p.prism([(-hw, y - width / 2, z0), (-hw, y + width / 2, z0), (-hw, y, z0 + h)], (2 * hw, 0, 0), colour)


def crop_row(p, y, z0, h, width, colour, rng, teeth_per_m=6.0, jag=.35, R=HEX_R, inset=.06, lean=0.0, notch=.06):
    """One row of crop as a sawtooth curtain along x: a cheap silhouette of many stalks. The teeth
    heights vary by rng; colour(co, n) gets the usual paint call. lean tips the row back a little."""
    hw = min(hex_half_width(y - width / 2, R), hex_half_width(y + width / 2, R)) - inset
    if hw < .12:
        return
    n = max(3, int(2 * hw * teeth_per_m))
    yf = y - width / 2
    pts = [(-hw, yf, z0), (hw, yf, z0)]
    top = []
    for i in range(n, -1, -1):          # back along the top, right to left
        xx = -hw + 2 * hw * i / n
        if i in (0, n):
            zz = z0 + h * (1 - jag) * .9
        else:
            zz = z0 + h * (1 - jag * rng.random())
        top.append((xx, yf, zz))
        if 0 < i:
            xm = xx - hw / n
            top.append((xm, yf, z0 + h * (1 - jag - notch * rng.random())))
    pts += top
    vs = p.prism(pts, (0, width, 0), colour)
    if lean:
        for v in vs:
            v.co.y += lean * max(0.0, v.co.z - z0)


def hex_edge_dist(x, y, R=HEX_R):
    """Distance from (x, y) to the edge of a pointy-top hex (vertices on +-y), negative outside."""
    ax, ay = abs(x), abs(y)
    return R * SQ3 / 2 - max(ax, ax / 2 + ay * SQ3 / 2)


def crop_tufts(p, y, z0, h, width, colour, rng, tuft=.3, R=HEX_R, inset=.03, lean=0.0, taper=.8, low=1 / 3):
    """A row of tall crop with a tufted top that tapers down to `low` of its height within `taper`
    metres of the hex edge, so neighbouring fields meet in a soft dip instead of a wall. Each tuft is
    a rounded bump (shoulder, peak, shoulder) with a notch between tufts; heights are jittered."""
    hw = min(hex_half_width(y - width / 2, R), hex_half_width(y + width / 2, R)) - inset
    if hw < .12:
        return
    n = max(2, round(2 * hw / tuft))
    yf = y - width / 2

    def fall(x, z):
        e = min(hex_edge_dist(x, y - width / 2, R), hex_edge_dist(x, y + width / 2, R))
        f = low + (1 - low) * smooth(0.0, taper, e)
        return z0 + (z - z0) * f
    top = []
    for i in range(n):
        xa, xb = -hw + 2 * hw * i / n, -hw + 2 * hw * (i + 1) / n
        hh = h * rng.uniform(.82, 1.08)
        top.append((xa, z0 + hh * rng.uniform(.68, .78)))                     # notch
        top.append((xa + (xb - xa) * .25, z0 + hh * .93))
        top.append((xa + (xb - xa) * rng.uniform(.45, .6), z0 + hh))           # peak
        top.append((xa + (xb - xa) * .8, z0 + hh * .9))
    top.append((hw, z0 + h * .72))
    pts = [(-hw, yf, z0), (hw, yf, z0)] + [(x, yf, fall(x, z)) for x, z in reversed(top)]
    vs = p.prism(pts, (0, width, 0), colour)
    if lean:
        for v in vs:
            v.co.y += lean * max(0.0, v.co.z - z0)


def stones_and_weeds(p, rng, n_stones=2, n_weeds=0, R=HEX_R):
    """A few field stones and weed tufts between the rows (variety between variants)."""
    for i in range(n_stones):
        a, d = rng.uniform(0, 2 * math.pi), rng.uniform(.3, R * .75)
        p.sphere(.07, loc=(math.cos(a) * d, math.sin(a) * d * .8, .05), scale=(1.3, 1, .7), ico=1, jitter=.2, seed=i,
                 smooth_shade=False, colour=lambda co, n: mix(C["stone_dark"], C["stone"], .5 + .5 * max(0, n.z)))
    for i in range(n_weeds):
        a, d = rng.uniform(0, 2 * math.pi), rng.uniform(.3, R * .75)
        p.sphere(.09, loc=(math.cos(a) * d, math.sin(a) * d * .8, .07), scale=(1, 1, .6), ico=1, jitter=.25, seed=i + 7,
                 colour=lambda co, n: mix(C["leaf_dark"], C["leaf"], .4 + .5 * max(0, n.z)))


def soil_colour(wet=0.0, seed=0.0):
    def col(co, n):
        c = mix(C["dirt_dark"], C["dirt"], .45 + .45 * noise.noise(Vector((co.x * 1.6 + seed, co.y * 1.6, 0))))
        return mix(c, C["mud"], wet)
    return col


def wheat_field(a, stage):
    """One hex of wheat. stage: 0 ploughed, 1 shoots, 2 tall green, 3 golden ripe, 'stubble' harvested.

    Rows run along x (left-right on screen) on a 0.375 m grid, so side-by-side fields continue each
    other's rows. Variants differ in tooth heights, a slight lean, weeds and field stones."""
    p, r, v = a.p, a.rng, a.variant
    a.mirror = v % 2 == 1
    tint = r.uniform(-.08, .08)
    stubble = stage == "stubble"
    z0 = soil_plate(p, soil_colour(.15 if stage == 0 else 0, seed=v * 3.1))
    rows = rows_y()
    ridge = mix(C["dirt"], C["dirt_dark"], .25) if stage != "stubble" else mix(C["dirt"], C["trodden"], .35)
    # furrow ridges: tall and crisp when freshly ploughed, softened later
    fh = {0: .12, 1: .1, 2: .07, 3: .07, "stubble": .05}[stage]
    for y in rows:
        furrow(p, y, z0, fh * r.uniform(.85, 1.15), ROW * .78,
               lambda co, n: mix(C["dirt_dark"], ridge, .3 + .7 * smooth(z0, z0 + fh, co.z)))
    if stage == 0:
        stones_and_weeds(p, r, n_stones=2 + v % 2, n_weeds=0)
        return
    if stage == 1:     # green shoots: low, sparse, bright
        lo, hi = C["leaf"], C["leaf_light"]
        for y in rows:
            crop_row(p, y - .02, z0 + .03, r.uniform(.17, .22), .07, lambda co, n: mix(lo, hi, smooth(z0, z0 + .2, co.z) + tint),
                     r, teeth_per_m=5, jag=.6)
        stones_and_weeds(p, r, n_stones=1 + v % 2, n_weeds=v % 2)
        return
    if stage == 2:     # tall green: rows nearly touching, a solid green mass with a toothy top
        H = r.uniform(.5, .58)
        lo, hi = C["leaf_dark"], mix(C["leaf_light"], C["meadow_yellow"], .15)
        for y in rows:
            crop_tufts(p, y, z0, H * r.uniform(.88, 1.08), ROW * .62,
                       lambda co, n: mul(mix(lo, hi, smooth(z0, z0 + H, co.z) * (.9 + tint)),
                                         1 + .1 * noise.noise(Vector((co.x * 4, co.y * 4, co.z * 2)))), r,
                       tuft=r.uniform(.3, .36), lean=.08 * (v % 3 - 1))
        if v % 2 == 0:
            stones_and_weeds(p, r, n_stones=0, n_weeds=0)
        return
    if stage == 3:     # golden ripe: taller, heads heavy and bright
        H = r.uniform(.7, .8)
        lo, hi = mix(C["thatch_dark"], C["meadow_yellow"], .35), mix(C["grain"], C["sand"], .1 + tint)
        for y in rows:
            crop_tufts(p, y, z0, H * r.uniform(.88, 1.08), ROW * .7,
                       lambda co, n: mul(mix(lo, hi, smooth(z0 + H * .1, z0 + H * .9, co.z)),
                                         1 + .12 * noise.noise(Vector((co.x * 4, co.y * 4, co.z * 2)))), r,
                       tuft=r.uniform(.3, .36),
                     lean=.1 * ((v + 1) % 3 - 1))
        return
    # stubble: short pale stalks in rows, a few straw wisps left lying
    lo, hi = C["thatch_dark"], mix(C["thatch"], C["grain"], .3)
    for y in rows:
        crop_row(p, y + .02, z0, r.uniform(.1, .13), .05, lambda co, n: mix(lo, hi, smooth(z0, z0 + .12, co.z)), r,
                 teeth_per_m=5, jag=.5)
    for i in range(3 + v % 2):
        x, y = r.uniform(-1.1, 1.1), r.uniform(-1.1, 1.1)
        p.box((r.uniform(.3, .5), .1, .03), loc=(x, y, z0 + .03), rot=(0, 0, r.uniform(-1, 1)), colour=C["thatch"], wobble=0)
    stones_and_weeds(p, r, n_stones=1, n_weeds=1 + v % 2)
