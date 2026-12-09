"""Profession hats and hand tools that go on the settler's `hat` and `tool` sockets.

hat(p, kind, rng, v):  origin = the settler socket `hat` (head centre + HAT_Z, about ear height), +z up, front -y.
    The inside must be at least parts.settler.HAT_R wide at its band, HAT_LIFT above the origin.
    Every hat carries a player-colour part (band, trim or the whole cap) so the owner reads in a crowd.
tool(p, kind, rng, v): origin = the right-hand grip, handle along +z, the working edge toward -y.
"""
import math
from mathutils import Vector
import kit
from kit import C, mix, mul
from parts.settler import HAT_R, HAT_LIFT, mark, since, clean  # noqa: F401 (clean is used by hat assets)

PLAYER = C["p_blue"]   # any player colour; the game tints _PLAYER parts with the owner's colour
W = 0.0                # no wobble: hats and tools are small and ride on animated settlers


def _band(p, r, h, z, seg=12):
    p.cyl(r, r, h, loc=(0, 0, z), seg=seg, colour=PLAYER)


def hat(p, kind, r, v):
    """Hat modelled around its band at z = 0, then lifted so nothing hangs below the origin."""
    g = mark(p)
    _hat(p, kind, r, v)
    for x in since(p, g):
        x.co.z += HAT_LIFT


def _hat(p, kind, r, v):
    j = lambda a, b: r.uniform(a, b)
    if kind == "carrier":       # soft cap with a short visor, all player colour
        h = j(.08, .12)
        p.cyl(HAT_R + .012, HAT_R + .02, .05, loc=(0, 0, .02), seg=12, colour=mul(PLAYER, .8))
        p.sphere(HAT_R + .02, loc=(0, .01, .045), scale=(1, 1, h / .12 * .75), colour=PLAYER, u=12, vv=6)
        vl = j(.07, .11)
        p.box((.2, vl, .018), loc=(0, -HAT_R - vl / 2 + .02, .015), rot=(j(-.25, -.1), 0, 0),
              colour=mul(PLAYER, .7), bevel=.006, wobble=W)
        if v % 2:  # a button on top
            p.sphere(.022, loc=(0, .01, .045 + h * .75 + .005), colour=mul(PLAYER, .7), u=6, vv=4)
    elif kind == "woodcutter":  # green felt hat with a pointed crown, brim and a feather
        felt = mix(C["tunic_green"], C["pine_dark"], j(.3, .6))
        p.cyl(HAT_R + .1, HAT_R + .09, .022, loc=(0, 0, .015), seg=14, colour=mul(felt, .85))
        p.cyl(HAT_R + .01, .035, j(.15, .2), loc=(0, .01, .1), rot=(j(.1, .2), 0, 0), seg=10, colour=felt)
        _band(p, HAT_R + .015, .03, .04)
        if v % 2 == 0:
            p.limb((.12, .04, .05), (.17, .12, .2), .014, .004, seg=5, colour=C["au_light"])
    elif kind == "builder":     # leather coif with ear flaps and a player-colour trim
        lth = mix(C["leather"], C["plank_dark"], j(.0, .4))
        p.sphere(HAT_R + .028, loc=(0, .015, .0), scale=(1, 1, j(.75, .9)), colour=lth, u=12, vv=7)
        for sx in (-1, 1):
            p.box((.03, .1, .1), loc=(sx * (HAT_R + .025), .0, -.06), colour=lth, bevel=.01, wobble=W)
        _band(p, HAT_R + .03, .028, .0)
        if v % 2:  # a pencil behind the ear
            p.limb((-.17, -.04, .0), (-.17, .1, -.02), .008, .008, seg=4, colour=C["plank"])
    elif kind == "stonecutter":  # linen headscarf knotted at the back, dusty grey
        lin_ = mix(C["shirt"], C["stone_dark"], j(.35, .55))
        p.sphere(HAT_R + .02, loc=(0, .01, .0), scale=(1, 1.02, .8), colour=lin_, u=12, vv=7)
        p.sphere(.04, loc=(0, HAT_R + .04, -.01), colour=mul(lin_, .9), u=6, vv=4)
        for sx in (-1, 1):
            p.limb((0, HAT_R + .05, -.02), (sx * .05, HAT_R + .1, -.12 - j(0, .03)), .022, .01, seg=5,
                   colour=mul(lin_, .9))
        _band(p, HAT_R + .022, .022, -.01)
    elif kind == "farmer":      # wide straw hat
        b = j(.15, .19)
        p.cyl(HAT_R + b, HAT_R + b - .02, .022, loc=(0, 0, .02), seg=16,
              colour=lambda co, n: mix(C["thatch"], C["thatch_dark"], .3 + .4 * (math.hypot(co.x, co.y) > HAT_R + .08)))
        p.cyl(HAT_R + .01, HAT_R - .025, j(.09, .12), loc=(0, 0, .08), seg=12, colour=C["thatch"])
        _band(p, HAT_R + .008, .028, .045)
    elif kind == "miner":       # hard leather helmet with a lamp
        lth = mix(C["leather"], C["boots"], j(.3, .6))
        p.sphere(HAT_R + .03, loc=(0, 0, -.01), scale=(1, 1.05, .85), colour=lth, u=12, vv=7)
        p.cyl(HAT_R + .055, HAT_R + .05, .02, loc=(0, 0, j(-.03, -.01)), seg=12, colour=mul(lth, .85))
        _band(p, HAT_R + .033, .025, .01)
        p.box((.07, .05, .07), loc=(0, -HAT_R - .045, .05), colour=C["iron"], bevel=.01, wobble=W)
        p.emit = True
        p.cyl(.026, .026, .012, loc=(0, -HAT_R - .074, .05), rot=(math.pi / 2, 0, 0), seg=8, colour=C["window_lit"])
        p.emit = False
    elif kind == "baker":       # tall puffy cloth cap
        cloth = mix(C["plaster"], C["shirt"], j(.0, .3))
        p.cyl(HAT_R + .012, HAT_R + .02, .05, loc=(0, 0, .02), seg=12, colour=PLAYER)
        p.sphere(HAT_R + .04, loc=(0, .0, .11), scale=(1, 1, j(.8, 1.0)), colour=cloth, u=12, vv=7)
        p.sphere(.06, loc=(j(-.05, .05), -.03, .2), colour=cloth, u=8, vv=5)
    else:
        raise ValueError(kind)


