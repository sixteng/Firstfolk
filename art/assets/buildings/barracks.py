"""The barracks: a drill hall where a settler and a weapon become a soldier.

Silhouette: a square, two-storey hall (stone below, heavy timber above) under a steep roof with a tall
cross gable in the middle of the front, flying the soldiers' banner, and a fenced drill yard in front. The
porter lodge is long, low and has a row of bunk windows; this has a stone foot, few narrow windows and an
armoury out of doors. Two brick courses band the stack (it costs bricks).

Yard, right: a big straw dummy (work_0) and a pell with an axe in it; a pentice along the hall wall covers
the spear rack and shields. Left: the pallet where weapons arrive (in_0), food by the gable (in_1).
Centre: the door under the big military shield board; out_0 is where a finished soldier steps out.
Back: a back door, a grindstone, firewood and shields drying on the wall.

Life: hearth smoke_0, a yard lantern (glow_0), lit windows, the banner faces the wind (hub_0). Front = -y.
Origin = the cross gable's peak, which carries the banner pole.
"""
import math
from kit import C, mix, mul
from parts import backs as B
from parts import depot_addons as D
from parts import farmstead as fs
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
    p.box((.03, .03, .2), loc=(x + .28, y, .4), colour=C["iron"], wobble=0)


def build(a):
    p, r, v = a.p, a.rng, a.variant
    upper = ("frame", "board", "log", "frame", "log", "board")[v % 6]
    roof = ("tile", "shingle", "shingle", "shingle", "tile", "tile")[v % 6]
    a.mirror = v % 2 == 1
    w, d = r.uniform(2.95, 3.05), r.uniform(1.65, 1.75)
    fy = -.12                       # the hall's front wall; the cross gable's peak is at the origin
    cy = fy + d / 2
    yb = fy + d
    z0, hs, hu = .2, r.uniform(.98, 1.05), r.uniform(.8, .88)
    zu = z0 + hs + .06
    top = zu + hu
    rise = r.uniform(1.15, 1.25)
    gw, gy = 1.3, fy - .4           # cross gable: width, front face

    # ---- 1 plinth, step, trodden drill yard
    p.stage = 1
    S.plinth(p, w + .22, d + .22, z0, cy=cy)
    p.box((gw + .2, .5, z0), loc=(0, gy + .15, z0 / 2), colour=C["stone"], wobble=0)
    p.box((.8, .3, .1), loc=(0, gy - .22, .05), colour=C["stone_dark"], wobble=0)
    p.box((1.6, 1.5, .05), loc=(1.2, gy - .72, .01), colour=lambda co, n: mix(C["dirt"], C["trodden"], .4), wobble=.01)

    # ---- 2 stone ground floor, frame of the upper floor and porch bay
    p.stage = 2
    G.rough_stone(p, r, w, d, hs, z0, cy=cy, course=.34,
                  gaps=[("front", -.55, .55, z0, z0 + hs), ("back", -.27, .27, z0, z0 + .85)])
    for s in (-1, 1):
        G.stone_stack(p, r, s * (gw / 2 - .1), gy + .14, z0, zu - .02, s=.24, course=.32)      # porch piers
    p.stage = 2.3
    p.box((w + .14, d + .12, .12), loc=(0, cy, zu - .02), colour=C["beam"], wobble=0)
    p.box((gw + .12, .56, .13), loc=(0, gy + .24, zu - .01), colour=C["beam"], wobble=0)
    p.stage = 2.4
    G.timber_storey(p, w, d, hu, zu + .04, upper, cy=cy, stick=.02)

    # ---- 3 openings and the gable bay over the door
    p.stage = 3
    gcol = C["plaster"] if upper == "frame" else C["plank_dark"]
    grise = top + rise - .02 - (zu + hu)                    # the cross gable is as high as the ridge
    p.box((gw - .06, .56, hu), loc=(0, gy + .32, zu + .04 + hu / 2), colour=gcol, wobble=0)
    for s in (-1, 1):
        p.box((.13, .13, hu), loc=(s * (gw / 2 - .05), gy + .06, zu + .04 + hu / 2), colour=C["beam"], wobble=0)
    p.box((gw + .06, .12, .12), loc=(0, gy + .04, top + .02), colour=C["beam"], wobble=0)
    fs.gable_tri_y(p, gw, top + .04, grise - .06, gy + .04, gcol, thick=.06)
    # a wide double door
    for k in (-1, 1):
        p.box((.38, .1, .92), loc=(k * .195, fy - .03, z0 + .46), colour=mul(C["door"], .85), wobble=0)
        for z in (.2, .7):
            p.box((.33, .03, .05), loc=(k * .195, fy - .09, z0 + z), colour=C["iron"], wobble=0)
    p.box((1.0, .16, .1), loc=(0, fy - .04, z0 + .97), colour=C["beam"], wobble=0)
    zg, zh = z0 + hs * .55, zu + .04 + hu * .5
    G.arrow_slit(a, -1.05, fy - .01, zg, 0, h=.42, w=.14)
    for x in (-1.08, 1.08):
        S.window(a, x, fy - .02, zh, "front", shutter=None, w=.24, h=.34)
    for face, s in (("left", -1), ("right", 1)):
        G.arrow_slit(a, s * w / 2, cy - .45, zg, G.FACES[face], h=.42, w=.12)
        if s > 0:
            G.arrow_slit(a, s * w / 2, cy + .45, zg, G.FACES[face], h=.42, w=.12)
        G.arrow_slit(a, s * (w / 2 + .02), cy - .42, zh, G.FACES[face], h=.36, w=.16, frame=C["beam"])
        G.arrow_slit(a, s * (w / 2 + .02), cy + .42, zh, G.FACES[face], h=.36, w=.16, frame=C["beam"])
    B.back_door(a, 0, yb, z0, w=.42, h=.78)
    for x in (-1.0, 1.0):
        B.back_window(a, x, yb + .02, zh, w=.24, h=.34)
    # hall gables
    for s in (-1, 1):
        x = s * (w / 2 - .02)
        p.prism([(x, fy, top + .04), (x, yb, top + .04), (x, cy, top + rise)], (-s * .08, 0, 0), gcol)
        p.box((.06, .1, rise * .8), loc=(x + s * .02, cy, top + rise * .4), colour=C["beam"], wobble=0)

    # ---- 4 roofs
    p.stage = 4
    if roof == "tile":
        S.lean_roof(p, w, d, rise, top + .04, oh=.2, kind="tile", cy=cy)
        lo, hi = C["roof_tile_dark"], C["roof_tile"]
    else:
        D.roof(p, w, d, rise, top + .04, oh=.2, kind="shingle", cy=cy, seed=v)
        lo, hi = D.SHINGLE
    # cross gable roof: two slabs with lapped courses, ridge along y from the hall's ridge to the front
    ry0, ry1 = gy - .2, cy
    ang = math.atan2(grise, gw / 2)
    L = (gw / 2 + .2) / math.cos(ang)
    zp = top + .04 + grise
    for s in (-1, 1):
        for i in range(4):
            p.stage = 4.3 + .1 * (3 - i)
            t = L * (i + .5) / 4
            p.box((L / 4 * 1.15, ry1 - ry0, .08), loc=(s * t * math.cos(ang), (ry0 + ry1) / 2, zp - t * math.sin(ang) + .07),
                  rot=(0, s * (ang - .09), 0), colour=mix(lo, hi, .35 + .4 * (i % 2)), wobble=.01)
    p.stage = 4.7
    p.cyl(.08, .08, ry1 - ry0 + .04, loc=(0, (ry0 + ry1) / 2, zp + .1), rot=(math.pi / 2, 0, 0), seg=6, colour=mul(lo, .85))
    # pentice over the armoury along the front wall
    p.stage = 4.4
    px0, px1, pd = .74, w / 2 + .12, .78
    for x in (px0 + .06, px1 - .06):
        p.box((.09, .09, 1.02), loc=(x, fy - pd, .51), colour=C["beam"], wobble=0)
    p.box((px1 - px0, .09, .09), loc=((px0 + px1) / 2, fy - pd, 1.03), colour=C["beam"], wobble=0)
    pa = .42
    for i in range(3):
        p.box((px1 - px0 + .1, .34, .05), loc=((px0 + px1) / 2, fy - .13 - i * .3, 1.42 - i * .3 * math.tan(pa) + .02 * i),
              rot=(pa - .06, 0, 0), colour=mix(lo, hi, .3 + .3 * (i % 2)), wobble=0)
    # stack up the left gable, banded in brick
    p.stage = 4.5
    sx, sy = -w / 2 - .2, cy + .1
    st = top + rise + .3
    G.stone_stack(p, r, sx, sy, 0, zu, s=.52)
    G.stone_stack(p, r, sx, sy, zu, st, s=.38)
    for z in (st - .3, st - .5):
        p.box((.45, .45, .08), loc=(sx, sy, z), colour=mix(C["brick_dark"], C["stone_dark"], .3), wobble=0)
    a.socket("smoke_0", (sx, sy, st + .1))

    # ---- 5 the military face, the yard
    p.stage = 5
    G.wind_banner(a, zp + .1, h=1.15, L=.95, fh=.46)
    G.shield_board(p, 0, gy - .02, zu + hu * .72, 0, w=.72, h=.95)
    G.shield_board(p, w / 2 + .05, cy, top + .12, math.pi / 2, w=.46, h=.6)
    G.shield_board(p, 0, yb + .08, zu + .08, math.pi, w=.46, h=.58)
    for x in (-.62, .62):
        G.round_shield(p, x, yb + .04, z0 + .62, math.pi, r=.19, player=x > 0)
    # armoury: spears in the rack at the pentice's edge, shields at its foot
    G.spear_rack(p, 1.17, fy - pd - .16, 0, L=.78, n=5, h=1.2)
    G.round_shield(p, .92, fy - pd - .3, .22, 0, r=.2, tilt=.25, player=True)
    G.round_shield(p, 1.4, fy - pd - .3, .22, 0, r=.2, tilt=.25, face=C["plank"])
    # the drill yard
    G.straw_dummy(p, 1.62, -1.72, .1)
    a.socket("work_0", (1.1, -1.95, 0), math.pi / 2 + .3)
    G.pell(p, .68, -1.5, seed=v)
    S.fence(p, 2.12, -1.9, 2.12, -.45, post_every=.65)
    # lantern on a post at the yard's corner by the door
    lx, ly = -.72, gy - .42
    p.box((.08, .08, 1.25), loc=(lx, ly, .62), colour=C["beam"], wobble=0)
    life.lantern(a, lx, ly, 1.2, "glow_0", bracket=.2)
    # left: deliveries
    S.pallet(a, "in_0", -1.3, -.95, size=.74)
    S.pallet(a, "in_1", -2.05, -.05, size=.7, yaw=math.pi / 2)
    # back: grindstone, firewood, butt
    grindstone(p, .85, yb + .42)
    B.firewood_stack(p, -.95, yb + .3, L=.62, h=.45, dep=.3, yaw=math.pi, r=.1)
    if v % 2 == 0:
        B.water_butt(p, w / 2 + .28, cy + .55)
    else:
        S.barrel(p, w / 2 + .28, cy + .5, s=1.1)
    S.bench(p, w / 2 + .28, cy - .12, yaw=math.pi / 2, L=.75)

    a.socket("out_0", (0, gy - .95, 0))
    a.socket("door", (0, gy - .5, 0))
    a.socket("entry", (0, gy - 1.6, 0))
    S.site(p, w, d, z0, top + rise - z0, cy=cy, planks_at=(-1.75, -1.2), stones_at=(.6, -1.35), n_planks=6, n_stones=5)
