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
    elif kind == "baker":       # pleated white toque, a little wider at the top, about head width
        cloth = mix(C["plaster"], C["shirt"], j(.0, .25))
        h = j(.15, .18)
        _band(p, HAT_R + .012, .04, .02)
        p.cyl(HAT_R + .01, HAT_R + .035, h, loc=(0, 0, .04 + h / 2), seg=16, colour=cloth)
        for i in range(8):     # pleats: soft ridges round the crown
            a = (i + .5) / 8 * math.tau
            c, s = math.cos(a), math.sin(a)
            p.limb((c * (HAT_R + .008), s * (HAT_R + .008), .05), (c * (HAT_R + .03), s * (HAT_R + .03), .03 + h),
                   .008, .01, seg=4, colour=mul(cloth, .94))
        # puffed top, flopping a little to one side on odd variants
        tilt = .1 if v % 2 else .0
        p.sphere(HAT_R + .055, loc=(tilt * .2, 0, .04 + h), scale=(1, 1, .45), rot=(0, tilt, 0), colour=cloth,
                 u=14, vv=6)
    elif kind == "miller":      # soft flour-dusted beret flopping over one ear
        cloth = mix(C["flour"], C["sack"], j(.25, .5))
        _band(p, HAT_R + .01, .03, .015)
        side = 1 if v % 2 else -1
        p.sphere(HAT_R + .06, loc=(side * .03, .01, .055), scale=(1, .95, .32), rot=(0, side * .28, 0),
                 colour=lambda co, n: mix(cloth, C["flour"], .5 * (co.z > .07)), u=14, vv=6)
        p.sphere(.025, loc=(side * .02, .01, .105), colour=mul(cloth, .85), u=6, vv=4)   # stalk on top
    elif kind == "brewer":      # knitted cap in copper brown, ribbed turn-up, a pompom or a slouch
        wool = mix(C["copper"], C["copper_dark"], j(.2, .6))
        p.cyl(HAT_R + .022, HAT_R + .022, .055, loc=(0, 0, .015), seg=16, colour=mul(wool, .82))   # turn-up
        _band(p, HAT_R + .024, .014, .04)
        p.sphere(HAT_R + .015, loc=(0, .0, .04), scale=(1, 1, j(.85, 1.0)), colour=wool, u=12, vv=7)
        if v % 2 == 0:  # pompom
            p.sphere(.045, loc=(0, 0, .04 + (HAT_R + .015) * .9 + .02), colour=mix(wool, C["wool"], .35), u=8, vv=5)
        else:           # slouching tip toward the back
            p.limb((0, .03, .13), (0, .14, .1), .06, .03, seg=8, colour=wool)
    elif kind == "smith":       # short dark leather cap with a turned-up rim
        lth = mix(C["leather"], C["boots"], j(.45, .75))
        p.sphere(HAT_R + .02, loc=(0, .0, .0), scale=(1, 1.04, .62), colour=lth, u=12, vv=7)
        p.cyl(HAT_R + .035, HAT_R + .03, .03, loc=(0, 0, .005), seg=14, colour=mul(lth, .8))
        _band(p, HAT_R + .022, .022, .03)
        if v % 2:  # soot smudge stripe over the crown
            p.limb((-.06, -.08, .075), (.05, .07, .075), .02, .02, seg=5, colour=C["soot"])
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
    elif kind == "hammer":      # chunky head (about 1.5x the first version) so it reads in the hand
        L = j(.32, .36)
        p.limb((0, 0, -.06), (0, 0, L), .02, .018, seg=6, colour=wood)
        if v % 2 == 0:  # iron hammer with a darker striking face
            p.box((.075, .25, .08), loc=(0, -.015, L), colour=C["iron"], bevel=.01, wobble=W)
            p.box((.08, .03, .085), loc=(0, -.14, L), colour=mul(C["iron"], .75), bevel=.008, wobble=W)
        else:           # wooden mallet with iron hoops
            p.cyl(.075, .075, .24, loc=(0, -.015, L), rot=(math.pi / 2, 0, 0), seg=10, colour=mul(wood, .9))
            for yy in (-.11, .08):
                p.cyl(.079, .079, .025, loc=(0, yy, L), rot=(math.pi / 2, 0, 0), seg=10, colour=C["iron"])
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
    elif kind == "scythe":  # snath through the grip, the blade at the far end BELOW the grip (-z), edge toward -y
        # Drawn blade-at-+z, then turned half a turn about y: the blade ends up at the far end BELOW the grip
        # (-z), still facing -y. Tools hang handle-down from the hand at rest, so the settler now carries the
        # scythe blade-up over the shoulder (the classic silhouette) instead of burying it in the ground,
        # and in a swing the blade sweeps low like mowing.
        g = mark(p)
        L = j(.62, .68)
        p.limb((0, 0, -.2), (0, 0, L + .02), .02, .018, seg=6, colour=wood)
        p.limb((0, 0, -.12), (-.12, 0, -.1), .016, .016, seg=5, colour=wood)                # second grip
        p.cyl(.026, .026, .05, loc=(0, 0, L - .01), seg=6, colour=C["iron"])                 # ferrule
        # blade: a plate lying ACROSS the snath (its face along the handle axis), so with the snath upright
        # the camera sees its face, not its edge. Wide at the heel, curving in plan to a point.
        # A raised spine on the back edge keeps it readable from the side too.
        steel = mix(C["iron"], C["iron_light"], .6)
        n = 8
        edge, back = [], []
        for i in range(n + 1):
            t = i / n
            y = -.02 - t * .58
            x = .2 * t * t + .02 * (v % 2) * t       # curve in plan view, bending to the left
            w = .11 * (1 - .9 * t) + .008           # blade width, measured toward +x/+y (the back)
            edge.append((x - w * .35, y - w * .2, L))
            back.append((x + w * .65, y + w * .2, L))
        p.prism(edge + back[::-1], (0, 0, .022), steel)
        p.prism([(bx - .012, by, L) for bx, by, _ in back[:-1]] + [(bx + .012, by, L) for bx, by, _ in back[-2::-1]],
                (0, 0, .045), mix(C["iron"], C["iron_light"], .2))                            # spine
        for x in since(p, g):
            x.co.x, x.co.z = -x.co.x, -x.co.z
    elif kind == "spade":   # spade, about 0.6 long: T grip at the hand end, flat blade at the top, face toward -y
        L = j(.42, .45)
        p.limb((0, 0, -.1), (0, 0, L), .02, .019, seg=6, colour=wood)
        p.limb((-.07, 0, -.1), (.07, 0, -.1), .018, .018, seg=5, colour=wood)                 # T grip
        blade = C["iron"] if v % 2 == 0 else mul(wood, .95)
        p.cyl(.03, .034, .07, loc=(0, 0, L), seg=6, colour=C["iron"])                         # socket
        p.prism([(-.1, 0, L + .02), (.1, 0, L + .02), (.09, 0, L + .15), (0, 0, L + .18), (-.09, 0, L + .15)],
                (0, .028, 0), blade)
        if v % 2:  # wooden spade shod with an iron edge
            p.prism([(-.095, -.002, L + .13), (.095, -.002, L + .13), (0, -.002, L + .19)], (0, .032, 0), C["iron"])
    elif kind == "rake":    # rake, about 0.8 long; the head lies across the handle, teeth toward -y
        L = j(.74, .78)
        p.limb((0, 0, -.08), (0, 0, L), .02, .018, seg=6, colour=wood)
        if v % 2 == 0:  # wooden toothed rake
            p.box((.4, .045, .045), loc=(0, 0, L), colour=mul(wood, .9), bevel=.008, wobble=W)
            for i in range(7):
                x = -.17 + i * .34 / 6
                p.limb((x, -.01, L), (x, -.11, L - .02), .013, .009, seg=4, colour=C["log_end"])
        else:           # salt pusher: a flat board on edge
            p.box((.42, .03, .11), loc=(0, -.02, L), colour=mix(wood, C["salt"], .25), bevel=.01, wobble=W)
            p.limb((0, 0, L - .15), (.12, 0, L - .02), .012, .012, seg=4, colour=wood)   # brace
    elif kind == "paddle":  # brewer's mash paddle (even variants) or a peel (odd), about 0.8 long, face -y
        L = j(.57, .6)
        p.limb((0, 0, -.08), (0, 0, L), .02, .018, seg=6, colour=wood)
        pale = mix(C["plank"], C["log_end"], .5)
        if v % 2 == 0:  # mash paddle: narrow blade with two slots darkened in
            p.prism([(-.065, 0, L - .03), (.065, 0, L - .03), (.07, 0, L + .17), (0, 0, L + .21), (-.07, 0, L + .17)],
                    (0, .026, 0), pale)
            for zz in (L + .04, L + .11):
                p.box((.07, .03, .025), loc=(0, .013, zz), colour=mul(wood, .55), wobble=W)
        else:           # peel: a broad square board
            p.prism([(-.04, 0, L - .02), (.04, 0, L - .02), (.13, 0, L + .05), (.13, 0, L + .2), (-.13, 0, L + .2),
                     (-.13, 0, L + .05)], (0, .022, 0), pale)
    elif kind == "tongs":   # smith's tongs: two iron arms crossing at a rivet, jaws toward -y at the top
        L = j(.46, .52)
        iron = C["iron"]
        for sx in (-1, 1):
            p.limb((sx * .022, 0, -.06), (-sx * .008, 0, L * .7), .02, .017, seg=5, colour=iron)          # reins
            p.limb((-sx * .008, 0, L * .7), (-sx * .03, -.03, L), .02, .016, seg=5, colour=iron)          # jaw
            p.limb((-sx * .03, -.03, L), (-sx * .025, -.1, L + .02), .018, .016, seg=5, colour=iron)      # bit
        p.cyl(.03, .03, .06, loc=(0, 0, L * .7), rot=(0, math.pi / 2, 0), seg=8, colour=C["iron_light"])    # rivet
        if v % 2:  # gripping a bar of iron
            p.box((.03, .16, .03), loc=(0, -.12, L + .01), colour=C["iron_bar"], bevel=.006, wobble=W)
    else:
        raise ValueError(kind)


def _lift(b):
    """Stand a tool on the ground for its picture: some hang below their grip origin (the scythe's blade,
    T grips), which the ground would hide."""
    import bmesh
    lo = min(x.co.z for x in b.verts)
    bmesh.ops.translate(b, vec=(0, 0, -lo), verts=b.verts[:])


def side_reference(meta, results, path):
    """build.py reference hook for tools: turn them a quarter so the camera sees the edge in profile
    (tools are modelled edge toward -y, which is straight at the review camera), standing on the ground."""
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
        _lift(b)
        turned.append((v, season, b, socks, build.stats(b)))
    build.render_sheet(meta, turned, os.path.dirname(path))


def front_reference(meta, results, path):
    """build.py reference hook for tools whose working face is the point (spade, rake, paddle):
    seen face-on, standing on the ground."""
    import os
    import build
    out = []
    for v, season, bm, socks, s in results:
        b = bm.copy()
        _lift(b)
        out.append((v, season, b, socks, build.stats(b)))
    build.render_sheet(meta, out, os.path.dirname(path))
