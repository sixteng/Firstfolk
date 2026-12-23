"""Profession hats and hand tools that go on the settler's `hat` and `tool` sockets.

hat(p, kind, rng, v):  origin = the settler socket `hat` (head centre + HAT_Z, about ear height), +z up, front -y.
    The inside must be at least parts.settler.HAT_R wide at its band, HAT_LIFT above the origin.
    Every hat carries a player-colour part (band, trim or the whole cap) so the owner reads in a crowd.
tool(p, kind, rng, v): origin = the right-hand grip, handle along +z, the working edge toward -y.
shield(p, kind, rng, v): origin = its inner side, against the wearer's back, the painted face toward +y.
cloak(p, rng, v): origin as the shield's; hangs from a fur collar round the neck.
Raiders belong to nobody: their hat, club and cloak are the only props without a player colour.
"""
import math
from mathutils import Vector
import kit
from kit import C, mix, mul
from parts.settler import HAT_R, HAT_LIFT, mark, since, clean  # noqa: F401 (clean is used by hat assets)

PLAYER = C["p_blue"]   # any player colour; the game tints _PLAYER parts with the owner's colour
SPEAR_BUTT = .33       # spear butt below the grip: just under the hand's height at rest, so it never digs in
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
    elif kind == "soldier":     # iron kettle helmet: round dome, sloping brim, player-colour band and plume
        steel = mix(C["iron_bar"], C["iron_light"], j(.3, .6))
        # sits high and tipped back a little, so the eyes show from the game camera
        p.sphere(HAT_R + .038, loc=(0, .008, .022), scale=(1, 1.04, .84), colour=steel, u=12, vv=8)
        p.cyl(HAT_R + .078, HAT_R + .03, .04, loc=(0, .008, .022), rot=(-.12, 0, 0), seg=16, colour=mul(steel, .8))
        _band(p, HAT_R + .041, .032, .056, seg=14)
        top = .155
        if v % 2 == 0:  # plume: stands up, then falls back
            p.cyl(.026, .02, .03, loc=(0, 0, top), seg=8, colour=C["iron"])
            pts = [((0, 0, top), .024), ((0, .012, top + .08), .044), ((0, .06, top + .125), .05),
                   ((0, .125, top + .1), .042), ((0, .175, top + .02), .012)]
            for (a, ra), (b, rb) in zip(pts, pts[1:]):
                p.limb(a, b, ra, rb, seg=7, colour=PLAYER)
        else:           # brush crest from brow to nape
            n = 6
            arc = [(-1.0 + 2.1 * i / n) for i in range(n + 1)]
            lo = [(-.02, .15 * math.sin(a), .02 + .125 * math.cos(a)) for a in arc]
            hi = [(-.02, .225 * math.sin(a), .02 + .205 * math.cos(a)) for a in arc]
            p.prism(lo + hi[::-1], (.04, 0, 0), PLAYER)
    elif kind == "guard":       # watchman's wool hood: open face, player-colour hem, a soft peak falling back
        wool = mix(C["tunic_green"], C["trousers"], j(.55, .75)) if v % 2 == 0 else mix(C["sack_tie"], C["trousers"], j(.3, .5))
        tail = (.0, .05) if v % 2 == 0 else (.05, -.02)      # the peak hangs down, or sticks out a little
        hc = Vector((0, 0, -HAT_LIFT + .02))     # the head's centre in this frame
        p.sphere(.187, loc=hc + Vector((0, .05, .005)), scale=(1.05, 1, 1.03), colour=wool, u=14, vv=9)
        p.limb(hc + Vector((0, .08, .12)), hc + Vector((0, .22, .1)), .11, .055, seg=8, colour=wool)
        p.limb(hc + Vector((0, .21, .105)), hc + Vector((0, .27 + tail[0], -.03 - tail[1])), .055, .018, seg=7, colour=mul(wool, .88))
        n = 12                                    # hem around the face
        ring = [hc + Vector((.172 * math.sin(i / n * math.tau), -.05, .005 + .172 * math.cos(i / n * math.tau)))
                for i in range(n)]
        for i in range(n):
            p.limb(ring[i], ring[(i + 1) % n], .019, .019, seg=5, colour=PLAYER)
    elif kind == "raider":      # no player colour: a horned leather cap with a fur brim, or a shaggy fur hood
        fur = raider_fur(j(0, 1))
        hc = Vector((0, 0, -HAT_LIFT + .02))     # the head's centre in this frame
        if v % 2 == 0:
            lth = mix(C["boots"], C["soot"], j(.35, .6))
            p.sphere(HAT_R + .03, loc=(0, .008, .005), scale=(1, 1.04, .88), colour=lth, u=12, vv=7)
            p.limb((0, -.155, .02), (0, .0, .155), .02, .02, seg=5, colour=C["iron"])           # iron strap
            n = 11                               # shaggy brim, open over the eyes
            for i in range(n):
                a = i / n * math.tau
                d = Vector((math.sin(a), math.cos(a), 0))
                front = d.y < -.7
                p.limb(d * (HAT_R + .02) + Vector((0, 0, .035)),
                       d * (HAT_R + .065) + Vector((0, 0, .0 if front else -.075 - .02 * (i % 2))),
                       .05, .012, seg=5, colour=mul(fur, .9 + .2 * (i % 2)))
            for sx in (-1, 1):                   # horns: out, then up
                pts = [((sx * .13, 0, .05), .042), ((sx * .215, -.005, .085), .036),
                       ((sx * .262, -.015, .16), .024), ((sx * .258, -.03, .245), .004)]
                for i, ((a, ra), (b, rb)) in enumerate(zip(pts, pts[1:])):
                    p.limb(a, b, ra, rb, seg=6, colour=mix(C["hide"], C["plaster"], .35 + .25 * i))
        else:
            p.sphere(.188, loc=hc + Vector((0, .05, .005)), scale=(1.06, 1, 1.05), colour=fur, u=12, vv=8)
            for ring, (z, rad, k) in enumerate(((.13, .15, 6), (.02, .195, 8), (-.09, .18, 7))):   # hanging tufts
                for i in range(k):
                    a = (i + .5 * (ring % 2)) / k * math.pi * 1.3 - math.pi * .65
                    d = Vector((math.sin(a), math.cos(a), 0))
                    top = hc + Vector((0, .05, z)) + d * (rad - .03)
                    p.limb(top, top + d * .055 + Vector((0, 0, -.085)), .05, .006, seg=5,
                           colour=mul(fur, .82 + .16 * ((i + ring) % 3)))
            for i in range(9):                   # ragged edge round the face
                a = (i / 8 - .5) * math.pi * 1.45
                q = hc + Vector((.165 * math.sin(a), -.06, .01 + .172 * math.cos(a)))
                p.limb(q, q + Vector((.05 * math.sin(a), -.045, .045 * math.cos(a) - .015)), .04, .006, seg=5,
                       colour=mul(fur, 1.25))
            for sx in (-1, 1):                   # the animal's ears
                p.limb(hc + Vector((sx * .105, .0, .15)), hc + Vector((sx * .15, -.01, .265)), .05, .008, seg=5,
                       colour=mul(fur, .85))
    else:
        raise ValueError(kind)


