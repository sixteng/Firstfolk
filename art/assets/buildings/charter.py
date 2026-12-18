"""The Charter: the crown office where the settlement earns its rights, tier by tier.

Silhouette: the most "official" building in a timber village, smaller than the HQ longhall but finer
than anything else. Unlike the houses and the HQ (long side to the camera) it turns its steep GABLE to
the front, like a town hall: a dressed-ashlar ground floor (the only squared, mortared stone in the base
set) on a raised plinth, a jettied timber upper floor and gable with carved bargeboards, and an open
bell turret on the ridge flying the player's flag. In front: a short flight of steps up to a stone terrace
under a little pedimented portico, a double door with a crest board and a big painted wax seal, a big
hanging player-colour banner, a clerk's lectern (work_0) and a notice board with pinned parchments.

Delivery side (+x gable): a goods hatch under a small canopy, a beam balance, six flagstone pads where
returned goods pile up (out_0..out_5; the renderer draws doorstep piles at out_<n>). Back: an outside
stone chimney stack, a back door, firewood. Left gable: a sundial. Tier pennants: three stone holders
along the front with sockets tier_0..tier_2 (the renderer plants a `charter-pennant` per finished tier).

Life: the turret flag faces the wind (hub_0 windward), the door lantern flickers (glow_0), the windows
light up, thin hearth smoke from the chimney (smoke_0). Front = -y. Model origin = turret axis.
"""
import math
import kit
from kit import C, mix, mul
from parts import settlement as S
from parts import backs as B
from parts import life
from parts import civic as cv
from parts import farmstead as fs
from parts import producers as pr

