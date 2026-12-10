"""Batch 8 (worker Y): civic pieces for the Charter (crown office) and its tier pennants.

Dressed ashlar walls (the only squared, mortared stone in the base set), carved bargeboards, an open
bell turret with a wind-facing flag, a lectern, a notice board with pinned parchments, a sundial and
the charter pennant. Kit metres, x right, y back, z up, front = -y. Callers set p.stage.
"""
import math
import kit
from kit import C, mix, mul

# dressed stone: lighter and warmer than the rubble/fieldstone of the other buildings, still weathered
ASHLAR = (mix(C["stone"], C["plaster"], .38), mix(C["stone"], C["plaster"], .62), mix(C["stone"], C["sand"], .45))
MORTAR = mix(C["stone_dark"], C["plaster_shade"], .35)
# the wax seal: a deep red that is not a player colour and not the brick (goods) hue
SEAL = mix(C["roof_tile_dark"], C["meat"], .65)   # TODO(director): a palette "seal" red?
PARCHMENT = mix(C["plaster"], C["sack"], .35)


def ashlar_walls(p, rng, w, d, h, z0, cx=0.0, cy=0.0, course=.2, gaps=(), proud=.035):
    """A mortar core with squared blocks laid in staggered courses on all four faces, so the coursing
    reads from the game camera. gaps: (face, u0, u1, z_lo, z_hi) openings where no blocks go; face is
    'front' | 'back' | 'left' | 'right', u along the face (x for front/back, y for left/right).
    The core goes up at p.stage, the blocks at the same stage (ground floor = frame stage)."""
    p.box((w - .04, d - .04, h), loc=(cx, cy, z0 + h / 2), colour=MORTAR, wobble=0)
    n = max(1, int(round(h / course)))
    ch = h / n
    faces = (("front", w, cy - d / 2), ("back", w, cy + d / 2), ("left", d, cx - w / 2), ("right", d, cx + w / 2))
    for fi, (face, L, pos) in enumerate(faces):
        for k in range(n):
            zc = z0 + (k + .5) * ch
            u = -L / 2 - (ch * .9 if (k + fi) % 2 else 0)
            while u < L / 2 - .02:
                bl = rng.uniform(.4, .62)
                u0, u1 = max(u, -L / 2), min(u + bl, L / 2)
                u = u + bl
                if u1 - u0 < .08:
                    continue
                if any(g[0] == face and u1 > g[1] and u0 < g[2] and zc + ch / 2 > g[3] and zc - ch / 2 < g[4]
                       for g in gaps):
                    continue
                c = mul(ASHLAR[rng.randrange(3)], rng.uniform(.9, 1.04))
                uc, ul = (u0 + u1) / 2, (u1 - u0) - .03
                if face in ("front", "back"):
                    s = -1 if face == "front" else 1
                    p.box((ul, proud * 2, ch - .03), loc=(cx + uc, pos, zc), colour=c, wobble=0)
                else:
                    s = -1 if face == "left" else 1
                    p.box((proud * 2, ul, ch - .03), loc=(pos, cy + uc, zc), colour=c, wobble=0)
    # a plain string course on top (the floor line under the timber storey)
    p.box((w + .1, d + .1, .07), loc=(cx, cy, z0 + h + .02), colour=ASHLAR[1], wobble=0)


def bargeboards(p, w, d, rise, z_eave, cx=0.0, cy=0.0, oh=.28, colour=None):
    """Carved bargeboards along both rakes of both gable ends (ridge along x), with a hanging finial
    at the apex and little scallop teeth along the lower edge."""
    col = colour or mul(C["beam"], 1.05)
    ang = math.atan2(rise, d / 2)
    half = d / 2 + oh * .8
    L = half / math.cos(ang)
    for sx in (-1, 1):
        x = cx + sx * (w / 2 + oh * .75)
        for sy in (-1, 1):
            ym = cy + sy * half / 2
            zm = z_eave + rise - half / 2 * math.tan(ang) + .02
            p.box((.04, L, .1), loc=(x, ym, zm), rot=(-sy * ang, 0, 0), colour=col, wobble=0)
            for i in range(3):   # scallops
                t = (i + .8) / 4
                p.box((.035, .08, .08), loc=(x, cy + sy * half * t, z_eave + rise - half * t * math.tan(ang) - .06),
                      rot=(-sy * ang + math.pi / 4, 0, 0), colour=mul(col, .9), wobble=0)
        p.box((.05, .07, .32), loc=(x, cy, z_eave + rise - .1), colour=col, wobble=0)          # finial
        p.cyl(.05, .0, .1, loc=(x, cy, z_eave + rise - .3), rot=(math.pi, 0, 0), seg=4, colour=col, smooth_shade=False)