def raider_fur(k):
    """Dark, dirty fur, between brown and grey."""
    return mix(mix(C["boots"], C["soot"], .35), C["stone_dark"], .1 + .22 * k)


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
    elif kind == "spear":   # 1.4 long, gripped low. The head is at -z, like the scythe's blade: tools hang
        # handle-down from the hand, so at rest the spear stands head up with its butt just off the ground.
        butt, tip = SPEAR_BUTT, SPEAR_BUTT - 1.4
        L = .2
        p.limb((0, 0, butt), (0, 0, tip + L), .021, .018, seg=6, colour=wood)
        p.limb((0, 0, butt), (0, 0, butt - .06), .024, .024, seg=6, colour=C["iron"])          # shoe
        p.limb((0, 0, tip + L + .07), (0, 0, tip + L - .03), .03, .024, seg=6, colour=C["iron"])   # socket
        p.limb((0, 0, .07), (0, 0, -.07), .025, .025, seg=6, colour=C["leather"])                 # grip wrap
        steel = mix(C["iron_bar"], C["iron_light"], .75)
        w, m = (.05, .62) if v % 2 == 0 else (.042, .75)      # leaf blade, or a narrower one with lugs
        p.prism([(0, -.014, tip), (-w, -.014, tip + L * m), (-.015, -.014, tip + L), (.015, -.014, tip + L),
                 (w, -.014, tip + L * m)], (0, .028, 0), steel)
        if v % 2:
            p.limb((-.07, 0, tip + L + .03), (.07, 0, tip + L + .03), .013, .013, seg=5, colour=C["iron"])
    elif kind == "club":    # a crooked, knotted club. The head is at -z like the spear's, so both fight with one
        # clip and it is carried head up. It bends toward +x (away from the wearer's head) as it goes up.
        bark = mix(C["bark"], C["beam"], j(.2, .7))
        pts = [((0, 0, .17), .026), ((0, 0, -.1), .03), ((.035, .0, -.25), .05), ((.075, .012, -.38), .078),
               ((.09, .0, -.5), .072)]
        for (a, ra), (b, rb) in zip(pts, pts[1:]):
            p.limb(a, b, ra, rb, seg=8, colour=bark)
        p.sphere(.074, loc=pts[-1][0], scale=(1, 1, .6), colour=mul(bark, .85), u=8, vv=5)
        p.sphere(.034, loc=(0, 0, .17), colour=mul(bark, .85), u=6, vv=4)                         # pommel knot
        p.limb((0, 0, .06), (0, 0, -.07), .036, .036, seg=6, colour=C["leather"])                 # grip wrap
        for a, z, x, rad in ((.6, -.3, .05, .05), (2.7, -.41, .082, .068), (4.6, -.35, .066, .06)):   # knots
            p.sphere(.034, loc=(x + rad * math.cos(a), rad * math.sin(a), z), colour=mul(bark, .8), u=6, vv=4)
        p.limb((.079, .009, -.41), (.087, .004, -.46), .088, .086, seg=8, colour=C["iron"])       # iron band
        if v % 2:       # spikes through the band
            for i in range(5):
                a = i / 5 * math.tau
                d = Vector((math.cos(a), math.sin(a), 0))
                c = Vector((.083, .006, -.435))
                p.limb(c + d * .07, c + d * .12, .02, .003, seg=5, colour=C["iron_light"])
    elif kind == "horn":    # watchman's signal horn, held by the middle: bell forward and up, strap hanging
        bone = mix(C["plaster"], C["hide"], j(.15, .4))
        curl = .03 * (v % 2)                                  # odd variants curl up more
        pts = [((0, .17, -.075), .015), ((0, .09, -.02), .024), ((0, .0, .0), .034), ((0, -.1, -.02), .044),
               ((0, -.19, -.085), .058), ((0, -.24, -.15 - curl), .08)]
        for i, ((a, ra), (b, rb)) in enumerate(zip(pts, pts[1:])):
            p.limb(a, b, ra, rb, seg=8, colour=mix(C["boots"], bone, min(1, .35 + .25 * i)))
        end, d = Vector(pts[-1][0]), (Vector(pts[-1][0]) - Vector(pts[-2][0])).normalized()
        metal = C["copper"] if v % 2 == 0 else C["iron_light"]
        p.limb(end - d * .012, end + d * .012, .086, .088, seg=10, colour=metal)              # bell rim
        p.limb(end + d * .0125, end + d * .014, .066, .066, seg=8, colour=C["soot"])          # the dark mouth
        p.limb((0, .165, -.07), (0, .2, -.1), .02, .024, seg=6, colour=metal)                 # mouthpiece
        lth = C["leather"]
        p.limb((0, .11, -.02), (.0, .05, .13), .011, .011, seg=4, colour=lth)
        p.limb((0, .05, .13), (0, -.05, .14), .011, .011, seg=4, colour=lth)
        p.limb((0, -.05, .14), (0, -.12, .01), .011, .011, seg=4, colour=lth)
    else:
        raise ValueError(kind)


