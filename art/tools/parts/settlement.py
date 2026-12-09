"""Shared parts for depots and houses (batch 1, worker D).

Everything is drawn in kit metres (x right, y back, z up, front = -y) into a build context `a`
(see art/tools/build.py: a.p, a.wnd, a.rng, a.socket). Callers set a.p.stage before each call
unless the helper says otherwise.
"""
import math
import kit
from kit import C, mix, mul, smooth


# ---------------------------------------------------------------- walls and windows
def window(a, x, y, z, facing="front", shutter=None, w=.26, h=.26, box=False):
    """A framed window whose glass glows at night. facing: front (-y wall), left (-x wall), right (+x wall).
    shutter: colour for the shutters (a player colour makes them a player trim), None = door brown,
    False = no shutters. box: a flower box under it."""
    p = a.p
    sc = C["door"] if shutter is None else shutter
    if facing == "front":
        p.box((w + .1, .06, h + .1), loc=(x, y - .02, z), colour=C["beam"], wobble=0)
        a.wnd.box((w, .05, h), loc=(x, y - .045, z), colour=C["window"])
        p.box((w + .04, .02, .03), loc=(x, y - .07, z), colour=C["beam"])          # glazing bar
        if shutter is not False:
            keep, p.player = p.player, shutter is not None and shutter in kit.PLAYER_COLOURS
            for sx in (-1, 1):
                p.box((w * .55, .04, h + .06), loc=(x + sx * (w / 2 + w * .3), y - .05, z), colour=sc, wobble=0)
            p.player = keep
        if box:
            p.box((w + .14, .14, .09), loc=(x, y - .1, z - h / 2 - .08), colour=C["plank_dark"], wobble=0)
            for i in range(3):
                p.sphere(.06, loc=(x + (i - 1) * (w / 3), y - .1, z - h / 2 - .01), u=5, vv=3,
                         colour=(C["leaf"], C["au_light"], C["leaf_dark"])[i])
    else:
        s = -1 if facing == "left" else 1
        p.box((.06, w + .1, h + .1), loc=(x + s * .02, y, z), colour=C["beam"], wobble=0)
        a.wnd.box((.05, w, h), loc=(x + s * .045, y, z), colour=C["window"])
        p.box((.02, w + .04, .03), loc=(x + s * .07, y, z), colour=C["beam"])


def door(a, x, y, z0, w=.5, h=.82, colour=None):
    p = a.p
    p.box((w + .1, .07, h + .06), loc=(x, y - .015, z0 + h / 2 + .02), colour=C["beam"], wobble=0)
    p.box((w, .08, h), loc=(x, y - .035, z0 + h / 2), colour=colour or C["door"], bevel=.02, wobble=0)
    p.box((.05, .04, .05), loc=(x + w * .3, y - .09, z0 + h * .5), colour=C["iron"])


def brick_wall(p, w, d, hgt, z0, cx=0, cy=0):
    """Ground-floor brick walls with stone quoins (house level 2). Darker than the brick good so walls
    never read as stock."""
    def col(co, n):
        b = mix(C["brick_dark"], C["brick"], .35 + .5 * kit.noise.noise(co * 5 + kit.NOISE_OFS))
        b = mix(b, C["stone_dark"], .3)
        return mix(b, C["dirt"], .35 * smooth(z0 + .4, z0, co.z))
    p.box((w, d, hgt), loc=(cx, cy, z0 + hgt / 2), colour=col, bevel=.02)
    for sx in (-1, 1):
        for sy in (-1, 1):
            for i in range(int(hgt / .26)):
                big = i % 2 == 0
                p.box((.22 if big else .16, .22 if not big else .16, .2),
                      loc=(cx + sx * (w / 2 - .06), cy + sy * (d / 2 - .06), z0 + .13 + i * .26),
                      colour=mix(C["stone"], C["stone_dark"], .25 * (i % 3)), bevel=.02, wobble=0)


def plinth(p, w, d, h, cx=0, cy=0):
    p.box((w, d, h), loc=(cx, cy, h / 2), bevel=.05,
          colour=lambda co, n: mix(C["stone_dark"], C["stone"], .4 + .6 * max(0, n.z)))


