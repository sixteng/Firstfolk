"""Batch 6 (worker S): backs and sides for cottages and workshops.

Buildings turn on their hex in 60-degree steps and the camera never turns, so the back (+y) and the
gables show in the game. These helpers dress the back wall and the rear yard cheaply (plain boxes,
low segment counts) so the small-building tri budget holds.

Coordinates are kit metres (x right, y back, z up, front = -y), like the rest of art/tools/parts.
Callers set a.p.stage before calling unless a helper says otherwise.
"""
import math
import kit
from kit import C, mix, mul, smooth
from parts import food as fd
from parts import farmyard as fy


def _at(x, y, yaw):
    c, s = math.cos(yaw), math.sin(yaw)
    return lambda u, v, z: (x + u * c - v * s, y + u * s + v * c, z)


# ---------------------------------------------------------------- back wall
def back_window(a, x, y, z, w=.26, h=.26, shutter=None, bar=True):
    """A framed window in a back wall (the +y face at y), glass glowing at night. shutter: None = door
    brown, False = none, or a colour (a player colour makes it player trim)."""
    p = a.p
    p.box((w + .1, .06, h + .1), loc=(x, y + .02, z), colour=C["beam"], wobble=0)
    a.wnd.box((w, .05, h), loc=(x, y + .045, z), colour=C["window"])
    if bar:
        p.box((w + .04, .02, .03), loc=(x, y + .07, z), colour=C["beam"])
    if shutter is not False:
        sc = C["door"] if shutter is None else shutter
        keep, p.player = p.player, shutter is not None and shutter in kit.PLAYER_COLOURS
        for sx in (-1, 1):
            p.box((w * .55, .04, h + .06), loc=(x + sx * (w / 2 + w * .3), y + .05, z), colour=sc, wobble=0)
        p.player = keep


def back_door(a, x, y, z0, w=.42, h=.72):
    """A plain plank back door in the +y wall with a stone step (stage 3 for the door, 1 for the step)."""
    p = a.p
    s0 = p.stage
    p.stage = 1
    p.box((w + .16, .26, max(.08, z0 - .1)), loc=(x, y + .14, max(.08, z0 - .1) / 2), colour=C["stone"], wobble=0)
    p.stage = s0
    p.box((w + .1, .07, h + .06), loc=(x, y + .015, z0 + h / 2 + .02), colour=C["beam"], wobble=0)
    p.box((w, .08, h), loc=(x, y + .035, z0 + h / 2), colour=mul(C["door"], .9), wobble=0)
    p.box((w * .9, .03, .05), loc=(x, y + .08, z0 + h * .7), colour=C["plank_dark"], wobble=0)   # ledge board
    p.box((.05, .04, .05), loc=(x - w * .3, y + .09, z0 + h * .5), colour=C["iron"])


def ridge_pennant(p, x, y, z, colour=None, h=.55):
    """A player-colour pennant on a short pole stuck in the roof ridge, so the player colour shows from
    every turn (the flag is a plane in x-z: at worst seen at 60 degrees off)."""
    colour = colour or C["p_blue"]
    p.cyl(.022, .018, h, loc=(x, y, z + h / 2 - .05), seg=4, colour=C["plank_dark"])
    keep, p.player = p.player, True
    p.prism([(x, y, z + h - .07), (x + .34, y, z + h - .15), (x, y, z + h - .25)], (0, .03, 0), colour)
    p.player = keep


