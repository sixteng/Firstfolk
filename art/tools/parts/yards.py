"""Backs and sides for yards and sheds (batch 6, "Every side counts").

Small cheap props that give a building's back and gable ends their own job: back windows and signs
that face +y, gable loading hatches, crate stacks, ladders, ridge pennants. Boxes are drawn with
wobble=0 where the weathering cuts would only cost triangles.

Callers draw these AFTER everything else, with their own random.Random (see `rng`), so the
existing variants keep their looks.
"""
import math
import random
import kit
from kit import C, mix


def rng(a, salt):
    """A separate random stream for back details, so adding them doesn't reshuffle the old variant."""
    return random.Random(a.seed * 31 + salt)


def _at(x, y, yaw):
    c, s = math.cos(yaw), math.sin(yaw)
    return lambda dx, dy, dz: (x + c * dx - s * dy, y + s * dx + c * dy, dz)


def back_window(a, x, y, z, w=.26, h=.26, shutter=None):
    """A framed window in a back (+y) wall: the glass glows at night like the front ones."""
    p = a.p
    p.box((w + .1, .06, h + .1), loc=(x, y + .02, z), colour=C["beam"], wobble=0)
    a.wnd.box((w, .05, h), loc=(x, y + .045, z), colour=C["window"])
    p.box((w + .04, .02, .03), loc=(x, y + .07, z), colour=C["beam"], wobble=0)
    if shutter is not False:
        sc = C["door"] if shutter is None else shutter
        keep, p.player = p.player, shutter is not None and shutter in kit.PLAYER_COLOURS
        for sx in (-1, 1):
            p.box((w * .55, .04, h + .06), loc=(x + sx * (w / 2 + w * .3), y + .05, z), colour=sc, wobble=0)
        p.player = keep


def back_door(a, x, y, z0, w=.46, h=.78, colour=None):
    """A plain door in a back (+y) wall (no socket: settlers use the front door)."""
    p = a.p
    p.box((w + .1, .07, h + .06), loc=(x, y + .015, z0 + h / 2 + .02), colour=C["beam"], wobble=0)
    p.box((w, .08, h), loc=(x, y + .035, z0 + h / 2), colour=colour or C["door"], bevel=.015, wobble=0)
    p.box((.05, .04, .05), loc=(x - w * .3, y + .09, z0 + h * .5), colour=C["iron"], wobble=0)


def sign_board(p, x, y, z, w, colour, facing=1, h=.3):
    """Player-colour sign board under the eaves, facing +y (facing=1) or -y, with a beam above."""
    keep, p.player = p.player, True
    p.box((w, .06, h), loc=(x, y + facing * .1, z), colour=colour, wobble=0)
    p.player = keep
    p.box((w + .08, .05, .04), loc=(x, y + facing * .14, z + h / 2 + .07), colour=C["beam"], wobble=0)


def gable_hatch(p, x, cy, z, side, w=.5, h=.55, beam=True):
    """Loading hatch high in a gable end (x = the gable wall, side = +1 right end, -1 left end),
    with a short hoist beam and hook poking out above it."""
    o = side
    p.box((.07, w + .1, h + .08), loc=(x + o * .02, cy, z + h / 2), colour=C["beam"], wobble=0)
    p.box((.08, w, h), loc=(x + o * .045, cy, z + h / 2 - .01), colour=C["door"], wobble=0)
    p.box((.04, w * .9, .05), loc=(x + o * .09, cy, z + h * .3), colour=C["iron"], wobble=0)   # strap
    if beam:
        zb = z + h + .14
        p.box((.6, .1, .1), loc=(x + o * .28, cy, zb), colour=C["beam"], wobble=0)
        p.box((.015, .015, .5), loc=(x + o * .52, cy, zb - .3), colour=C["sack_tie"], wobble=0)
        p.box((.05, .05, .07), loc=(x + o * .52, cy, zb - .57), colour=C["iron"], wobble=0)


def crate(p, x, y, z=0.0, s=.42, yaw=0.0, dark=False):
    """Closed crate with two battens: 36 tris."""
    base = C["plank_dark"] if dark else mix(C["plank"], C["plank_dark"], .4)
    p.box((s, s * .85, s * .8), loc=(x, y, z + s * .4), rot=(0, 0, yaw), colour=base, wobble=0)
    at = _at(x, y, yaw)
    for k in (-1, 1):
        p.box((.04, s * .87, s * .82), loc=at(k * s * .38, 0, z + s * .4), rot=(0, 0, yaw), colour=C["beam"], wobble=0)