def chimney(p, x, y, z_top_of_wall, h, s=.32):
    p.box((s, s, h), loc=(x, y, z_top_of_wall + h / 2 - .25),
          colour=lambda co, n: mix(C["stone_dark"], C["stone"], smooth(z_top_of_wall, z_top_of_wall + h, co.z)),
          bevel=.03)
    p.box((s + .08, s + .08, .07), loc=(x, y, z_top_of_wall + h - .25), colour=C["stone_dark"], bevel=.02)


def lean_roof(p, w, d, rise, z0, oh=.2, kind="thatch", cx=0, cy=0):
    """A cheap gable roof for wings and small sheds: two slabs, one eave course each and a ridge.
    Same colours as kit.gable_roof so it sits next to a full roof without a seam in style."""
    lo, hi = (C["thatch_dark"], C["thatch"]) if kind == "thatch" else (C["roof_tile_dark"], C["roof_tile"])
    ang = math.atan2(rise, d / 2)
    L = (d / 2 + oh) / math.cos(ang)
    th = .12 if kind == "thatch" else .08

    def rc(co, n):
        t = smooth(z0 - oh, z0 + rise, co.z)
        c = mix(lo, hi, .3 + .7 * t)
        m = smooth(.1, .5, kit.noise.noise(co * 1.4 + kit.Vector((2.0, 9.0, 1.0)))) * (1 - t) * kit.WEATHER["moss"]
        return mix(c, C["moss"], m * 1.6 * kit.WEATHER["amount"])
    s0 = p.stage
    for side in (-1, 1):
        p.stage = s0
        y = cy + side * (L / 2 * math.cos(ang))
        z = z0 + rise - L / 2 * math.sin(ang)
        p.box((w + 2 * oh, L, th), loc=(cx, y, z + th / 2), rot=(-side * ang, 0, 0), colour=rc,
              bevel=.03 if kind == "thatch" else .012, sag=kit.WEATHER["roof_sag"] * .6)
        p.stage = s0 + .3
        e = L * .3
        p.box((w + 2 * oh + .04, L * .38, th * .6), loc=(cx, y + side * math.cos(ang) * e, z - math.sin(ang) * e + th * .9),
              rot=(-side * (ang - .1), 0, 0), colour=rc, bevel=.02 if kind == "thatch" else .01, wobble=.015)
    p.stage = s0 + .8
    p.cyl(.08, .08, w + 2 * oh + .04, loc=(cx, cy, z0 + rise + .05), rot=(0, math.pi / 2, 0), seg=6,
          colour=kit.mul(lo, .85))
    p.stage = s0


def pennant(p, x, y, z0, colour, h=.7):
    """Small player-colour pennant on a pole (houses: on the gable)."""
    p.cyl(.025, .02, h, loc=(x, y, z0 + h / 2), seg=5, colour=C["plank_dark"])
    keep, p.player = p.player, True
    p.prism([(x, y, z0 + h - .02), (x + .36, y, z0 + h - .1), (x, y, z0 + h - .2)], (0, .03, 0), colour)
    p.player = keep


# ---------------------------------------------------------------- depot props
def pallet(a, name, x, y, z=0.0, yaw=0.0, size=.78):
    """Plank pallet on the ground: the place a goods pile sits. Registers socket `name` on top."""
    p = a.p
    c, s = math.cos(yaw), math.sin(yaw)
    for i in (-1, 0, 1):  # runners
        ox, oy = c * i * size * .4, s * i * size * .4
        p.box((.07, size, .06), loc=(x + ox, y + oy, z + .03), rot=(0, 0, yaw), colour=C["plank_dark"], wobble=0)
    for i in range(4):     # deck boards
        t = (i - 1.5) * size / 4
        ox, oy = -s * t, c * t
        p.box((size, size / 4 - .03, .03), loc=(x + ox, y + oy, z + .075), rot=(0, 0, yaw),
              colour=mix(C["plank_dark"], C["plank"], .3 + .2 * (i % 2)), wobble=0)
    a.socket(name, (x, y, z + .09), yaw)