# ---------------------------------------------------------------- yard props
def firewood_stack(p, x, y, L=1.0, h=.55, dep=.32, yaw=0.0, roof=True, r=.085, posts=True):
    """A neat stack of split billets against a wall (ends facing out, away from the wall at -y local),
    two end posts and an optional board on top. Billets are 5-sided cylinders (they read as split wood
    and cost ~16 tris each). Decoration only (not stock)."""
    at = _at(x, y, yaw)
    per = max(2, int(L / (2 * r)))
    rows = max(1, int(h / (1.75 * r)))
    for k in range(rows):
        n = per - (k % 2)
        for i in range(n):
            u = -L / 2 + r + (k % 2) * r + i * (L - 2 * r) / max(1, per - 1)
            z = r + k * r * 1.72
            p.cyl(r, r, dep, loc=at(u, 0, z), rot=(math.pi / 2, (i * 1.3 + k) % 1.2, yaw), seg=5, smooth_shade=False,
                  colour=lambda co, n_: C["log_end"] if abs(n_.x * -math.sin(yaw) + n_.y * math.cos(yaw)) > .8
                  else C["bark"])
    top = r + (rows - 1) * r * 1.72 + r
    for u in ((-1, 1) if posts else ()):
        p.box((.06, .06, top + .1), loc=at(u * (L / 2 + .04), 0, (top + .1) / 2), rot=(0, 0, yaw), colour=C["beam"], wobble=0)
    if roof:
        p.box((L + .2, dep + .14, .04), loc=at(0, .02, top + .08), rot=(.12, 0, yaw), colour=C["plank_dark"], wobble=0)


def split_block(p, x, y, axe=True, billets=3, seed=0):
    """A splitting block (fat round with an axe in it) and a few split billets lying around."""
    p.cyl(.22, .24, .34, loc=(x, y, .17), seg=7, colour=lambda co, n: C["log_end"] if n.z > .9 else C["bark"])
    if axe:
        p.limb((x - .02, y, .34), (x - .2, y + .08, .66), .02, .02, seg=4, colour=C["plank_dark"])
        p.box((.14, .03, .1), loc=(x + .02, y - .01, .37), rot=(0, .3, .2), colour=C["iron"])
    for k in range(billets):
        ang = 1.3 * k + seed
        bx, by = x + .38 * math.cos(ang), y + .38 * math.sin(ang)
        p.box((.3, .09, .08), loc=(bx, by, .04), rot=(0, 0, ang + .6), colour=lambda co, n: C["log_end"] if abs(n.x) > .5 else C["bark"])


def plank_rack(p, x, y, L=1.1, yaw=0.0, planks=4, seed=0):
    """Planks leaning on a rail between two posts (drying/seasoning boards)."""
    at = _at(x, y, yaw)
    for u in (-1, 1):
        p.box((.07, .07, 1.0), loc=at(u * L / 2, 0, .5), rot=(0, 0, yaw), colour=C["beam"], wobble=0)
    p.box((L + .1, .06, .06), loc=at(0, 0, .95), rot=(0, 0, yaw), colour=C["beam"], wobble=0)
    for i in range(planks):
        u = -L / 2 + .15 + (L - .3) * i / max(1, planks - 1)
        p.box((.2, .03, 1.05), loc=at(u, -.2, .5), rot=(-.36, 0, yaw + .04 * ((i * 7 + seed) % 3 - 1)),
              colour=mix(C["plank"], C["log_end"], .3 * ((i + seed) % 2)), wobble=0)


def sawhorse(p, x, y, yaw=0.0, log=True):
    at = _at(x, y, yaw)
    for u in (-.25, .25):
        p.limb(at(u, -.15, 0), at(u, .15, .45), .025, .025, seg=4, colour=C["plank_dark"])
        p.limb(at(u, .15, 0), at(u, -.15, .45), .025, .025, seg=4, colour=C["plank_dark"])
    if log:
        p.box((.8, .2, .05), loc=at(0, 0, .48), rot=(0, 0, yaw), colour=C["plank"], wobble=0)


def scrap_pile(p, x, y, r=.24, seed=0):
    """A low heap of rusty scrap and coal: a squashed lump, a couple of bars and an old hoop."""
    p.sphere(r, loc=(x, y, r * .12), scale=(1, .8, .4), u=6, vv=3,
             colour=lambda co, n: mix(C["coal"], C["ore_rust"], .3 + .5 * kit.noise.noise(co * 8)))
    p.box((.45, .05, .04), loc=(x + .05, y + .02, r * .35), rot=(0, .2, .7 + seed % 3 * .3), colour=C["iron"], wobble=0)
    p.box((.35, .04, .04), loc=(x - .05, y - .05, r * .3), rot=(0, -.15, -.5), colour=C["ore_rust"], wobble=0)
    p.cyl(.11, .11, .03, loc=(x - .2, y - .12, .1), rot=(1.2, 0, .4), seg=6, colour=C["iron"])   # an old hoop