def tool(p, kind, r, v):
    j = lambda a, b: r.uniform(a, b)
    wood = mix(C["plank"], C["plank_dark"], j(.3, .8))
    if kind == "axe":
        L = j(.55, .62)
        p.limb((0, 0, -.08), (0, 0, L), .02, .018, seg=6, colour=wood)
        p.box((.035, .1, .09), loc=(0, .0, L - .04), colour=C["iron"], bevel=.008, wobble=W)
        # blade: wide edge toward -y
        p.prism([(-.018, -.04, L - .09), (-.018, -.04, L + .01), (-.018, -.19, L + .06 + .02 * (v % 2)),
                 (-.018, -.19, L - .17 - .02 * (v % 2))], (.036, 0, 0), mix(C["iron"], C["iron_light"], .5))
    elif kind == "hammer":
        L = j(.3, .34)
        p.limb((0, 0, -.06), (0, 0, L), .018, .016, seg=6, colour=wood)
        if v % 2 == 0:  # iron hammer
            p.box((.05, .17, .055), loc=(0, -.01, L), colour=C["iron"], bevel=.008, wobble=W)
        else:           # wooden mallet
            p.cyl(.05, .05, .16, loc=(0, -.01, L), rot=(math.pi / 2, 0, 0), seg=8, colour=mul(wood, .9))
    elif kind == "pick":
        L = j(.6, .66)
        p.limb((0, 0, -.08), (0, 0, L), .02, .018, seg=6, colour=wood)
        p.box((.04, .05, .06), loc=(0, 0, L), colour=C["iron"], bevel=.008, wobble=W)
        for sy, ln in ((-1, j(.2, .24)), (1, j(.14, .2))):
            p.limb((0, sy * .02, L), (0, sy * ln, L - .07), .022, .005, seg=5, colour=C["iron"])
    elif kind == "saw":     # frame saw: wooden bow on the back (+y), the blade's teeth toward -y
        L = j(.55, .62)
        p.limb((0, .0, -.08), (0, .0, .06), .022, .022, seg=6, colour=wood)                 # grip
        p.limb((0, .0, .06), (0, .12, .08), .016, .016, seg=5, colour=wood)                 # cheek
        p.limb((0, .12, .08), (0, .12, L + .02), .016, .016, seg=5, colour=wood)            # back
        p.limb((0, .12, L + .02), (0, -.0, L), .016, .016, seg=5, colour=wood)              # cheek
        p.box((.006, .05, L - .02), loc=(0, -.0, (L + .06) / 2), colour=mix(C["iron"], C["iron_light"], .6), wobble=W)
        if v % 2:   # tensioning cord
            p.limb((0, .06, .1), (0, .06, L - .02), .005, .005, seg=4, colour=C["sack_tie"])
    elif kind == "scythe":  # snath along +z, the blade at the top end sweeping toward -y
        L = j(.85, .95)
        p.limb((0, 0, -.08), (0, 0, L), .018, .016, seg=6, colour=wood)
        p.limb((0, 0, .32), (-.1, 0, .34), .014, .014, seg=5, colour=wood)                  # second grip
        # blade: a flat curved plate in the y-z plane, wide at the heel, tapering to the tip
        top, bot = [], []
        for i in range(7):
            t = i / 6
            z = L - .02 - .06 * math.sin(t * math.pi) + .07 * t * t
            w = .07 * (1 - .85 * t) + .006
            top.append((-.008, -t * .5, z))
            bot.append((-.008, -t * .5, z - w))
        p.prism(top + bot[::-1], (.016, 0, 0), mix(C["iron"], C["iron_light"], .55))
    else:
        raise ValueError(kind)


def side_reference(meta, results, path):
    """build.py reference hook for tools: turn them a quarter so the camera sees the edge in profile
    (tools are modelled edge toward -y, which is straight at the review camera)."""
    import os, math
    import bmesh
    from mathutils import Matrix
    import build
    turned = []
    for v, season, bm, socks, s in results:
        b = bm.copy()
        bmesh.ops.rotate(b, cent=(0, 0, 0), matrix=Matrix.Rotation(-math.pi / 2, 3, 'Z'), verts=b.verts[:])
        xs = [x.co.x for x in b.verts]
        bmesh.ops.translate(b, vec=(-(min(xs) + max(xs)) / 2, 0, 0), verts=b.verts[:])   # centre in its cell
        turned.append((v, season, b, socks, build.stats(b)))
    build.render_sheet(meta, turned, os.path.dirname(path))
