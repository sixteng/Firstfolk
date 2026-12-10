"""Batch 9 (worker Z3): shared parts for the mill, sawmill, tannery and weaver extensions.

Extensions sit beside their parent building, inside about 1.5 x 1.3 kit metres in plan and 1.2 m tall,
origin on the ground at the centre, front = -y. Each one is a job prop with (mostly) a small open
lean-to behind it in the parent's roof style, so it reads as part of the parent and not as a house.
"""
import math
import bmesh
import kit
from kit import C, mix, mul, mat
from mathutils import Vector, noise
from parts import producers as pr
from parts import food as fd


def _at(x, y, yaw):
    c, s = math.cos(yaw), math.sin(yaw)
    return lambda u, v, z: (x + u * c - v * s, y + u * s + v * c, z)


class placed:
    """with placed(p, loc, rot): everything drawn inside (around the origin) is moved by rot then loc."""
    def __init__(self, p, loc, rot=(0, 0, 0)):
        self.p, self.M = p, mat(loc, rot)

    def __enter__(self):
        self.p.mark()
        return self.p

    def __exit__(self, *exc):
        vs = self.p.since()
        if vs:
            bmesh.ops.transform(self.p.bm, matrix=self.M, verts=vs)


def ground_pad(p, w, d, colour=None, x=0.0, y=0.0):
    """Stage 1: a trodden earth pad under the extension, so it sits in its parent's yard."""
    lo, hi = (C["dirt_dark"], C["dirt"]) if colour is None else colour
    p.box((w, d, .04), loc=(x, y, .02), bevel=.015, wobble=.01,
          colour=lambda co, n: mix(lo, hi, .55 + .45 * noise.noise(co * 3 + kit.NOISE_OFS)))


def back_shelter(p, w, d, y, hf, hb, kind, posts_front=True):
    """An open lean-to over the back of the plot: posts at stage 2, roof at stage 4. High side at the
    front (-y), so the camera looks in. Returns the y of the front eave."""
    for sx in (-1, 1):
        for sy, hh in ((-1, hf), (1, hb)):
            if sy < 0 and not posts_front:
                continue
            p.box((.08, .08, hh), loc=(sx * (w / 2 - .05), y + sy * (d / 2 - .05), hh / 2), colour=C["beam"], bevel=.01)
        if not posts_front:   # a short bracket from the back post carries the front beam
            p.limb((sx * (w / 2 - .05), y + d / 2 - .05, hb * .55), (sx * (w / 2 - .05), y - d / 2 + .05, hf - .04),
                   .035, .03, seg=5, colour=C["beam"])
    p.box((w + .04, .08, .08), loc=(0, y - d / 2 + .05, hf - .04), colour=C["beam"], bevel=.01, wobble=0)
    s0 = p.stage
    p.stage = max(s0, 4)
    pr.lean_to_roof(p, 0, y, w, d, hf, hb, oh=.12, th=.07, kind=kind)
    p.stage = s0
    return y - d / 2


def millstone(p, loc, rot, r=.36, t=.11, furrows=True, eye=True):
    """A dressed millstone: a stone disc (axis = local z) with the harp of dark furrows cut into its +z
    face and an iron-bound eye in the middle."""
    with placed(p, loc, rot):
        p.cyl(r, r, t, seg=14, colour=fd.stone_col, smooth_shade=False, bevel=.015)
        if furrows:
            for k in range(8):   # main furrows: tangent to the eye, the classic "harp" of a dressed stone
                a = k * math.pi / 4
                L = r * .72
                c = Vector((math.cos(a), math.sin(a), 0)) * (r * .56)
                p.box((L, .035, .012), loc=(c.x, c.y, t / 2 + .002), rot=(0, 0, a + math.pi / 2 - .35),
                      colour=C["stone_dark"], wobble=0)
        if eye:
            p.cyl(r * .2, r * .2, t + .02, seg=8, colour=mul(C["stone_dark"], .8), smooth_shade=False)