META = {
    "id": "charter",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Charter",
    # life effects: the turret flag faces the wind, a flickering door lantern, thin hearth smoke
    "effects": {"smoke_0": {"kind": "hearth", "rate": 0.5}, "glow_0": {"radius": 0.6},
                "hub_0": {"motion": "windward", "sway": 0.28}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    upper = ("timber", "plank", "timber", "timber", "plank", "timber")[v % 6]
    roof = ("tile", "tile", "thatch", "tile", "thatch", "tile")[v % 6]
    turret = ("square", "octagon", "square", "octagon", "octagon", "square")[v % 6]
    a.mirror = v % 2 == 1
    w, d = r.uniform(1.95, 2.05), r.uniform(2.2, 2.35)   # gable front: narrow to the camera, deep
    z0 = .36                       # raised plinth: steps up to the door
    gh = r.uniform(1.0, 1.06)      # ashlar ground floor
    uh = r.uniform(.8, .86)        # timber upper floor
    jet = .12                      # the upper floor juts out over the front
    zu = z0 + gh + .06
    top = zu + uh
    rise = (w / 2) * r.uniform(1.5, 1.65)   # steep
    front = -d / 2
    ufront = front - jet
    xl, xr = -w / 2, w / 2
    td = .6                        # terrace depth in front of the door
    ty = front - td                # terrace front edge
    pw = 1.1                       # portico width
    tw = 1.7                       # terrace width

    # ---- 1 plinth, terrace, steps, delivery pads
    p.stage = 1
    S.plinth(p, w + .24, d + .24, z0)
    p.box((tw, td + .05, z0), loc=(0, front - td / 2, z0 / 2), colour=cv.ASHLAR[0], wobble=0)
    p.box((tw + .08, .08, .05), loc=(0, ty + .02, z0 + .005), colour=cv.ASHLAR[1], wobble=0)
    for k in range(2):
        sh = z0 * (k + 1) / 3
        p.box((.8 - k * .06, .2, sh), loc=(0, ty - .3 + k * .17, sh / 2), colour=mix(cv.ASHLAR[2], C["stone"], .3 * k),
              wobble=0)
    pads = [(xr + .4, -.62), (xr + .4, -.02), (xr + .4, .58), (xr + .96, -.42), (xr + .96, .2), (xr + .96, .82)]
    for i, (x, y) in enumerate(pads):
        p.box((.5, .5, .05), loc=(x, y, .025), rot=(0, 0, r.uniform(-.06, .06)),
              colour=mix(C["stone"], cv.ASHLAR[0], r.uniform(.2, .6)), wobble=0)
        a.socket(f"out_{i}", (x, y, .05), yaw=math.pi / 2)
    tiers = [(-1.55, ty - .05), (-1.1, ty - .2), (-.65, ty - .35)]

    # ---- 2 ashlar ground floor (the frame stage of a stone building)
    p.stage = 2
    hy0, hy1 = -.55, .35           # goods hatch on the right wall
    gaps = [("front", -.4, .4, z0, z0 + .98),                                # double door
            ("front", -.82, -.5, z0 + .42, z0 + .84),                        # front window
            ("right", hy0, hy1, z0, z0 + .78),                               # goods hatch
            ("left", -.6, -.28, z0 + .42, z0 + .84),
            ("left", .3, .62, z0 + .42, z0 + .84),
            ("back", -.55, -.15, z0, z0 + .8),                               # back door
            ("back", .4, .72, z0 + .42, z0 + .84)]
    cv.ashlar_walls(p, r, w, d, gh, z0, gaps=gaps, course=.25)
    # portico: dressed stone columns on the terrace carrying a beam
    for sx in (-1, 1):
        x = sx * (pw / 2 - .06)
        p.box((.15, .15, .08), loc=(x, ty + .14, z0 + .04), colour=cv.ASHLAR[1], wobble=0)
        p.cyl(.06, .055, .9, loc=(x, ty + .14, z0 + .5), seg=8, colour=cv.ASHLAR[0], smooth_shade=False)
        p.box((.15, .15, .06), loc=(x, ty + .14, z0 + .97), colour=cv.ASHLAR[1], wobble=0)
        p.box((.09, td - .1, .09), loc=(x, front - td / 2 + .06, z0 + 1.05), colour=C["beam"], wobble=0)
    p.box((pw + .02, .13, .11), loc=(0, ty + .14, z0 + 1.05), colour=C["beam"], wobble=0)

    # ---- 3 upper floor, gables, openings
    p.stage = 3
    ucy = -jet / 2
    p.box((w + .14, d + jet + .14, .1), loc=(0, ucy, zu - .02), colour=C["beam"], wobble=0)
    for i in range(5):   # joist ends under the jetty
        p.box((.08, .12, .08), loc=(xl + .15 + i * (w - .3) / 4, ufront + .02, zu - .1), colour=C["beam"], wobble=0)
    if upper == "plank":
        fs.board_walls(p, w, d + jet, uh, zu + .03, cy=ucy)
    else:
        kit.timber_walls(p, w, d + jet, uh, zu + .03, cy=ucy, braces=True)
    gcol = C["plank"] if upper == "plank" else C["plaster"]
    fs.gable_tri_y(p, w, top, rise, ufront, gcol, thick=.06)
    fs.gable_tri_y(p, w, top, rise, d / 2 - .06, gcol, thick=.06)
    # gable timbers: a king post and a collar on the front gable
    p.box((.08, .05, rise * .8), loc=(0, ufront - .02, top + rise * .4), colour=C["beam"], wobble=0)
    p.box((w * .55, .05, .08), loc=(0, ufront - .02, top + rise * .42), colour=C["beam"], wobble=0)
    # double door with iron bands under a stone lintel
    for k in (-1, 1):
        p.box((.34, .08, .9), loc=(k * .18, front - .035, z0 + .45), colour=mul(C["door"], .95), wobble=0)
        for zz in (.2, .7):
            p.box((.28, .02, .035), loc=(k * .18, front - .085, z0 + zz), colour=C["iron"], wobble=0)
        p.sphere(.025, loc=(k * .06, front - .09, z0 + .47), u=5, vv=3, colour=C["iron"])
    p.box((.86, .1, .1), loc=(0, front - .04, z0 + .96), colour=cv.ASHLAR[1], wobble=0)
    # windows: a tall ground-floor window left of the door (the banner hangs on the right)
    S.window(a, -.66, front - .03, z0 + .63, "front", shutter=False, w=.24, h=.36)
    p.box((.36, .1, .05), loc=(-.66, front - .07, z0 + .42), colour=cv.ASHLAR[1], wobble=0)
    for y in (-.44, .46):
        S.window(a, xl - .03, y, z0 + .63, "left", shutter=False, w=.26, h=.36)
    zw = zu + .03 + uh * .55
    S.window(a, -.5, ufront, zw, "front", shutter=C["p_blue"] if v % 3 == 0 else None)
    S.window(a, .02, ufront, zw, "front", shutter=False, w=.2, h=.28)
    S.window(a, 0, ufront, top + rise * .25, "front", shutter=False, w=.18, h=.2)       # gable loft
    for y in (-.5, .4):
        S.window(a, xl, y, zw, "left", shutter=None)
    S.window(a, xr, .1, zw, "right", shutter=None)
    B.back_window(a, -.45, d / 2, zw, shutter=None)
    B.back_window(a, .56, d / 2 + .03, z0 + .63, w=.22, h=.32, shutter=False)
    B.back_door(a, -.35, d / 2 + .02, z0, w=.38, h=.76)
    # goods hatch on the right wall: a wide two-leaf plank hatch above a stone sill
    p.box((.1, hy1 - hy0, .08), loc=(xr + .03, (hy0 + hy1) / 2, z0 + .02), colour=cv.ASHLAR[1], wobble=0)
    for k in (0, 1):
        yy = hy0 + (k + .5) * (hy1 - hy0) / 2
        p.box((.08, (hy1 - hy0) / 2 - .03, .7), loc=(xr + .04, yy, z0 + .4), colour=mul(C["door"], .9), wobble=0)
        p.box((.02, (hy1 - hy0) / 2 - .08, .035), loc=(xr + .09, yy, z0 + .6), colour=C["iron"], wobble=0)
    p.box((.1, hy1 - hy0 + .12, .09), loc=(xr + .03, (hy0 + hy1) / 2, z0 + .8), colour=C["beam"], wobble=0)

    # ---- 4 roofs
    p.stage = 4
    oh = .22
    fs.gable_roof_y(p, w, d + jet, rise, top, oh=oh, kind=roof, cy=ucy)
    # portico: a little pedimented gable roof, ridge along y, gable towards the camera
    p.stage = 4.2
    pr_rise = .32
    zp = z0 + 1.1
    lo, hi = (C["roof_tile_dark"], C["roof_tile"]) if roof == "tile" else (C["plank_dark"], C["plank"])
    ang = math.atan2(pr_rise, pw / 2)
    L = (pw / 2 + .12) / math.cos(ang)
    pcy, pdep = front - td / 2 - .02, td + .2
    for side in (-1, 1):      # two slabs and a ridge (a cheap little roof: the main roof has the courses)
        p.box((L, pdep, .07), loc=(side * L / 2 * math.cos(ang), pcy, zp + pr_rise - L / 2 * math.sin(ang) + .04),
              rot=(0, side * ang, 0), colour=lambda co, n: mix(lo, hi, .35 + .6 * kit.smooth(zp - .1, zp + pr_rise, co.z)),
              wobble=0)
        p.box((L * .5, pdep + .02, .04), loc=(side * L * .7 * math.cos(ang), pcy, zp + pr_rise - L * .7 * math.sin(ang) + .09),
              rot=(0, side * (ang - .06), 0), colour=mix(lo, hi, .5), wobble=0)
    p.cyl(.05, .05, pdep + .04, loc=(0, pcy, zp + pr_rise + .06), rot=(math.pi / 2, 0, 0), seg=6, colour=mul(lo, .85))
    fs.gable_tri_y(p, pw - .06, zp, pr_rise - .04, ty + .1, cv.ASHLAR[1], thick=.06)
    # hatch canopy
    p.stage = 4.3
    pr.side_lean_to_roof(p, xr + .28, (hy0 + hy1) / 2, .5, hy1 - hy0 + .1, z0 + 1.02, z0 + .86, oh=.08,
                         kind="plank")
    for yy in (hy0 - .02, hy1 + .02):
        p.limb((xr + .02, yy, z0 + .7), (xr + .42, yy, z0 + .93), .022, .022, seg=4, colour=C["beam"])
    # outside chimney stack up the back gable wall, smoke from the top
    p.stage = 4.5
    chx = .42
    chh = top + rise * .75
    p.box((.34, .3, chh - .05), loc=(chx, d / 2 + .14, (chh - .05) / 2),
          colour=lambda co, n: mix(C["stone_dark"], cv.ASHLAR[0], .3 + .5 * kit.smooth(0, chh, co.z)), wobble=0)
    p.box((.42, .38, .07), loc=(chx, d / 2 + .14, chh - .02), colour=cv.MORTAR, wobble=0)
    a.socket("smoke_0", (chx, d / 2 + .14, chh + .07))
    # bell turret on the ridge with the wind-facing flag, carved bargeboards on both gables
    p.stage = 4.6
    cv.bell_turret(a, top + rise, kind=turret, roof=C["roof_tile_dark"] if roof == "tile" else C["plank_dark"])
    cv.bargeboards_y(p, w, rise, top, (ufront - oh * .7, d / 2 + oh * .7), oh=oh)

    # ---- 5 finishing: crest, seal, banner, lantern, lectern, notice board, props, tier holders
    p.stage = 5
    cv.crest_board(p, 0, ty + .07, zp + .15, w=.32, h=.2)            # on the pediment
    cv.seal_medallion(p, 0, ufront - .05, top + rise * .55, r=.17)   # the big painted seal high on the gable
    cv.hanging_banner(p, .6, ufront - .02, top - .04, w=.4, h=uh + r.uniform(.12, .2))
    life.lantern(a, -.4, front - .03, z0 + 1.0, "glow_0", bracket=.15)
    cv.lectern(p, -.58, front - .4, z0)
    a.socket("work_0", (-.58, front - .18, z0), yaw=0.0)
    cv.notice_board(p, r, xl - .32, front + .1, yaw=.2)
    for x, y in tiers:
        cv.tier_holder(p, x, y)
    for i, (x, y) in enumerate(tiers):
        a.socket(f"tier_{i}", (x, y, .1))
    S.scales(p, xr + .36, -1.15)                                   # beam balance by the hatch
    B.firewood_stack(p, chx - .75, d / 2 + .3, L=.6, h=.45, dep=.28) if v % 3 else \
        B.water_butt(p, -.75, d / 2 + .3, s=.85)
    S.barrel(p, chx + .45, d / 2 + .3, s=.8)
    cv.sundial(p, xl - .55, .0 + r.uniform(-.15, .15))              # left side: the crown keeps the hours
    if v % 3 != 1:
        S.bench(p, xl - .22, .62, yaw=math.pi / 2, L=.6)

    a.socket("door", (0, ty - .45, 0))
    a.socket("entry", (0, ty - 1.35, 0))
    S.site(p, w, d + jet, z0, top + rise - z0, cy=ucy, planks_at=(-1.7, .1), stones_at=(-1.85, -1.1),
           n_planks=8, n_stones=6)