def crate_stack(p, x, y, r, yaw=0.0, n=4):
    """A loose stack of crates: two or three on the ground, one or two on top."""
    at = _at(x, y, yaw)
    spots = [(-.23, 0, 0), (.23, .02, 0), (0, .38, 0), (-.05, .02, .35), (.3, .4, 0)]
    for i, (dx, dy, dz) in enumerate(spots[:n]):
        s = r.uniform(.33, .4) if dz else r.uniform(.38, .44)
        cx, cy, cz = at(dx, dy, dz)
        crate(p, cx, cy, cz, s=s, yaw=yaw + r.uniform(-.25, .25), dark=i % 2 == 1)


def ladder(p, x, y, z_top, yaw=0.0, lean=.35, w=.36):
    """A ladder leaning on a wall; (x, y) is its foot, it leans along -yaw's forward (local +y)."""
    at = _at(x, y, yaw)
    for sx in (-1, 1):
        p.limb(at(sx * w / 2, 0, 0), at(sx * w / 2, lean, z_top), .025, .022, seg=4, colour=C["plank_dark"])
    n = int(z_top / .3)
    for i in range(1, n):
        t = i / n
        p.box((w, .03, .03), loc=at(0, lean * t, z_top * t), rot=(0, 0, yaw), colour=C["plank"], wobble=0)


def sack_pile(p, x, y, r, n=3):
    for i in range(n):
        kit.sack(p, (x + (i - 1) * .26 + r.uniform(-.04, .04), y + r.uniform(-.08, .08), .0),
                 s=r.uniform(.85, 1.0), yaw=r.uniform(-.6, .6))


def ridge_pennant(p, x, y, z, colour, h=.55, flip=False):
    """Small player-colour pennant on a stick standing on a ridge or gable peak."""
    p.cyl(.02, .016, h, loc=(x, y, z + h / 2), seg=5, colour=C["plank_dark"])
    keep, p.player = p.player, True
    d = -1 if flip else 1
    p.prism([(x, y - .015, z + h - .02), (x + d * .34, y - .015, z + h - .1), (x, y - .015, z + h - .19)],
            (0, .03, 0), colour)
    p.prism([(x - .015, y, z + h - .02), (x - .015, y + d * .3, z + h - .1), (x - .015, y, z + h - .19)],
            (.03, 0, 0), colour)   # a second flag across the first: it reads from every turn
    p.player = keep


def cart(p, x, y, yaw=0.0, load=None, r=None):
    """A cheap two-wheeled hand cart (no bevels, 8-sided wheels), optionally with a load of crates/sacks."""
    at = _at(x, y, yaw)
    p.box((.9, .55, .06), loc=at(0, 0, .3), rot=(0, 0, yaw), colour=C["plank"], wobble=0)
    for sy in (-1, 1):
        p.box((.9, .04, .16), loc=at(0, sy * .27, .4), rot=(0, 0, yaw), colour=C["plank_dark"], wobble=0)
        p.cyl(.22, .22, .05, loc=at(-.1, sy * .33, .22), rot=(math.pi / 2, 0, yaw), seg=8,
              colour=C["plank_dark"], smooth_shade=False)
        p.limb(at(.42, sy * .22, .34), at(1.0, sy * .25, .1), .025, .022, seg=4, colour=C["plank_dark"])
    if load == "crates":
        for dx in (-.2, .2):
            cx, cy, _ = at(dx, 0, 0)
            crate(p, cx, cy, .33, s=.36, yaw=yaw + (r.uniform(-.2, .2) if r else 0))
    elif load == "sacks":
        for dx in (-.22, .18):
            cx, cy, _ = at(dx, 0, 0)
            kit.sack(p, (cx, cy, .33), s=.9, yaw=yaw + .3)


def block(p, loc, yaw=0.0, s=1.0):
    """A dressed stone block like kit.stone_block, without the bevel (12 tris): for big stacks."""
    p.box((.32 * s, .26 * s, .22 * s), loc=(loc[0], loc[1], loc[2] + .11 * s), rot=(0, 0, yaw),
          colour=C["stone_block"], wobble=0)