def bolt(p, x, y, z, L=.5, r=.07, colour=None, yaw=0.0):
    """A bolt of cloth lying along local x: a fat roll with paler end rings."""
    col = colour or C["cloth"]
    d = Vector((math.cos(yaw), math.sin(yaw), 0))
    p.cyl(r, r, L, loc=(x, y, z + r), rot=(0, math.pi / 2, yaw), seg=8,
          colour=lambda co, n, c=col: mul(c, 1.12) if abs(n.dot(d)) > .9 else mix(mul(c, .9), c, .5 + .5 * max(0, n.z)))


def bark_heap(p, x, y, r=.28, seed=0):
    """A heap of oak bark slabs: rough brown pieces leaning together."""
    p.sphere(r, loc=(x, y, 0), scale=(1, .85, .45), ico=2, jitter=.22, seed=seed,
             colour=lambda co, n: mix(C["bark_dark"], C["bark"], .4 + .6 * noise.noise(co * 6 + Vector((seed, 0, 0)))))
    for k in range(3):
        a = k * 2.1 + seed
        p.box((.22, .08, .03), loc=(x + math.cos(a) * r * .6, y + math.sin(a) * r * .5, r * .3),
              rot=(.5, .3, a), colour=C["bark"], bevel=.008)


def loom_small(p, x, y, w=.9, cloth=None, move=0, h=1.0):
    """A compact floor loom (fits under an extension's 1.2 m roof): posts, warp sheet, woven cloth roll at
    the front, heddle frame, a bench, and the beater (reed bar on two swords) tagged `move`. Front = -y.
    Returns the beater's hub (it swings along y)."""
    cc = cloth or C["cloth"]
    for u in (-1, 1):
        for v, hh in ((-.3, .62), (.3, h)):
            p.box((.07, .07, hh), loc=(x + u * w / 2, y + v, hh / 2), colour=C["beam"], bevel=.01)
        p.box((.06, .66, .06), loc=(x + u * w / 2, y, .58), colour=C["beam"], wobble=0)
    p.box((w + .12, .07, .07), loc=(x, y + .3, h), colour=C["beam"], wobble=0)                  # top bar
    p.cyl(.055, .055, w, loc=(x, y + .3, .7), rot=(0, math.pi / 2, 0), seg=8, colour=C["plank_dark"])   # warp beam
    p.cyl(.085, .085, w - .08, loc=(x, y - .3, .55), rot=(0, math.pi / 2, 0), seg=8, colour=cc)          # cloth roll
    ang = math.atan2(.7 - .6, .6)
    p.box((w - .12, .6, .012), loc=(x, y, .65), rot=(ang, 0, 0), colour=C["wool"], wobble=0)            # warp
    p.box((w - .12, .24, .016), loc=(x, y - .18, .62), rot=(ang, 0, 0), colour=cc, wobble=0)             # woven part
    for i in range(3):
        u = (i - 1) * (w / 2 - .14)
        p.box((.012, .62, .016), loc=(x + u, y, .662), rot=(ang, 0, 0), colour=C["sack"], wobble=0)
    p.box((w - .1, .035, .22), loc=(x, y + .12, .84), colour=C["plank"], bevel=.004)                    # heddles
    for u in (-1, 1):   # heddle cords to the top bar
        p.box((.015, .015, .14), loc=(x + u * (w / 2 - .2), y + .12, .99), colour=C["sack_tie"], wobble=0)
    keep, p.move = p.move, move
    for u in (-1, 1):   # beater swords from the side frames, and the heavy reed bar
        p.box((.04, .04, .36), loc=(x + u * (w / 2 - .05), y - .08, .78), colour=C["plank_dark"], wobble=0)
    p.box((w - .04, .07, .07), loc=(x, y - .08, .64), colour=C["plank_dark"], bevel=.008, wobble=0)
    p.move = keep
    p.box((w * .8, .2, .05), loc=(x, y - .62, .34), colour=C["plank"], bevel=.01)                       # bench
    for u in (-1, 1):
        p.box((.05, .16, .32), loc=(x + u * w * .32, y - .62, .16), colour=C["plank_dark"], wobble=0)
    return (x, y - .08, .8)