def bell_turret(a, z_ridge, kind="square", h=.55, s=.46, roof=None):
    """An open bell turret straddling the ridge at the model origin (x = y = 0), with a bell inside and a
    player-colour flag on top that faces the wind (_MOVE 1, hub_0 on the vertical axis through the
    origin, effects hub_0 = windward). kind: 'square' (four posts, pyramid cap) or 'octagon' (round
    lantern of posts, conical cap)."""
    p = a.p
    roof = roof or C["roof_tile_dark"]
    s0 = p.stage
    p.stage = s0
    p.box((s + .06, s + .06, .34), loc=(0, 0, z_ridge - .05), colour=C["plank_dark"], wobble=0)
    zb = z_ridge + .12
    p.box((s + .12, s + .12, .05), loc=(0, 0, zb), colour=C["beam"], wobble=0)
    if kind == "square":
        for sx in (-1, 1):
            for sy in (-1, 1):
                p.box((.06, .06, h), loc=(sx * s / 2, sy * s / 2, zb + h / 2), colour=C["beam"], wobble=0)
        for sy in (-1, 1):   # little rails
            p.box((s, .03, .04), loc=(0, sy * s / 2, zb + .16), colour=C["beam"], wobble=0)
    else:
        for i in range(6):
            t = i / 6 * math.tau + math.pi / 6
            p.box((.055, .055, h), loc=(math.cos(t) * s * .55, math.sin(t) * s * .55, zb + h / 2), colour=C["beam"],
                  wobble=0)
    zt = zb + h
    p.box((s + .1, s + .1, .05), loc=(0, 0, zt), colour=C["beam"], wobble=0)
    # bell
    p.cyl(.13, .07, .2, loc=(0, 0, zt - .17), seg=8, colour=C["copper_dark"])
    p.cyl(.075, .05, .05, loc=(0, 0, zt - .05), seg=6, colour=C["copper"])
    p.stage = s0 + .2
    rh = .5 if kind == "square" else .55
    if kind == "square":
        p.cyl(s * .86, 0, rh, loc=(0, 0, zt + .02 + rh / 2), rot=(0, 0, math.pi / 4), seg=4, colour=roof,
              smooth_shade=False)
    else:
        p.cyl(s * .7, 0, rh, loc=(0, 0, zt + .02 + rh / 2), seg=8, colour=roof, smooth_shade=False)
    zf = zt + rh
    p.cyl(.02, .016, .62, loc=(0, 0, zf + .26), seg=4, colour=C["plank_dark"])
    p.sphere(.04, loc=(0, 0, zf + .58), u=6, vv=4, colour=C["copper"])
    # the flag (moves: faces the wind)
    keep_m, p.move = p.move, 1
    keep, p.player = p.player, True
    p.box((.4, .025, .22), loc=(.21, 0, zf + .44), colour=C["p_blue"], wobble=0)
    p.prism([(.41, -.0125, zf + .55), (.58, -.0125, zf + .44), (.41, -.0125, zf + .33)], (0, .025, 0), C["p_blue"])
    p.player = keep
    p.move = keep_m
    a.socket("hub_0", (0, 0, zf + .44), yaw=0.0)
    p.stage = s0
    return zf + .6


def hanging_banner(p, x, y, z_top, w=.42, h=1.05, colour=None, emblem=True):
    """A big player-colour banner hanging flat against a front wall (y = wall face) from an iron rod,
    with a swallowtail and a painted seal emblem."""
    colour = colour or C["p_blue"]
    p.box((w + .14, .05, .04), loc=(x, y - .05, z_top), colour=C["iron"], wobble=0)
    for sx in (-1, 1):
        p.sphere(.03, loc=(x + sx * (w / 2 + .08), y - .05, z_top), u=5, vv=3, colour=C["iron"])
    keep, p.player = p.player, True
    p.box((w, .03, h - .16), loc=(x, y - .06, z_top - (h - .16) / 2 - .02), colour=colour, wobble=0)
    zb = z_top - h + .14
    for sx in (-1, 1):
        p.prism([(x + sx * w / 2, y - .075, zb), (x + sx * w * .02, y - .075, zb),
                 (x + sx * w * .36, y - .075, zb - .2)], (0, .03, 0), mul(colour, .9))
    p.player = keep
    # a trim band near the top in a darker shade (still player colour)
    keep, p.player = p.player, True
    p.box((w + .01, .035, .06), loc=(x, y - .07, z_top - .12), colour=mul(colour, .7), wobble=0)
    p.player = keep
    if emblem:
        zc = z_top - h * .45
        p.cyl(.12, .12, .02, loc=(x, y - .085, zc), rot=(math.pi / 2, 0, 0), seg=10, colour=PARCHMENT)
        p.cyl(.07, .07, .025, loc=(x, y - .095, zc), rot=(math.pi / 2, 0, 0), seg=8, colour=SEAL)


