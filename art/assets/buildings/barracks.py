"""The barracks: a drill hall where a settler and a weapon become a soldier.

Silhouette: a plain, stout hall set back on its tile, stone below and heavy logs or planks above, under a
broad low roof of dark wood, with a drill yard across the front. No plaster, no tile and no front gable:
those belong to the Charter. The porter lodge is long, low and full of bunk windows; this is taller, has a
stone foot and narrow slits, and keeps its armoury out of doors. Between the hall and the yard stands a tall
mast with the soldiers' banner and the big shield board.

Yard: a big straw dummy (work_0), a straw target with a spear in it and a pell with an axe in it; a pentice
along the wall covers the spear rack and the shields. Left: the door, the pallets where weapons (in_0) and
food (in_1) arrive; out_0 is where a finished soldier steps out. Back: a back door, a grindstone, firewood
and shields drying on the wall. Two brick courses band the stack (it costs bricks).

Life: hearth smoke_0, a yard lantern (glow_0), lit slits, the banner faces the wind (hub_0). Front = -y.
Origin = the banner mast.
"""
import math
from kit import C, mix, mul
from parts import backs as B
from parts import garrison as G
from parts import life
from parts import settlement as S

META = {
    "id": "barracks",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Barracks",
    "effects": {"smoke_0": {"kind": "hearth", "rate": 0.7}, "glow_0": {"radius": 0.7},
                "hub_0": {"motion": "windward", "sway": 0.3}},
}


def grindstone(p, x, y):
    """A round grindstone in a trestle, for spear heads."""
    for s in (-1, 1):
        p.box((.07, .07, .5), loc=(x + s * .14, y, .25), colour=C["beam"], wobble=0)
        p.box((.07, .4, .06), loc=(x + s * .14, y, .03), colour=C["beam"], wobble=0)
    p.cyl(.25, .25, .1, loc=(x, y, .48), rot=(0, math.pi / 2, 0), seg=10, colour=C["stone"], smooth_shade=False)
    p.limb((x - .28, y, .48), (x + .28, y, .48), .02, .02, seg=4, colour=C["iron"])


