"""Building extensions (batch 9): the ext_0..ext_3 sockets on every workshop, and the shared parts of
the extension models (ext.storage-shed, ext.porter-station, ext.extra-workplace, ext.better-gear and
the per-building ones).

Sockets: the renderer puts the k-th built extension at socket ext_<k> (any extension on any socket), so
every socket must take the placeholder box of 0.75 x 0.65 x 0.6 world units = 1.5 x 1.3 x 1.2 kit metres.
ext_0 sits left of the building and ext_1 right, a little back; ext_2/ext_3 behind or further out.
All clear of the door path, work spots, goods piles and fire/smoke sockets, in every variant
(art/tools/ext_fit.py finds room; art/tools/ext_sheet.py draws the check sheet). Yaw 0 = the building's
front, so an extension faces the way its building does.
"""
import math
import kit
from kit import C, mix, mul

# kit metres, authoring frame (before a variant's mirror; mirrored variants mirror the sockets too)
EXT_SOCKETS = {
    "armourer": [(-3.4, 0.0), (3.2, 0.3), (-1.0, 2.9), (0.9, 2.9)],
    "bakery": [(-3.6, 0.0), (3.1, 0.6), (-0.8, 2.5), (1.0, 2.8)],
    "brewery": [(-3.4, 0.0), (3.3, 0.0), (-0.2, 2.5), (1.4, 2.6)],
    "butcher": [(-2.8, -0.5), (2.4, -0.1), (-1.9, 2.6), (1.0, 2.8)],
    "charcoal-burner": [(-3.0, -0.2), (2.3, 0.0), (-0.0, 1.9), (1.5, 1.8)],
    "clay-pit": [(-3.0, 0.0), (2.8, 0.0), (-0.7, 2.3), (0.9, 2.3)],
    "coal-mine": [(-2.6, -0.1), (2.6, -0.1), (-1.4, 2.6), (1.1, 2.9)],
    "farm": [(-3.8, 0.0), (3.6, 0.0), (-1.6, 2.5), (1.1, 3.0)],
    "fisher": [(-1.8, 0.0), (2.7, 0.0), (-1.9, 1.8), (1.1, 2.9)],
    "forester": [(-2.7, 0.0), (3.0, 0.0), (-0.7, 2.3), (1.3, 1.6)],
    "iron-mine": [(-2.5, -0.3), (2.7, 0.0), (-1.0, 2.8), (1.4, 2.6)],
    "kiln": [(-3.4, 0.0), (3.1, -0.7), (-0.8, 2.1), (0.8, 2.4)],
    "mill": [(-2.3, 0.8), (3.4, 0.0), (-1.4, 2.7), (0.8, 2.1)],
    "pig-farm": [(-3.6, -0.1), (1.0, 1.4), (-1.6, 3.8), (1.0, 2.7)],
    "prospector": [(-2.5, 0.0), (2.2, 0.0), (-1.3, 2.3), (0.9, 2.1)],
    "quarry": [(-2.6, 0.1), (2.7, 0.0), (-1.1, 3.0), (1.4, 1.9)],
    "salt-works": [(-2.4, 0.1), (2.7, 0.0), (-0.6, 2.0), (1.0, 2.0)],
    "sawmill": [(-3.1, 0.0), (3.4, 0.0), (-0.8, 2.5), (0.8, 2.5)],
    "sheep-farm": [(-3.5, 0.0), (3.0, 0.4), (-1.1, 3.3), (1.1, 3.3)],
    "smelter": [(-3.3, -0.3), (3.8, 0.5), (-0.8, 2.4), (1.1, 2.9)],
    "smokehouse": [(-3.0, 0.0), (2.6, 0.0), (-0.6, 2.1), (1.0, 2.1)],
    "tannery": [(-2.9, 0.0), (2.8, 0.1), (-1.9, 1.8), (0.9, 2.7)],
    "toolsmith": [(-3.6, 0.0), (2.8, 0.0), (-1.0, 2.8), (0.7, 2.3)],
    "weaponsmith": [(-3.3, 0.0), (2.5, 0.0), (-0.6, 2.1), (1.1, 3.0)],
    "weaver": [(-3.0, -0.6), (2.7, 0.1), (-1.4, 2.7), (1.4, 2.1)],
    "well": [(-2.7, 0.5), (2.4, -0.3), (-0.9, 2.4), (1.2, 2.4)],
    "woodcutter": [(-2.4, 0.0), (3.3, 0.0), (-1.5, 2.1), (2.0, 2.1)],
    "woodworker": [(-3.1, 1.1), (2.4, 0.0), (-0.9, 2.7), (0.9, 2.6)],
}