def bargeboards_y(p, w, rise, z_eave, ys, oh=.22, colour=None):
    """Carved bargeboards on gable ends that face front/back (ridge along y): along both rakes at each
    y in ys, with scallop teeth and a hanging finial at the apex."""
    col = colour or mul(C["beam"], 1.05)
    ang = math.atan2(rise, w / 2)
    half = w / 2 + oh * .8
    L = half / math.cos(ang)
    for y in ys:
        for sx in (-1, 1):
            xm = sx * half / 2
            zm = z_eave + rise - half / 2 * math.tan(ang) + .03
            p.box((L, .04, .1), loc=(xm, y, zm), rot=(0, sx * ang, 0), colour=col, wobble=0)
            for i in range(3):   # scallops
                t = (i + .8) / 4
                p.box((.08, .035, .08), loc=(sx * half * t, y, z_eave + rise - half * t * math.tan(ang) - .05),
                      rot=(0, sx * ang + math.pi / 4, 0), colour=mul(col, .9), wobble=0)
        p.box((.07, .05, .32), loc=(0, y, z_eave + rise - .1), colour=col, wobble=0)           # finial
        p.cyl(.05, .0, .1, loc=(0, y, z_eave + rise - .3), rot=(math.pi, 0, 0), seg=4, colour=col, smooth_shade=False)


def seal_medallion(p, x, y, z, r=.17):
    """A big painted wax seal on a round board, hung on a front gable (faces -y)."""
    p.cyl(r + .04, r + .04, .03, loc=(x, y, z), rot=(math.pi / 2, 0, 0), seg=12, colour=C["beam"])
    p.cyl(r, r, .03, loc=(x, y - .015, z), rot=(math.pi / 2, 0, 0), seg=12, colour=SEAL)
    p.cyl(r * .55, r * .55, .02, loc=(x, y - .035, z), rot=(math.pi / 2, 0, 0), seg=8, colour=mul(SEAL, .72))
    for sx in (-1, 1):   # ribbon tails
        p.box((.06, .02, .22), loc=(x + sx * .08, y - .02, z - r - .07), rot=(0, sx * .3, 0), colour=SEAL, wobble=0)


def crest_board(p, x, y, z, w=.5, h=.42):
    """The crest over the door: a shield-shaped board with a big painted wax seal and ribbon tails."""
    p.box((w + .08, .05, h + .06), loc=(x, y - .02, z), colour=C["beam"], wobble=0)
    p.box((w, .05, h), loc=(x, y - .04, z), colour=PARCHMENT, wobble=0)
    p.prism([(x - w / 2, y - .065, z - h / 2), (x + w / 2, y - .065, z - h / 2), (x, y - .065, z - h / 2 - .14)],
            (0, .05, 0), PARCHMENT)
    p.cyl(.14, .14, .03, loc=(x, y - .08, z - .03), rot=(math.pi / 2, 0, 0), seg=10, colour=SEAL)
    p.cyl(.08, .08, .02, loc=(x, y - .1, z - .03), rot=(math.pi / 2, 0, 0), seg=8, colour=mul(SEAL, .75))
    for sx in (-1, 1):   # ribbon tails under the seal
        p.box((.05, .02, .2), loc=(x + sx * .06, y - .09, z - .22), rot=(0, sx * .3, 0), colour=SEAL, wobble=0)