def shield(p, kind, r, v):
    """Shield: origin = the middle of its inner side, against the wearer's back; the painted face toward +y."""
    if kind != "round":
        raise ValueError(kind)
    wood = mix(C["plank"], C["plank_dark"], r.uniform(.3, .8))
    R, back = .2, (-math.pi / 2, 0, 0)      # a cylinder's +z turned to +y
    p.cyl(R - .01, R - .01, .02, loc=(0, .012, 0), rot=back, seg=16, colour=wood)              # inner boards
    p.cyl(R, R, .024, loc=(0, .028, 0), rot=back, seg=16, colour=C["iron"])                    # rim
    p.cyl(R - .022, .07, .03, loc=(0, .052, 0), rot=back, seg=16, colour=PLAYER)               # painted face
    if v % 2:       # two iron straps across the face
        for a in (0, math.pi / 2):
            c, s = math.cos(a + .785), math.sin(a + .785)
            for sg in (-1, 1):
                p.limb((sg * c * .18, .042, sg * s * .18), (sg * c * .06, .07, sg * s * .06), .013, .013, seg=4,
                       colour=C["iron"])
    p.sphere(.052, loc=(0, .06, 0), scale=(1, .8, 1), colour=C["iron_light"], u=10, vv=6)      # boss
    p.limb((-.09, -.006, 0), (.09, -.006, 0), .012, .012, seg=4, colour=C["leather"])          # inner strap