def add_sockets(a, bid):
    for k, (x, y) in enumerate(EXT_SOCKETS[bid]):
        a.socket(f"ext_{k}", (x, y, 0), yaw=0.0)


def with_sockets(build, bid):
    """Wrap a building's build(a) so it also places ext_0..ext_3 (and changes nothing else)."""
    def wrapped(a):
        build(a)
        add_sockets(a, bid)
    wrapped.__doc__ = build.__doc__
    return wrapped


# ---------------------------------------------------------------- extension models
# Envelope (brief): about 1.5 x 1.3 kit metres in plan and 1.2 tall, origin on the ground at the centre,
# front = -y. Stages: 1 floor, 2 posts, 3 walls, 4 roof, 5 props (no site parts: extensions grow in place).
ROOFS = ("plank", "thatch", "tile")
WALL = {"plank": (C["plank_dark"], C["plank"]), "thatch": (C["plank_dark"], C["plank"]),
        "tile": (C["plank_dark"], mix(C["plank"], C["plank_dark"], .3))}
NEW_WOOD = mix(C["plank"], C["log_end"], .55)      # freshly cut, pale: "this is new"


def floor(p, w, d, kind="plank", cx=0.0, cy=0.0):
    """Stage 1: a low floor so the extension sits on the yard, not in the grass."""
    p.stage = 1
    if kind == "stone":
        p.box((w, d, .06), loc=(cx, cy, .03), colour=mix(C["stone"], C["dirt"], .3), bevel=.015)
    else:
        p.box((w, d, .06), loc=(cx, cy, .03), bevel=.012,
              colour=lambda co, n: mix(C["plank_dark"], C["plank"], .35) if n.z > .5 else C["plank_dark"])


def boards(p, x0, x1, y, h0, h1, z0=0.0, n=None, colours=None):
    """Vertical boards along x from x0 to x1 at wall y, height from h0 (at x0) to h1 (at x1)."""
    lo, hi = colours or (C["plank_dark"], C["plank"])
    n = n or max(3, int(abs(x1 - x0) / .26))
    for i in range(n):
        t = (i + .5) / n
        hh = h0 + (h1 - h0) * t - z0
        p.box((abs(x1 - x0) / n * 1.03, .05, hh), loc=(x0 + (x1 - x0) * t, y, z0 + hh / 2),
              colour=mix(lo, hi, .3 + .45 * ((i * 5) % 3) / 2), bevel=.006, wobble=.01)


def side_boards(p, x, y0, y1, h0, h1, n=None, colours=None):
    """Vertical boards along y at wall x, from y0 (height h0) to y1 (h1)."""
    lo, hi = colours or (C["plank_dark"], C["plank"])
    n = n or max(3, int(abs(y1 - y0) / .26))
    for i in range(n):
        t = (i + .5) / n
        hh = h0 + (h1 - h0) * t
        p.box((.05, abs(y1 - y0) / n * 1.03, hh), loc=(x, y0 + (y1 - y0) * t, hh / 2),
              colour=mix(lo, hi, .3 + .45 * ((i * 7) % 3) / 2), bevel=.006, wobble=.01)


def lean_to(a, w, d, h_front, h_back, roof="plank", cx=0.0, cy=0.0, back=True, left=False, right=False,
            oh=.12, side_h=1.0):
    """An open-fronted lean-to: four posts (2), board walls at the back and on the chosen sides (3), a
    mono-pitch roof high at the front, low at the back (4). Returns the inner back wall y."""
    from parts import producers as pr
    p = a.p
    x0, x1, y0, y1 = cx - w / 2, cx + w / 2, cy - d / 2, cy + d / 2
    p.stage = 2
    for (px, py, ph) in ((x0 + .04, y0 + .04, h_front), (x1 - .04, y0 + .04, h_front),
                         (x0 + .04, y1 - .04, h_back), (x1 - .04, y1 - .04, h_back)):
        p.box((.08, .08, ph), loc=(px, py, ph / 2), colour=C["beam"], bevel=.01)
    for (yy, hh) in ((y0 + .04, h_front), (y1 - .04, h_back)):
        p.box((w, .07, .07), loc=(cx, yy, hh - .035), colour=C["beam"], bevel=.008, wobble=0)
    p.stage = 3
    if back:
        boards(p, x0 + .02, x1 - .02, y1 - .03, h_back, h_back)
    for side, on in ((-1, left), (1, right)):
        if on:
            xx = cx + side * (w / 2 - .03)
            side_boards(p, xx, y0 + .1, y1 - .06, h_front * side_h, h_back * side_h)
    p.stage = 4
    pr.lean_to_roof(p, cx, cy, w, d, h_front, h_back, oh=oh, th=.08, kind=roof)
    p.stage = 5
    return y1 - .06