def signpost(a, x, y, player, h=1.65, n=3):
    """The depot's way-marker: a post with arrow boards pointing out to the network."""
    p = a.p
    p.cyl(.06, .05, h, loc=(x, y, h / 2), seg=6, colour=C["beam"], smooth_shade=False)
    p.cyl(.09, .09, .06, loc=(x, y, h + .02), seg=6, colour=C["plank_dark"], smooth_shade=False)
    for i in range(n):
        yaw = (-.5, 2.4, 1.0, -2.2)[i % 4] + a.rng.uniform(-.15, .15)
        z = h - .2 - i * .22
        L = .62
        cx, cy = x + math.cos(yaw) * (L / 2 + .02), y + math.sin(yaw) * (L / 2 + .02)
        top = i == 0
        keep, p.player = p.player, top
        col = player if top else mix(C["plank"], C["plank_dark"], .4 * (i % 2))
        p.box((L, .035, .14), loc=(cx, cy, z), rot=(0, 0, yaw), colour=col, bevel=.008, wobble=0)
        tx, ty = x + math.cos(yaw) * (L + .02), y + math.sin(yaw) * (L + .02)
        nx, ny = -math.sin(yaw) * .0175, math.cos(yaw) * .0175
        tx, ty = tx - nx, ty - ny
        p.prism([(tx, ty, z - .11), (tx + math.cos(yaw) * .14, ty + math.sin(yaw) * .14, z), (tx, ty, z + .11)],
                (2 * nx, 2 * ny, 0), col)
        p.player = keep


def handcart(p, x, y, yaw=0.0):
    c, s = math.cos(yaw), math.sin(yaw)

    def at(dx, dy, dz):
        return (x + c * dx - s * dy, y + s * dx + c * dy, dz)
    p.box((.9, .55, .06), loc=at(0, 0, .3), rot=(0, 0, yaw), colour=C["plank"], bevel=.01)
    for sy in (-1, 1):
        p.box((.9, .04, .16), loc=at(0, sy * .27, .4), rot=(0, 0, yaw), colour=C["plank_dark"], bevel=.01)
        p.cyl(.22, .22, .05, loc=at(-.1, sy * .33, .22), rot=(math.pi / 2, 0, yaw), seg=10,
              colour=C["plank_dark"], smooth_shade=False)
        p.limb(at(.42, sy * .22, .34), at(1.0, sy * .25, .1), .025, .022, seg=5, colour=C["plank_dark"])


def barrel(p, x, y, s=1.0):
    p.cyl(.17 * s, .15 * s, .38 * s, loc=(x, y, .19 * s), seg=10,
          colour=lambda co, n: C["iron"] if abs(co.z - .08 * s) < .03 or abs(co.z - .3 * s) < .03 else C["plank_dark"])


def bench(p, x, y, yaw=0.0, L=.75):
    c, s = math.cos(yaw), math.sin(yaw)
    p.box((L, .22, .05), loc=(x, y, .3), rot=(0, 0, yaw), colour=C["plank"], bevel=.01)
    for k in (-1, 1):
        p.box((.06, .18, .28), loc=(x + c * k * L * .4, y + s * k * L * .4, .14), rot=(0, 0, yaw), colour=C["plank_dark"])


def fence(p, x0, y0, x1, y1, post_every=.8):
    L = math.hypot(x1 - x0, y1 - y0)
    n = max(1, round(L / post_every))
    yaw = math.atan2(y1 - y0, x1 - x0)
    for i in range(n + 1):
        t = i / n
        p.box((.07, .07, .62), loc=(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, .31), colour=C["beam"], wobble=0)
    for z in (.25, .5):
        p.box((L, .04, .06), loc=((x0 + x1) / 2, (y0 + y1) / 2, z + .015 * (z > .3)), rot=(.02, 0, yaw),
              colour=C["plank_dark"], wobble=0)


def scales(p, x, y):
    """A hanging beam balance on a post: the depot keeper weighs what comes in."""
    p.cyl(.05, .045, 1.5, loc=(x, y, .75), seg=6, colour=C["beam"], smooth_shade=False)
    p.box((.9, .05, .05), loc=(x, y, 1.45), colour=C["plank_dark"], bevel=.005)
    for sx in (-1, 1):
        p.box((.012, .012, .45), loc=(x + sx * .42, y, 1.22), colour=C["iron"], wobble=0)
        p.cyl(.15, .12, .05, loc=(x + sx * .42, y, 1.0), seg=8, colour=C["iron"])