def water_butt(p, x, y, s=1.0):
    p.cyl(.2 * s, .19 * s, .5 * s, loc=(x, y, .25 * s), seg=6,
          colour=lambda co, n: C["iron"] if any(abs(co.z - f * s) < .025 for f in (.1, .4)) else C["plank_dark"])
    p.cyl(.17 * s, .17 * s, .01, loc=(x, y, .5 * s - .02), seg=6, colour=C["water"])


def smoke_rack(p, x, y, L=1.0, h=1.35, yaw=0.0, hams=3, sausages=True):
    """A small roofed hanging rack behind the butcher's: hams and a string of sausages curing in the air."""
    at = _at(x, y, yaw)
    for u in (-1, 1):
        p.box((.08, .08, h), loc=at(u * L / 2, 0, h / 2), rot=(0, 0, yaw), colour=C["beam"], wobble=0)
    p.box((L + .15, .06, .06), loc=at(0, 0, h - .08), rot=(0, 0, yaw), colour=C["beam"], wobble=0)
    p.box((L + .3, .55, .04), loc=at(0, 0, h + .06), rot=(.18, 0, yaw), colour=C["plank_dark"], wobble=0)
    for i in range(hams):
        u = -L / 2 + L * (i + .5) / (hams + (1 if sausages else 0))
        fd.hanging_ham(p, *at(u, 0, h - .1))
    if sausages:
        u = L / 2 - L / (hams + 1) / 2
        for k in range(4):
            p.sphere(.045, loc=at(u, 0, h - .2 - k * .09), scale=(1, 1, 1.5), u=5, vv=3,
                     colour=mix(C["meat"], C["bark"], .45))


def washing_line(p, x0, y0, x1, y1, h=1.2, items=(), seed=0):
    """Two posts and a line; items are (t, width, drop, colour) hung along it (t 0..1)."""
    for x, y in ((x0, y0), (x1, y1)):
        p.box((.06, .06, h + .05), loc=(x, y, (h + .05) / 2), colour=C["beam"], wobble=0)
    p.limb((x0, y0, h), (x1, y1, h - .02), .008, .008, seg=3, colour=C["sack_tie"])
    yaw = math.atan2(y1 - y0, x1 - x0)
    for t, cw, drop, col in items:
        px, py = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
        p.box((cw, .02, drop), loc=(px, py, h - drop / 2 - .01), rot=(.04 * ((seed + int(t * 9)) % 3 - 1), 0, yaw),
              colour=lambda co, n, c=col: mix(mul(c, .85), c, smooth(h - drop, h, co.z)), wobble=.01)


def veg_patch(p, x, y, w=1.1, d=.8, rows=3, seed=0, fence=True):
    """A small kitchen garden: dark soil, rows of round greens and a cabbage or two, a low fence."""
    p.box((w, d, .1), loc=(x, y, .01), colour=lambda co, n: mix(C["dirt_dark"], C["mud"], .3 + .5 * kit.noise.noise(co * 5))
          if n.z > .5 else C["dirt_dark"], wobble=.01)
    cols = (C["leaf"], C["leaf_dark"], C["leaf_light"], C["au_light"])
    per = max(2, int(w / .36))
    for i in range(rows):
        for k in range(per):
            xx = x - w / 2 + .15 + (w - .3) * k / max(1, per - 1)
            yy = y - d / 2 + .15 + (d - .3) * i / max(1, rows - 1)
            p.sphere(.09 + .03 * ((i + k + seed) % 2), loc=(xx, yy, .08), scale=(1, 1, .7), u=4, vv=3,
                     colour=cols[(i * 2 + k + seed) % 4])
    if fence:
        low_fence(p, [(x - w / 2 - .08, y - d / 2 + .1), (x - w / 2 - .08, y + d / 2 + .08),
                      (x + w / 2 + .08, y + d / 2 + .08), (x + w / 2 + .08, y - d / 2 + .1)], h=.34)