def workbench(p, x, y, L=.95, dep=.36, h=.56, top=None, vice=True):
    """A plain trestle workbench (top at h)."""
    p.box((L, dep, .06), loc=(x, y, h), colour=top or C["plank"], bevel=.012)
    for kx in (-1, 1):
        for ky in (-1, 1):
            p.box((.06, .06, h - .03), loc=(x + kx * (L / 2 - .07), y + ky * (dep / 2 - .06), (h - .03) / 2),
                  colour=C["plank_dark"], wobble=0)
    p.box((L - .14, .05, .05), loc=(x, y, .14), colour=C["plank_dark"], wobble=0)          # stretcher
    if vice:
        p.box((.06, .06, h - .08), loc=(x + L / 2 - .12, y - dep / 2 - .04, (h - .08) / 2 + .06),
              colour=C["plank_dark"], bevel=.006)
        p.limb((x + L / 2 - .12, y - dep / 2 - .14, h - .12), (x + L / 2 - .12, y - dep / 2 + .1, h - .12),
               .016, .016, seg=4, colour=C["log_end"])


def stool(p, x, y, h=.36):
    p.cyl(.13, .13, .05, loc=(x, y, h), seg=8, colour=C["plank"], smooth_shade=False)
    for i in range(3):
        ang = i * 2.09 + .4
        p.limb((x + math.cos(ang) * .12, y + math.sin(ang) * .12, 0), (x + math.cos(ang) * .06, y + math.sin(ang) * .06, h),
               .018, .018, seg=4, colour=C["plank_dark"])


def bright_tool(p, kind, x, y, z, s=1.0, facing=-1):
    """A new tool hung on a board face (facing -1 = the board's front): pale new handle, bright iron.
    z is the top of the tool."""
    ty = y + facing * .05
    if kind == "saw":
        p.box((.08 * s, .025, .1 * s), loc=(x, ty, z - .05 * s), colour=NEW_WOOD, wobble=0)
        p.box((.1 * s, .02, .42 * s), loc=(x, ty - facing * .005, z - .31 * s), colour=C["iron_light"], wobble=0)
    elif kind in ("axe", "hammer", "pick", "adze"):
        p.limb((x, ty, z - .5 * s), (x, ty, z), .016, .016, seg=4, colour=NEW_WOOD)
        if kind == "axe":
            p.box((.17 * s, .03, .13 * s), loc=(x + .06 * s, ty, z - .07 * s), colour=C["iron_light"], bevel=.005)
        elif kind == "hammer":
            p.box((.17 * s, .055, .075 * s), loc=(x, ty, z - .02), colour=C["iron_light"], wobble=0)
        elif kind == "adze":
            p.box((.05 * s, .03, .16 * s), loc=(x - .05 * s, ty, z - .08 * s), rot=(0, .35, 0), colour=C["iron_light"], wobble=0)
        else:
            p.limb((x - .14 * s, ty, z - .09 * s), (x + .14 * s, ty, z - .05 * s), .016, .008, seg=4, colour=C["iron_light"])
    elif kind == "tongs":
        for k in (-1, 1):
            p.limb((x, ty, z), (x + k * .04, ty, z - .4 * s), .011, .009, seg=4, colour=C["iron_light"])
    elif kind == "chisels":
        for k in range(3):
            p.limb((x + (k - 1) * .05, ty, z - .26 * s), (x + (k - 1) * .05, ty, z - .1 * s), .008, .008, seg=4,
                   colour=C["iron_light"])
            p.box((.03, .03, .1 * s), loc=(x + (k - 1) * .05, ty, z - .05 * s), colour=NEW_WOOD, wobble=0)
    elif kind == "scythe":
        p.box((.4 * s, .015, .05), loc=(x, ty, z - .1), rot=(0, .25, 0), colour=C["iron_light"], wobble=0)