def log_rack(a, x, y, w=.9, d=.75, yaw_sock=0.0, roof=True):
    """An empty firewood rack (lean-to roof over a plank floor). The firewood pile is socket in_0."""
    p = a.p
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.box((.07, .07, 1.05 if sy > 0 else .85), loc=(x + sx * w / 2, y + sy * d / 2, .5 if sy > 0 else .42),
                  colour=C["beam"], wobble=0)
    p.box((w + .1, d + .1, .05), loc=(x, y, .04), colour=C["plank_dark"], bevel=.01)
    if roof:
        p.box((w + .3, d + .35, .06), loc=(x, y - .02, .98), rot=(-.22, 0, 0), colour=C["plank_dark"], bevel=.01)
    a.socket("in_0", (x, y, .07), yaw_sock)


# ---------------------------------------------------------------- construction site
def site(p, w, d, z0, h, cx=0.0, cy=0.0, planks_at=None, stones_at=None, n_planks=10, n_stones=8, stones2=None):
    """Like kit.construction_site but offset (cx, cy), with scaffolding as tall as the building (h above z0)
    and material piles where the caller puts them. Every part carries [stage, until)."""
    keep = (p.stage, p.until)

    def tag(a, b):
        p.stage, p.until = a, b
    ex, ey = w / 2 + .45, d / 2 + .45
    tag(0, 5)
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.box((.05, .05, .4), loc=(cx + sx * ex, cy + sy * ey, .2), colour=C["plank"], wobble=0)
    tag(0, 2)
    for sy in (-1, 1):
        p.box((2 * ex, .015, .015), loc=(cx, cy + sy * ey, .33), colour=C["snow"], wobble=0)
    for sx in (-1, 1):
        p.box((.015, 2 * ey, .015), loc=(cx + sx * ex, cy, .33), colour=C["snow"], wobble=0)
    # scaffolding: poles at the corners, walkways on the back and the sides
    tag(2, 5)
    top = z0 + h + .5
    sx_, sy_ = w / 2 + .35, d / 2 + .35
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.cyl(.04, .035, top, loc=(cx + sx * sx_, cy + sy * sy_, top / 2), seg=6, colour=C["bark"])
    lv = min(2, max(1, int((top - .3) / .8)))   # two walkways keep small sites under budget
    for k in range(lv):
        z = .9 + k * .8
        if z > top - .2:
            break
        p.box((w + .8, .28, .04), loc=(cx, cy + sy_, z), colour=C["plank"], wobble=0)
        for sx in (-1, 1):
            p.box((.28, d + .8, .04), loc=(cx + sx * sx_, cy, z), colour=C["plank"], wobble=0)
    for sx in (-1, 1):
        p.limb((cx + sx * sx_, cy + sy_, .1), (cx + sx * sx_, cy - sy_, min(top - .2, 1.7)), .025, .025,
               seg=5, colour=C["bark"])
    # material piles: the top goes first as the building grows
    px, py = planks_at or (cx - w / 2 - .75, cy - d / 2 + .35)
    for i in range(n_planks):
        tag(0, 5 * (1 - i / n_planks))
        p.box((.22, 1.1, .05), loc=(px + (i % 2) * .05, py + (i % 2) * .2, .03 + (i // 2) * .055),
              rot=(0, 0, .1 + (i % 2) * .05), colour=C["plank"] if i % 2 else C["plank_dark"], wobble=0)
    for at in [stones_at or (cx + w / 2 - .2, cy - d / 2 - .75)] + ([stones2] if stones2 else []):
        sx0, sy0 = at
        for i in range(n_stones):
            tag(0, 5 * (1 - i / n_stones))
            lvl = 0 if i < 5 else 1
            j = i if lvl == 0 else i - 5
            kit.stone_block(p, (sx0 + (j % 3) * .36 + lvl * .18, sy0 - (j // 3) * .3 + lvl * .12, lvl * .22))
    p.stage, p.until = keep