def lectern(p, x, y, z, yaw=0.0):
    """A clerk's standing desk: a post on a foot with a sloped top and an open ledger."""
    c, s = math.cos(yaw), math.sin(yaw)
    p.box((.3, .26, .05), loc=(x, y, z + .025), rot=(0, 0, yaw), colour=C["plank_dark"], wobble=0)
    p.box((.08, .08, .62), loc=(x, y, z + .33), rot=(0, 0, yaw), colour=C["beam"], wobble=0)
    p.box((.42, .3, .05), loc=(x, y, z + .67), rot=(-.45, 0, yaw), colour=C["plank"], bevel=.006, wobble=0)
    # open ledger + ink pot (on the side towards the front, -y local)
    p.box((.3, .2, .02), loc=(x, y, z + .7), rot=(-.45, 0, yaw), colour=PARCHMENT, wobble=0)
    p.box((.012, .2, .025), loc=(x, y, z + .705), rot=(-.45, 0, yaw), colour=C["leather"], wobble=0)
    p.cyl(.03, .025, .05, loc=(x + .17 * c, y + .17 * s, z + .64), seg=6, colour=C["soot"])


def notice_board(p, rng, x, y, yaw=0.0, n=5):
    """A notice board on two posts with a little roof and pinned parchments (all facing -y local)."""
    def at(u, v, zz):
        c, s = math.cos(yaw), math.sin(yaw)
        return (x + u * c - v * s, y + u * s + v * c, zz)
    for u in (-.34, .34):
        p.box((.07, .07, 1.25), loc=at(u, 0, .62), rot=(0, 0, yaw), colour=C["beam"], wobble=0)
    p.box((.72, .05, .48), loc=at(0, 0, .9), rot=(0, 0, yaw), colour=C["plank_dark"], wobble=0)
    p.box((.86, .3, .04), loc=at(0, .02, 1.25), rot=(.25, 0, yaw), colour=C["plank"], wobble=0)
    for i in range(n):
        u = -.26 + (i % 3) * .26 + rng.uniform(-.03, .03)
        zz = .78 + (i // 3) * .22 + rng.uniform(-.02, .02)
        p.box((.15, .02, .17), loc=at(u, -.035, zz), rot=(0, rng.uniform(-.15, .15), yaw),
              colour=mul(PARCHMENT, rng.uniform(.92, 1.05)), wobble=0)
        if i == 1:
            p.cyl(.025, .025, .02, loc=at(u, -.05, zz - .05), rot=(math.pi / 2, 0, yaw), seg=6, colour=SEAL)


def sundial(p, x, y):
    """A sundial on a stone pillar: the crown keeps the hours."""
    p.box((.24, .24, .08), loc=(x, y, .04), colour=ASHLAR[0], wobble=0)
    p.cyl(.08, .07, .62, loc=(x, y, .38), seg=6, colour=ASHLAR[1], smooth_shade=False)
    p.cyl(.17, .17, .04, loc=(x, y, .71), seg=10, colour=ASHLAR[2], smooth_shade=False)
    p.prism([(x, y - .12, .73), (x, y + .1, .73), (x, y + .1, .88)], (.015, 0, 0), C["copper_dark"])


def tier_holder(p, x, y):
    """An empty stone socket block in which a tier pennant is planted (the prop stands on its top)."""
    p.box((.16, .16, .1), loc=(x, y, .05), colour=ASHLAR[0], wobble=0)
    p.cyl(.03, .03, .02, loc=(x, y, .1), seg=6, colour=C["soot"])


def pennant_prop(a, swallow=False, h=1.0):
    """The charter pennant: a slim pole (it stands in the charter's stone tier holder) with a player-colour pennant near the top.
    The pennant (and its rings) face the wind: _MOVE 1 about hub_0 on the pole axis (the origin)."""
    p = a.p
    p.cyl(.025, .02, h, loc=(0, 0, h / 2), seg=6, colour=C["plank_dark"])
    p.cyl(.035, .0, .08, loc=(0, 0, h + .08), seg=4, colour=C["copper"], smooth_shade=False)
    keep_m, p.move = p.move, 1
    keep, p.player = p.player, True
    zt, fh, fl = h - .04, .26, .5
    if swallow:
        p.prism([(.02, -.012, zt), (fl, -.012, zt), (fl * .72, -.012, zt - fh / 2), (fl, -.012, zt - fh),
                 (.02, -.012, zt - fh)], (0, .024, 0), C["p_blue"])
    else:
        p.prism([(.02, -.012, zt), (fl, -.012, zt - fh * .45), (.02, -.012, zt - fh)], (0, .024, 0), C["p_blue"])
    p.player = keep
    for z in (zt - .01, zt - fh + .01):   # rings around the pole
        p.cyl(.035, .035, .025, loc=(0, 0, z), seg=6, colour=C["iron"])
    p.move = keep_m
    a.socket("hub_0", (0, 0, zt - fh / 2), yaw=0.0)