def build(a):
    p, r, v = a.p, a.rng, a.variant
    upper = ("log", "board", "log", "board", "log", "board")[v % 6]
    roof = ("shingle", "plank", "plank", "shingle", "shingle", "plank")[v % 6]
    a.mirror = v % 2 == 1
    w, d = r.uniform(2.92, 3.02), r.uniform(1.38, 1.44)
    fy = .32                        # the hall's front wall, behind the mast at the origin
    cy, yb = fy + d / 2, fy + d
    z0, hs, hu = .18, r.uniform(.9, .98), r.uniform(.92, 1.0)
    zu = z0 + hs + .06
    top = zu + .04 + hu
    rise = r.uniform(.66, .74)      # broad and low
    dx = -.86                       # the door

    # ---- 1 plinth, step, trodden drill yard
    p.stage = 1
    S.plinth(p, w + .2, d + .2, z0, cy=cy)
    p.box((.95, .34, .1), loc=(dx, fy - .24, .05), colour=C["stone_dark"], wobble=0)
    p.box((2.4, 1.95, .05), loc=(.82, -.98, .01), colour=lambda co, n: mix(C["dirt"], C["trodden"], .4), wobble=.01)

    # ---- 2 stone ground floor, mast, frame of the upper floor
    p.stage = 2
    G.rough_stone(p, r, w, d, hs, z0, cy=cy, course=.34,
                  gaps=[("front", dx - .42, dx + .42, z0, z0 + hs), ("back", -.27, .27, z0, z0 + .85)])
    p.stage = 2.3
    p.box((w + .12, d + .12, .12), loc=(0, cy, zu - .02), colour=C["beam"], wobble=0)
    p.stage = 2.4
    G.timber_storey(p, w, d, hu, zu + .04, upper, cy=cy, stick=.06)

    # ---- 3 door, slits, gables
    p.stage = 3
    for k in (-1, 1):
        p.box((.36, .1, .9), loc=(dx + k * .185, fy - .03, z0 + .45), colour=mul(C["door"], .85), wobble=0)
        for z in (.2, .7):
            p.box((.31, .03, .05), loc=(dx + k * .185, fy - .09, z0 + z), colour=C["iron"], wobble=0)
    p.box((.96, .16, .12), loc=(dx, fy - .04, z0 + .95), colour=C["beam"], wobble=0)
    zg, zh = z0 + hs * .55, zu + .04 + hu * .42
    fr = C["beam"]
    for x in (-1.1, -.55, .62, 1.15):
        G.arrow_slit(a, x, fy - .03, zh, 0, h=.36, w=.15, frame=fr)
    for face, s in (("left", -1), ("right", 1)):
        for y in (-.36, .36):
            if s > 0:
                G.arrow_slit(a, s * w / 2, cy + y, zg, G.FACES[face], h=.4, w=.12)
            G.arrow_slit(a, s * (w / 2 + .03), cy + y * 1.15, zh, G.FACES[face], h=.36, w=.15, frame=fr)
    B.back_door(a, 0, yb, z0, w=.42, h=.78)
    for x in (-1.0, 1.0):
        G.arrow_slit(a, x, yb + .03, zh, math.pi, h=.36, w=.15, frame=fr)
    for s in (-1, 1):
        x = s * (w / 2 - .02)
        p.prism([(x, fy, top), (x, yb, top), (x, cy, top + rise)], (-s * .08, 0, 0),
                mix(G.TIMBER, C["plank_dark"], .6))
        p.box((.06, .11, rise * .85), loc=(x + s * .02, cy, top + rise * .42), colour=C["beam"], wobble=0)
        p.box((.07, d + .1, .12), loc=(x + s * .02, cy, top + .02), colour=C["beam"], wobble=0)

    # ---- 4 roofs
    p.stage = 4
    G.low_roof(p, w, d, rise, top, oh=.2, kind=roof, tone=v // 2 + (v % 2), cy=cy)
    # pentice over the armoury, along the front wall into the yard
    p.stage = 4.4
    px0, px1, pd = .3, 1.52, .8
    for x in (px0 + .06, px1 - .06):
        p.box((.09, .09, .98), loc=(x, fy - pd, .49), colour=C["beam"], wobble=0)
    p.box((px1 - px0, .09, .09), loc=((px0 + px1) / 2, fy - pd, .99), colour=C["beam"], wobble=0)
    pa = .3
    for i in range(4):
        p.box(((px1 - px0 + .12) / 4 - .015, pd + .16, .05), rot=(pa, 0, 0), wobble=0,
              loc=(px0 - .06 + (px1 - px0 + .12) * (i + .5) / 4, fy - pd / 2 - .02, 1.17 + .015 * (i % 2)),
              colour=mix(C["plank_dark"], C["beam"], .15 + .5 * (i % 2)))
    # stack up the left gable, banded in brick
    p.stage = 4.5
    sx, sy = -w / 2 - .18, cy + .05
    st = top + rise + .4
    G.stone_stack(p, r, sx, sy, 0, zu, s=.5, course=.36)
    G.stone_stack(p, r, sx, sy, zu, st, s=.36, course=.36)
    for z in (st - .3, st - .5):
        p.box((.44, .44, .08), loc=(sx, sy, z), colour=mix(C["brick_dark"], C["stone_dark"], .3), wobble=0)
    a.socket("smoke_0", (sx, sy, st + .1))

    # ---- 5 mast, shields, the yard
    p.stage = 5
    zm = top + rise - .05
    p.box((.15, .15, zm), loc=(0, 0, zm / 2), colour=C["beam"], wobble=0)
    for s in (-1, 1):
        p.limb((s * .34, 0, .02), (0, 0, .6), .045, .04, seg=4, colour=C["beam"])
    G.wind_banner(a, zm - .02, h=1.2, L=1.05, fh=.52)
    G.shield_board(p, 0, -.08, 1.62, 0, w=.76, h=.98)
    G.shield_board(p, w / 2 + .05, cy, top - .05, math.pi / 2, w=.54, h=.7)
    G.shield_board(p, 0, yb + .08, zu + .22, math.pi, w=.52, h=.66)
    for x in (-.66, .66):
        G.round_shield(p, x, yb + .04, z0 + .6, math.pi, r=.2, player=x > 0)
    # armoury: spears in the rack at the pentice's edge, shields at its foot
    G.spear_rack(p, .91, fy - pd - .17, 0, L=1.05, n=6, h=1.25)
    for i, x in enumerate((.56, .91, 1.26)):
        G.round_shield(p, x, fy - pd - .32, .22, 0, r=.2, tilt=.25, player=i != 1)
    # the drill yard
    G.straw_dummy(p, 1.08, -1.5, .05)
    a.socket("work_0", (.52, -1.72, 0), math.pi / 2 + .35)
    G.straw_target(p, 1.85, -.78, -.5)
    G.pell(p, -.12, -1.3, seed=v)
    S.fence(p, 2.06, -1.85, 2.06, -1.2, post_every=.7)
    S.fence(p, 1.5, -1.93, 2.06, -1.93, post_every=.7)
    # lantern on a post between the path and the yard
    lx, ly = -.42, -.62
    p.box((.08, .08, 1.2), loc=(lx, ly, .6), colour=C["beam"], wobble=0)
    life.lantern(a, lx, ly, 1.15, "glow_0", bracket=.2)
    # left: deliveries
    S.pallet(a, "in_0", -1.72, -.3, size=.72)
    S.pallet(a, "in_1", -1.72, -1.14, size=.72)
    # back and right: grindstone, firewood, a bench, a barrel
    grindstone(p, .95, yb + .4)
    B.firewood_stack(p, -.98, yb + .3, L=.62, h=.45, dep=.3, yaw=math.pi, r=.1)
    S.barrel(p, w / 2 + .27, cy + .48, s=1.1)
    S.bench(p, w / 2 + .27, cy - .16, yaw=math.pi / 2, L=.75)

    a.socket("out_0", (dx, -.3, 0))
    a.socket("door", (dx, -.05, 0))
    a.socket("entry", (dx, -1.05, 0))
    S.site(p, w, d, z0, top + rise - z0, cy=cy, planks_at=(-1.7, -1.3), stones_at=(.3, -.75), n_planks=6, n_stones=5)