def cloak(p, r, v):
    """Raider's hide cloak: a fur collar round the neck, a ragged hide down the back to the thighs.
    Origin = between the shoulder blades (`back` socket), +y away from the wearer."""
    from parts.raiders import rag_red, sheet
    fur = raider_fur(r.uniform(0, 1))
    hide = mix(mix(C["hide"], C["boots"], r.uniform(.5, .75)), C["stone_dark"], .15)
    ax = Vector((0, -.15, 0))                    # the torso's axis
    jag = [r.uniform(-.035, .035) for _ in range(9)]
    nu = 8

    def f(u, w):
        a = (u - .5) * 2.75
        rad = .185 + .075 * w
        z = .1 - .37 * w
        if w > .99:
            z += jag[round(u * nu)] + (.03 if round(u * nu) % 2 else -.02)
        return ax + Vector((rad * math.sin(a) * 1.12, rad * math.cos(a), z))
    sheet(p, f, nu, 3, lambda co, n: mix(hide, C["soot"], .35 * kit.smooth(-.1, -.3, co.z)), inner=C["soot"], th=.018)
    n = 9                                        # collar: thick fur rolls, closed at the throat
    pts = [ax + Vector((.165 * math.sin(i / n * math.tau), .135 * math.cos(i / n * math.tau),
                        .1 + .012 * math.cos(i / n * math.tau))) for i in range(n)]
    for i in range(n):
        p.limb(pts[i], pts[(i + 1) % n], .056, .05, seg=6, colour=mul(fur, .85 + .2 * (i % 2)))
    for i in range(6):                           # tufts over the shoulders and back
        a = (i / 5 - .5) * 2.9
        d = Vector((math.sin(a), math.cos(a) * .85, 0))
        q = ax + d * .175 + Vector((0, 0, .105))
        p.limb(q, q + d * .055 + Vector((0, 0, -.1)), .05, .006, seg=5, colour=mul(fur, .8 + .2 * (i % 2)))
    if v % 2:                                    # a dark-red patch, the camp's rag colour
        p.box((.12, .012, .1), loc=(.03, .1, -.1), rot=(-.2, 0, .12), colour=rag_red(.3), wobble=W)
    else:                                        # bone toggle at the throat
        p.limb((-.05, -.34, .09), (.05, -.34, .1), .016, .016, seg=5, colour=C["plaster"])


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


def turned_reference(matrix):
    """build.py reference hook for props modelled facing away from the review camera (the spear's head is at -z,
    a shield faces +y): turn them by matrix, stand them on the ground and render."""
    def reference(meta, results, path):
        import os
        import bmesh
        import build
        out = []
        for v, season, bm, socks, s in results:
            b = bm.copy()
            bmesh.ops.rotate(b, cent=(0, 0, 0), matrix=matrix, verts=b.verts[:])
            _lift(b)
            out.append((v, season, b, socks, build.stats(b)))
        build.render_sheet(meta, out, os.path.dirname(path))
    return reference