def peg_board(p, x, y, L, z, h, facing=-1, wood=None):
    """A board for hanging tools on, its face towards facing (-1 = front)."""
    p.box((L, .04, h), loc=(x, y + facing * .02, z + h / 2), colour=wood or C["plank_dark"], bevel=.008)
    return y + facing * .04


def iron_chest(p, x, y, w=.6, d=.36, h=.34, yaw=0.0, lid_open=True, wood=None):
    """A sturdy gear chest with iron bands and corner straps; the lid stands open against its back."""
    wood = wood or NEW_WOOD
    c, s = math.cos(yaw), math.sin(yaw)

    def at(u, v, z):
        return (x + c * u - s * v, y + s * u + c * v, z)
    p.box((w, d, h), loc=at(0, 0, h / 2), rot=(0, 0, yaw), colour=wood, bevel=.012)
    if lid_open:   # the dark inside shows it is open
        p.box((w - .06, d - .06, .02), loc=at(0, 0, h + .002), rot=(0, 0, yaw), colour=C["plank_dark"], wobble=0)
    for u in (-w / 2 + .08, w / 2 - .08):
        p.box((.05, d + .02, h + .01), loc=at(u, 0, h / 2), rot=(0, 0, yaw), colour=C["iron"], wobble=0)
    p.box((.1, .03, .08), loc=at(0, -d / 2 - .005, h - .06), rot=(0, 0, yaw), colour=C["iron_light"], wobble=0)  # hasp
    if lid_open:
        p.box((w, .04, d), loc=at(0, d / 2 + .02, h + d / 2 - .02), rot=(-.2, 0, yaw), colour=C["plank_dark"], bevel=.01)
        for u in (-w / 2 + .08, w / 2 - .08):
            p.box((.05, .06, d), loc=at(u, d / 2 + .025, h + d / 2 - .02), rot=(-.2, 0, yaw), colour=C["iron"], wobble=0)
    else:
        p.box((w + .02, d + .02, .06), loc=at(0, 0, h + .03), rot=(0, 0, yaw), colour=wood, bevel=.012)
    return h


def back_dressing(p, kind, x, y, h=.75, seed=0):
    """Something on the outside of a back wall at y (the wall faces +y), so a turned extension shows no
    blank boards: 'rope' (a coil of rope and a hung sack on pegs), 'planks' (boards leaning on the wall),
    'tools' (an old rake and scythe hung up), 'firewood' (a short low stack)."""
    if kind == "rope":
        p.box((.05, .08, .05), loc=(x - .2, y + .04, h - .12), colour=C["beam"], wobble=0)
        p.cyl(.13, .13, .05, loc=(x - .2, y + .06, h - .28), rot=(math.pi / 2, 0, 0), seg=10, colour=C["sack_tie"],
              smooth_shade=False)
        p.cyl(.07, .07, .055, loc=(x - .2, y + .065, h - .28), rot=(math.pi / 2, 0, 0), seg=8, colour=C["plank_dark"])
        p.box((.05, .08, .05), loc=(x + .22, y + .04, h - .12), colour=C["beam"], wobble=0)
        p.sphere(.12, loc=(x + .22, y + .1, h - .32), scale=(1, .7, 1.4), u=8, vv=6, colour=C["sack"])
    elif kind == "planks":
        for k in range(3):
            p.box((.14, .03, h * .9), loc=(x - .25 + k * .2, y + .1 + .02 * k, h * .45), rot=(-.18, 0, .05 * (k - 1)),
                  colour=mix(C["plank"], C["plank_dark"], .2 + .25 * k), wobble=0)
    elif kind == "tools":
        p.box((.6, .04, .04), loc=(x, y + .03, h - .1), colour=C["beam"], wobble=0)
        p.limb((x - .25, y + .06, h - .1), (x - .05, y + .06, .1), .016, .016, seg=4, colour=C["plank"])     # rake
        p.box((.26, .04, .03), loc=(x - .05, y + .06, .1), colour=C["plank_dark"], wobble=0)
        p.limb((x + .1, y + .06, h - .08), (x + .3, y + .06, .25), .016, .016, seg=4, colour=C["plank"])     # scythe
        p.box((.36, .015, .05), loc=(x + .14, y + .07, .27), rot=(0, .2, 0), colour=C["iron"], wobble=0)
    elif kind == "firewood":
        for i in range(5):
            for j in range(2):
                kit.log_x(p, (x - .32 + i * .16, y + .14, .07 + j * .13), length=.24, r=.06, yaw=math.pi / 2)