def low_fence(p, pts, h=.35, post_every=.8):
    """A cheap knee-high stick fence: thin posts and one rail per run (a few hundred tris less than a
    wattle fence)."""
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        L = math.hypot(x1 - x0, y1 - y0)
        yaw = math.atan2(y1 - y0, x1 - x0)
        n = max(1, round(L / post_every))
        for i in range(n + 1):
            t = i / n
            p.box((.045, .045, h), loc=(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, h / 2), colour=C["beam"], wobble=0)
        p.box((L, .03, .04), loc=((x0 + x1) / 2, (y0 + y1) / 2, h * .72), rot=(0, 0, yaw), colour=C["plank_dark"], wobble=0)


def back_lean_to(p, x, y_wall, w, dep, h_hi, h_lo, kind="plank"):
    """A lean-to against a back wall (the wall at y_wall, the lean-to reaching +y): two outer posts and a
    mono roof falling away from the wall. Posts at stage 2, roof at 4.x (restores the stage)."""
    s0 = p.stage
    yc = y_wall + dep / 2
    p.stage = 2
    for sx in (-1, 1):
        p.box((.07, .07, h_lo), loc=(x + sx * (w / 2 - .05), y_wall + dep - .05, h_lo / 2), colour=C["beam"], wobble=0)
    p.stage = 4.2
    ang = math.atan2(h_hi - h_lo, dep)
    L = (dep + .2) / math.cos(ang)
    lo, hi = {"plank": (C["plank_dark"], C["plank"]), "tile": (C["roof_tile_dark"], C["roof_tile"]),
              "thatch": (C["thatch_dark"], C["thatch"])}[kind]
    p.box((w + .2, L, .07), loc=(x, yc + .05, (h_hi + h_lo) / 2 + .04), rot=(-ang, 0, 0),
          colour=lambda co, n: mix(lo, hi, .4 + .4 * kit.noise.noise(co * 3)), wobble=.01)
    p.stage = s0


def dye_vat(p, x, y, r=.3, h=.45, liquid=None):
    """A low stave tub of dye with a stirring stick; cheaper than farmyard.vat (8 sides)."""
    p.cyl(r * .9, r, h, loc=(x, y, h / 2), seg=6, smooth_shade=False,
          colour=lambda co, n: C["iron"] if abs(co.z - h * .7) < .03 else mix(C["plank_dark"], C["beam"], .5))
    p.cyl(r * .86, r * .86, .02, loc=(x, y, h - .02), seg=6, colour=liquid or C["cloth_dark"])
    p.limb((x + r * .3, y, h - .05), (x + r * .9, y + .1, h + .45), .015, .015, seg=3, colour=C["plank_dark"])


def seed_bed(p, x, y, w=1.2, d=.55, n=8, seed=0):
    """A small cold-frame seed bed: plank border, dark soil and rows of tiny seedlings (forester's back)."""
    p.box((w, d, .16), loc=(x, y, .05), colour=lambda co, n_: mix(C["dirt_dark"], C["mud"], .4) if n_.z > .5 else C["plank_dark"],
          wobble=0)
    rows = 2
    per = max(1, n // rows)
    for i in range(rows):
        for k in range(per):
            xx = x - w / 2 + .12 + (w - .24) * k / max(1, per - 1)
            yy = y - d / 4 + i * d / 2
            p.cyl(.06, 0.0, .16 + .04 * ((i + k + seed) % 3), loc=(xx, yy, .2), seg=4,
                  colour=C["pine"] if (i + k + seed) % 2 else C["leaf_light"])
