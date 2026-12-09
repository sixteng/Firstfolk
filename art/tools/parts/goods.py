"""Shared helpers for goods: the carried unit of every good (kind "good", art/assets/goods/).

Conventions for a carried unit
- Origin at the bottom centre, on the ground. Long axis along x: across the carrier's chest,
  so the settler's `carry` socket holds it as modelled. About 0.3 to 0.8 m in kit metres.
- One unit = what one settler carries.

Pile rule: META["stack"] (copied into assets.json), in WORLD units (glTF: x right, y up, z front):
  cols   units side by side along x
  rows   units side by side along z
  step   [x, y, z] distance between neighbours along x, between layers (y), between rows along z
  max    most units on one pile spot
  taper  optional: each layer has one row fewer and sits half a step in (log / barrel pyramids)
  spread optional: live animals; one layer only, the renderer jitters position and yaw per unit
Fill order: a full layer (cols x rows, centred on the socket) before the next layer goes on top.
The socket's yaw turns the whole pile.
"""
import contextlib, math
from mathutils import Vector, noise
import kit
from kit import C, mix, mul, smooth

SCALE = .5  # kit metres -> world units (same as build.py)


def stack(cols, rows, step, max_n, **extra):
    """step in kit metres as (x, depth, up); stored in world units as [x, y(up), z]."""
    sx, sd, su = step
    d = {"cols": cols, "rows": rows,
         "step": [round(sx * SCALE, 4), round(su * SCALE, 4), round(sd * SCALE, 4)], "max": max_n}
    d.update(extra)
    return d


@contextlib.contextmanager
def carried():
    """Goods are carried at chest height and piled on boards, so they get only a quarter of the
    ground grime a building gets at the same height. Everything else in WEATHER stays on."""
    old = kit.WEATHER["ground_grime"]
    kit.WEATHER["ground_grime"] = old * .25
    try:
        yield
    finally:
        kit.WEATHER["ground_grime"] = old


def rope_x(p, x, cy, cz, r, colour=None, w=.035):
    """a tie around a bundle lying along x: a short fat ring at x."""
    p.cyl(r, r, w, loc=(x, cy, cz), rot=(0, math.pi / 2, 0), seg=8, colour=colour or C["sack_tie"])


def sack(p, x, y, z, s, body, tie, squash=1.0, seed=0):
    """A tied sack: low-poly sphere body + neck."""
    p.sphere(.17 * s, loc=(x, y, z + .155 * s * squash), scale=(1.05, .82, 1.0 * squash), u=10, vv=7,
             colour=lambda co, n: mix(body, mul(body, .82), smooth(.1, -.6, n.z)),
             jitter=.05, seed=seed)
    top = z + .3 * s * squash
    p.cyl(.075 * s, .055 * s, .07 * s, loc=(x, y, top), seg=7, colour=body)
    p.cyl(.06 * s, .06 * s, .03 * s, loc=(x, y, top - .015 * s), seg=7, colour=tie)
    return top + .035 * s


def barrel(p, length, r_end, r_mid, wood, hoop, end, lying=False, z0=0.0, seg=10, hoops=(.1, .34, .66, .9)):
    """A barrel/keg: two cones meeting at the belly, with iron hoops as thin rings.
    Standing on z0, or lying along x on the ground. Returns the axis height (lying) or the top (standing)."""
    L = length
    def r_at(t):  # radius at fraction t along the barrel
        return r_end + (r_mid - r_end) * (1 - abs(2 * t - 1))
    col = lambda co, n: end if abs(n.x if lying else n.z) > .92 else wood
    if lying:
        cz = z0 + r_mid
        for k, (ra, rb) in enumerate(((r_end, r_mid), (r_mid, r_end))):
            p.cyl(ra, rb, L / 2, loc=(-L / 4 + k * L / 2, 0, cz), rot=(0, math.pi / 2, 0), seg=seg, colour=col)
        for t in hoops:
            p.cyl(r_at(t) + .006, r_at(t) + .006, .022, loc=(-L / 2 + t * L, 0, cz), rot=(0, math.pi / 2, 0),
                  seg=seg, colour=hoop)
        return cz
    for k, (ra, rb) in enumerate(((r_end, r_mid), (r_mid, r_end))):
        p.cyl(ra, rb, L / 2, loc=(0, 0, z0 + L / 4 + k * L / 2), seg=seg, colour=col)
    for t in hoops:
        p.cyl(r_at(t) + .006, r_at(t) + .006, .022, loc=(0, 0, z0 + t * L), seg=seg, colour=hoop)
    return z0 + L


def ring(p, r, z, colour, h=.022, seg=10):
    """a band round something standing (bucket hoop, basket weave): a thin ring at height z."""
    p.cyl(r, r, h, loc=(0, 0, z), seg=seg, colour=colour)


def crate(p, w, d, h, wood, z0=0.0, board=.025):
    """An open wooden crate (no lid): floor + 4 sides. 60 tris."""
    dark = mul(wood, .85)
    p.box((w, d, board), loc=(0, 0, z0 + board / 2), colour=dark)
    for sy in (-1, 1):
        p.box((w, board, h), loc=(0, sy * (d - board) / 2, z0 + h / 2), colour=wood)
    for sx in (-1, 1):
        p.box((board, d - 2 * board, h), loc=(sx * (w - board) / 2, 0, z0 + h / 2), colour=dark)
    return z0 + h


def lump(p, r, loc, scale, colour, seed, jitter=.3):
    """an angular lump (ore, coal, clay): a jittered icosahedron, flat shaded. 20 tris; r>=.09 gets 80."""
    return p.sphere(r, loc=loc, scale=scale, colour=colour, ico=1 if r < .09 else 2, jitter=jitter,
                    seed=seed, smooth_shade=False)


def speckle(a, b, f=7.0, t=.5):
    """colour function: noisy mix of two palette colours (rust on ore, ash on charcoal)."""
    def c(co, n):
        k = noise.noise(co * f + Vector((1.3, 7.1, 2.9)))
        return mix(a, b, smooth(-t, t, k))
    return c
