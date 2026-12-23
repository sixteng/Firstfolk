"""The watchtower: the soldiers' tower, 2 to 4 of them, holding a wide ring of land.

Silhouette: the heaviest and tallest thing in the base set. A square foot of rough coursed stone that leans
in as it rises, a heavy timber storey jutting out over it on brackets, and on top a wide open fighting deck
behind a breastwork, with a small steep roof on four posts in the middle. The guard tower is an open frame
on legs; this one is a solid keep. The deck is wider than the roof, so soldiers at the breastwork are seen
from the game camera. Player colour: a long banner on the roof peak and the military shield board (nothing
but the soldiers' buildings carries it) on every side.

Front: a banded door at the top of stone steps, in_0 beside it (food and weapons). Left: a spear rack.
Back: the hearth's stone stack, firewood, a water butt. Right: a boarded store lean-to.

Life: a brazier on the deck (glow_0 on the deck floor), hearth smoke_0, lit slits, the banner faces the
wind (hub_0). guard_0..3 stand at the deck corners, facing out. Front = -y. Origin = banner pole.
"""
import math
from kit import C, mix, mul
from parts import backs as B
from parts import garrison as G
from parts import producers as pr
from parts import settlement as S

META = {
    "id": "watchtower",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Watchtower",
    "effects": {"smoke_0": {"kind": "hearth", "rate": 0.6}, "glow_0": {"radius": 0.45},
                "hub_0": {"motion": "windward", "sway": 0.3}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    storey = ("log", "board", "frame", "board", "log", "frame")[v % 6]
    roof = ("shingle", "tile", "shingle", "shingle", "tile", "tile")[v % 6]
    wall = ("crenel", "palisade", "crenel", "crenel", "palisade", "palisade")[v % 6]
    sides = (4, 4, 8, 4, 8, 4)[v % 6]
    a.mirror = v % 2 == 1
    w0 = r.uniform(2.3, 2.4)        # the foot
    bat = .13                       # each side leans in this much
    zs = .32                        # plinth
    hs = r.uniform(2.05, 2.2)       # stone
    wt = w0 - 2 * bat
    zu = zs + hs                    # timber storey floor
    hu = r.uniform(1.2, 1.32)
    wu = wt + .5                    # it juts out all round
    zd = zu + .16 + hu              # deck
    wd = wu + .34
    y0 = -w0 / 2
    dz = zs + .3                    # door sill, up the steps

    # ---- 1 plinth and steps
    p.stage = 1
    S.plinth(p, w0 + .26, w0 + .26, zs)
    for k in range(4):
        h = dz * (k + 1) / 4
        p.box((.95 - .05 * k, .24, h), loc=(0, y0 - .78 + .21 * k, h / 2),
              colour=mix(C["stone_dark"], C["stone"], .5 + .12 * k), wobble=0)

    # ---- 1.5-2 stone foot
    p.stage = 1.5
    gaps = [("front", -.33, .33, zs, dz + 1.02)]
    G.rough_stone(p, r, w0, w0, hs, zs, batter=bat, course=.32, gaps=gaps, split=(zs + hs * .5, 2))
    # brackets carrying the overhang, and its floor beams
    p.stage = 2.3
    for face, yaw in G.FACES.items():
        at = G.placer(0, 0, yaw)
        for u in (-wt / 2 + .12, 0, wt / 2 - .12):
            if face == "front" or u:
                p.limb(at(u, wt / 2 - .02, zu - .42), at(u, wu / 2 - .04, zu + .03), .06, .06, seg=4, colour=C["beam"])
            p.box((.13, .3, .13), loc=at(u, wu / 2 - .06, zu + .07), rot=(0, 0, yaw), colour=C["beam"], wobble=0)
    p.box((wu + .04, wu + .04, .1), loc=(0, 0, zu + .13), colour=C["beam"], wobble=0)
    p.stage = 2.4
    G.timber_storey(p, wu, wu, hu, zu + .16, storey)

    # ---- 3 door, slits, deck
    p.stage = 3
    yd = y0 + bat * .35
    for k in (-1, 1):                                   # stone jambs and lintel
        p.box((.13, .2, 1.0), loc=(k * .35, yd - .01, dz + .48), colour=mul(C["stone"], 1.05), wobble=0)
    p.box((.95, .24, .17), loc=(0, yd - .01, dz + 1.02), colour=mul(C["stone"], 1.1), bevel=.02, wobble=0)
    p.box((.6, .12, .95), loc=(0, yd - .01, dz + .47), colour=mul(C["door"], .85), wobble=0)
    for z in (.18, .5, .8):
        p.box((.56, .03, .06), loc=(0, yd - .08, dz + z), colour=C["iron"], wobble=0)
    p.sphere(.035, loc=(.2, yd - .1, dz + .5), u=5, vv=3, colour=C["iron_light"])
    zl = zs + hs * .6
    lean = w0 / 2 - bat * .6
    for face in ("right", "left"):
        yaw = G.FACES[face]
        for u in (-.45, .45):
            G.arrow_slit(a, *G.placer(0, 0, yaw)(u, lean, zl)[:2], zl, yaw)
    G.arrow_slit(a, -.62, lean, zl, math.pi)
    for s in (-1, 1):
        G.arrow_slit(a, s * .78, -lean, zl - .1, 0)
    zw = zu + .16 + hu * .52
    fr = C["beam"]
    for face, yaw in G.FACES.items():                   # upper slits either side of the shield board
        for u in (-wu * .33, wu * .33):
            if face == "back" and u < 0:
                continue                                 # the stack stands there
            x, y, _ = G.placer(0, 0, yaw)(u, wu / 2 + .02, 0)
            G.arrow_slit(a, x, y, zw, yaw, h=.42, w=.12, frame=fr)
    p.box((wd, wd, .12), loc=(0, 0, zd + .06), colour=C["beam"], wobble=0)
    n = 9
    for i in range(n):
        p.box((wd / n - .02, wd - .06, .05), loc=(-wd / 2 + wd * (i + .5) / n, 0, zd + .13),
              colour=mix(C["plank_dark"], C["plank"], .2 + .5 * ((i * 5) % 4) / 3), wobble=0)
    zf = zd + .155
    p.stage = 3.5
    G.parapet(p, wd, zf - .02, wall, h=.5)

    # ---- 4 the roof over the middle of the deck
    hp = 1.42                                           # eave height over the deck
    ps = .6
    p.stage = 3.8
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.box((.13, .13, hp), loc=(sx * ps, sy * ps, zf + hp / 2), colour=C["beam"], wobble=0)
            p.limb((sx * ps, sy * ps, zf + hp - .42), (sx * (ps - .32), sy * ps, zf + hp - .04), .035, .035, seg=4,
                   colour=C["beam"])
    for s in (-1, 1):
        p.box((2 * ps + .3, .12, .12), loc=(0, s * ps, zf + hp), colour=C["beam"], wobble=0)
        p.box((.12, 2 * ps + .3, .12), loc=(s * ps, 0, zf + hp), colour=C["beam"], wobble=0)
    p.stage = 4
    rise = r.uniform(1.4, 1.6)
    G.pyramid_roof(p, .98, rise, zf + hp + .02, roof, sides=sides)
    # the hearth's stack up the back, past the overhang
    p.stage = 4.5
    cx, cyb, top = .72, wu / 2 + .2, zd + .85
    G.stone_stack(p, r, cx, cyb - .1, 0, zu - .3, s=.62)
    G.stone_stack(p, r, cx, cyb, zu - .3, top, s=.4)
    a.socket("smoke_0", (cx, cyb, top + .1))

    # ---- 5 banner, shields, brazier, ground gear
    p.stage = 5
    G.wind_banner(a, zf + hp + rise + .05, h=1.3, L=1.05, fh=.52)
    for face, yaw in G.FACES.items():
        big = face == "front"
        x, y, _ = G.placer(-.08 if face == "back" else 0, 0, yaw)(0, wu / 2 + .03, 0)
        G.shield_board(p, x, y, zw + (0 if big else .02), yaw, w=.66 if big else .54, h=.88 if big else .7)
    # brazier at the front of the deck, between two soldiers
    bx, by = 0, -wd / 2 + .4
    for k in range(3):
        t = k * math.tau / 3 + .5
        p.limb((bx + .16 * math.cos(t), by + .16 * math.sin(t), zf), (bx - .06 * math.cos(t), by - .06 * math.sin(t), zf + .45),
               .018, .018, seg=4, colour=C["iron"])
    p.cyl(.11, .19, .18, loc=(bx, by, zf + .5), seg=8, colour=C["iron"], smooth_shade=False)
    a.fire(.5).cyl(.16, .12, .06, loc=(bx, by, zf + .61), seg=7, colour=C["ember"], smooth_shade=False)
    for k in range(3):
        t = k * 2.1
        a.fire(.5).cyl(.06, 0, .2 + .05 * k, loc=(bx + .06 * math.cos(t), by + .06 * math.sin(t), zf + .72), seg=4,
                       colour=C["fire"], smooth_shade=False)
    a.socket("glow_0", (bx, by, zf + .01))
    g = wd / 2 - .38
    for i, (sx, sy) in enumerate(((1, -1), (-1, 1), (-1, -1), (1, 1))):
        a.socket(f"guard_{i}", (sx * g, sy * g, zf), math.atan2(sx, -sy))
    # left: spears and shields
    G.spear_rack(p, -w0 / 2 - .5, -.1, -math.pi / 2, L=.95, n=4)
    G.round_shield(p, -w0 / 2 - .56, -.1, .3, -math.pi / 2, r=.24, tilt=.25, player=True)
    # right: a boarded store lean-to
    if v % 3 != 2:
        x = w0 / 2 + .4
        p.stage = 4.3
        for s in (-1, 1):
            p.box((.09, .09, .95), loc=(x + .3, .15 + s * .5, .47), colour=C["beam"], wobble=0)
        p.box((.05, 1.0, .5), loc=(x + .3, .15, .3), colour=C["plank_dark"], wobble=0)
        p.stage = 4.4
        pr.side_lean_to_roof(p, x, .15, .66, 1.05, 1.3, .98, oh=.08)
        p.stage = 5
        S.barrel(p, x + .02, -.1, s=.9)
        S.barrel(p, x + .02, .35, s=.9)
    else:
        S.barrel(p, w0 / 2 + .38, -.15, s=1.1)
        S.barrel(p, w0 / 2 + .4, .28, s=1.0)
        G.round_shield(p, w0 / 2 + .16, .72, .24, math.pi / 2, r=.22, tilt=.2)
    # back: firewood and water
    B.firewood_stack(p, -.45, w0 / 2 + .4, L=.66, h=.45, dep=.3, yaw=math.pi, r=.1)
    B.water_butt(p, 1.28, w0 / 2 + .25, s=1.0)
    S.pallet(a, "in_0", .98, y0 - .55, size=.7)

    a.socket("door", (0, y0 - .95, 0))
    a.socket("entry", (0, y0 - 1.75, 0))
    S.site(p, w0, w0, zs, zd + 1.2 - zs, planks_at=(-1.7, -.6), stones_at=(1.05, -1.75), n_planks=6, n_stones=8)
