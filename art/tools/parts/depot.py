"""Depot levels 0..2 (logistics heart): an open storage shed with a yard of pallets.

Level 0: small shed, porter room at one end, 3 inside + 3 yard piles (6).
Level 1: longer shed on a stone plinth, fenced yard, scales: 3 inside + 7 yard (10).
Level 2: two-storey warehouse, porters' bunk loft upstairs with a hoist over the loading door,
         fenced yard: 4 inside + 10 yard (14).
Socket counts follow logistics.depotLevels (storage 80 / 200 / 400) in mods/base/mod.json.
"""
import math
import random
import kit
from kit import C, mix, smooth
from parts import settlement as S
from parts import life
from parts import yards as Y

LEVELS = {  # x/y in kit metres; yard = (x, y) of the yard pallets, fence = (x_left, x_right, y_front, gate_l, gate_r)
    0: dict(W=(3.0, 3.2), D=1.7, cy=.75, hgt=(1.45, 1.55), room=1.05, z0=.22, upper=0,
            inside=[-.25, .52, 1.29],
            yard=[(-1.45, -1.0), (-.6, -1.0), (1.62, -1.0)], pal=.7,
            fence=None, entry=-2.0),
    1: dict(W=(4.2, 4.4), D=2.0, cy=1.0, hgt=(1.6, 1.7), room=1.25, z0=.3, upper=0,
            inside=[-.4, .62, 1.65],
            yard=[(-2.2, -.8), (-1.35, -.8), (-.5, -.8), (1.75, -.8), (2.6, -.8), (-2.2, -1.75), (-1.35, -1.75)],
            pal=.78, fence=(-2.8, 3.2, -2.35, -.35, 1.6), entry=-2.7),
    2: dict(W=(5.3, 5.5), D=2.4, cy=1.3, hgt=(1.55, 1.65), room=0, z0=.32, upper=1.3,
            inside=[-1.95, -.65, .65, 1.95],
            yard=[(-.85, -.75), (.85, -.75), (-1.7, -.75), (1.7, -.75), (-2.55, -.75), (2.55, -.75),
                  (-1.7, -1.7), (1.7, -1.7), (-2.55, -1.7), (2.55, -1.7)],
            pal=.78, fence=(-3.2, 3.2, -2.45, -.55, .55), entry=-3.0),
}


def build(a, level):
    p, r, v = a.p, a.rng, a.variant
    L = LEVELS[level]
    roof = (("thatch", "tile", "thatch", "thatch", "tile", "thatch"),
            ("tile", "thatch", "tile", "tile", "thatch", "tile"),
            ("tile", "tile", "thatch", "tile", "tile", "tile"))[level][v % 6]
    room_walls = ("plank", "timber", "plank", "timber", "timber", "plank")[v % 6]
    a.mirror = v % 2 == 1
    player = C["p_blue"]
    W, D, cy, z0 = r.uniform(*L["W"]), L["D"], L["cy"], L["z0"]
    hgt, up = r.uniform(*L["hgt"]), L["upper"]
    rise = D / 2 * r.uniform(.8, .95)
    room = L["room"]
    front, back = cy - D / 2, cy + D / 2
    x_open0 = -W / 2 + room
    xc = (x_open0 + W / 2) / 2 if room else 0.0
    top = z0 + hgt + (up + .08 if up else 0)

    # ---- 1 foundation: stone plinth, plank floor in the open bays, doorstep
    p.stage = 1
    S.plinth(p, W + .25, D + .25, z0, cy=cy)
    p.box((W / 2 - x_open0 - .05, D - .1, .04), loc=((x_open0 + W / 2) / 2, cy, z0 + .02),
          colour=lambda co, n: mix(C["plank_dark"], C["plank"], .5 + .4 * kit.noise.noise(co * 3)), wobble=0)
    p.box((1.2 if level else .9, .32, max(.1, z0 - .1)), loc=(xc, front - .26, max(.1, z0 - .1) / 2),
          colour=C["stone"], bevel=.03)

    # ---- 2 frame: posts front and back, eave beams, knee braces
    p.stage = 2
    nb = level + 2
    xs = [x_open0 + (W / 2 - x_open0) * i / nb for i in range(nb + 1)]
    if room:
        xs = [-W / 2] + xs
    for x in xs:
        for y in (front, back):
            p.box((.15, .15, hgt), loc=(x, y, z0 + hgt / 2), colour=C["beam"], bevel=.02)
    for y in (front, back):
        p.box((W + .2, .15, .15), loc=(0, y, z0 + hgt - .02), colour=C["beam"], bevel=.02)
    for x in (-W / 2, W / 2):
        p.box((.15, D + .2, .15), loc=(x, cy, z0 + hgt - .02), colour=C["beam"], bevel=.02)
    for x in xs[1 if room else 0:]:
        for s in (-1, 1):
            if (x <= x_open0 + .01 and s < 0) or (x >= W / 2 - .01 and s > 0):
                continue
            p.box((.07, .06, .55), loc=(x + s * .19, front - .01, z0 + hgt - .27), rot=(0, s * .8, 0),
                  colour=C["beam"], bevel=.008)

    # ---- 3 walls: plank back and far end, the porter room, gables (and the upper storey on level 2)
    p.stage = 3
    plank = lambda co, n: mix(C["plank_dark"], C["plank"], .35 + .5 * smooth(z0, z0 + hgt, co.z))
    p.box((W - .1, .07, hgt - .1), loc=(0, back - .02, z0 + hgt / 2), colour=plank, bevel=.01)
    p.box((.07, D - .1, hgt * .7), loc=(W / 2 - .02, cy, z0 + hgt * .65), colour=plank, bevel=.01)
    if room:
        rcx = -W / 2 + room / 2
        p.stage = 2
        if room_walls == "plank":
            kit.plank_walls(p, room, D, hgt - .05, z0, cx=rcx, cy=cy, boards=3 + level)
        else:
            kit.timber_walls(p, room, D, hgt - .05, z0, cx=rcx, cy=cy, braces=False)
        p.stage = 3
        S.door(a, rcx, front - .02, z0, w=.44, h=.78)
        S.window(a, -W / 2 - .02, cy, z0 + .82, "left")
    if up:
        zf = z0 + hgt
        p.stage = 2
        p.box((W + .3, D + .3, .1), loc=(0, cy, zf + .03), colour=C["beam"], bevel=.02)
        p.stage = 3
        wallcol = room_walls
        if wallcol == "plank":
            kit.plank_walls(p, W, D, up, zf + .08, cy=cy, boards=4)
        else:
            kit.timber_walls(p, W, D, up, zf + .08, cy=cy, braces=True)
        zw = zf + .08 + up * .55
        for x in (-2.0, -1.15, 1.15, 2.0):
            S.window(a, x * W / 5.4, front, zw, "front", shutter=None if v % 3 else False)
        for sx, side in ((-1, "left"), (1, "right")):
            S.window(a, sx * W / 2, cy, zw, side)
        # loading door with the hoist (cat-head) beam above it: the depot's job prop
        p.box((.62, .08, up * .78), loc=(0, front - .04, zf + .08 + up * .41), colour=C["door"], bevel=.02)
        p.box((.72, .05, .06), loc=(0, front - .07, zf + .1 + up * .82), colour=C["beam"])
    gcol = C["plank"] if room_walls == "plank" or not up else C["plaster"]
    kit.gable_end(p, W, D, rise, top, gcol, cy=cy)

    # ---- 4 roof from the eaves up, then the porter room's chimney
    p.stage = 4
    kit.gable_roof(p, W, D, rise, top, oh=r.uniform(.3, .38), kind=roof, cy=cy)
    p.stage = 4.5
    if room:
        S.chimney(p, -W / 2 + room / 2, cy + .3, top, rise + .6, s=.28)
        a.socket("smoke_0", (-W / 2 + room / 2, cy + .3, top + rise + .6 - .25 + .07))
    else:
        S.chimney(p, W / 2 - .7, cy + .35, top, rise + .55)
        a.socket("smoke_0", (W / 2 - .7, cy + .35, top + rise + .55 - .25 + .07))

    # ---- 5 finishing: hoist, sign board, banner, signpost, pallets, fence, props
    p.stage = 5
    if up:  # hoist beam out over the loading door, pulley, rope and hook
        zb = z0 + hgt + .08 + up - .1
        p.box((.14, 1.25, .14), loc=(0, front - .5, zb), colour=C["beam"], bevel=.02)
        p.limb((0, front - .05, zb - .55), (0, front - .45, zb - .07), .035, .035, seg=5, colour=C["beam"])
        p.cyl(.1, .1, .07, loc=(0, front - 1.02, zb - .14), rot=(0, math.pi / 2, 0), seg=8, colour=C["plank_dark"],
              smooth_shade=False)
        p.box((.02, .02, 1.2), loc=(0, front - 1.1, zb - .78), colour=C["sack_tie"], wobble=0)
        p.box((.06, .03, .1), loc=(0, front - 1.1, zb - 1.4), colour=C["iron"], wobble=0)
    # a lantern hanging off the first open-bay post: the yard is worked after dark too
    life.lantern(a, x_open0 + (.0 if room else (W / 2 - x_open0) / nb), front - .08, z0 + hgt - .2, "glow_0")
    keep, p.player = p.player, True
    sz = (1.0 + .2 * level, .06, .3)
    p.box(sz, loc=(xc, front - .1, z0 + hgt - .25), colour=player, bevel=.02)
    p.player = keep
    p.box((sz[0] + .08, .05, .04), loc=(xc, front - .14, z0 + hgt - .08), colour=C["beam"])
    kit.banner(p, W / 2 + .35, back - .15, 0, player, h=1.5 + .3 * level)
    rail = L["fence"]
    sp_x = (rail[3] - .35) if rail else xc - 1.0
    S.signpost(a, sp_x, L["entry"] + .45, player, h=1.55 + .1 * level, n=2 + level)

    for i, x in enumerate(L["inside"]):
        S.pallet(a, f"out_{i}", x, cy + .12, z=z0 + .04, size=min(L["pal"], .72))
    n_in = len(L["inside"])
    for j, (x, y) in enumerate(L["yard"]):
        S.pallet(a, f"out_{n_in + j}", x, y, size=L["pal"], yaw=r.uniform(-.06, .06))

    if rail:
        xl, xr, yf, gl, gr = rail
        S.fence(p, xl, front + .1, xl, yf)
        S.fence(p, xr, front + .1, xr, yf)
        S.fence(p, xl, yf, gl, yf)
        S.fence(p, gr, yf, xr, yf)
        for gx in (gl, gr):  # gate posts
            p.box((.12, .12, .95), loc=(gx, yf, .47), colour=C["beam"], bevel=.015)

    props = ["cart", "barrels", "bench", "scales"] if level else ["cart", "barrels", "bench"]
    r.shuffle(props)
    for e in props[:r.randint(2, len(props))]:
        if e == "cart":
            S.handcart(p, (W / 2 + .55) * (1 if level < 2 else -1), cy - .25, yaw=-math.pi / 2 + r.uniform(-.25, .25))
        elif e == "barrels":
            for k in range(r.randint(1, 3)):
                S.barrel(p, -W / 2 + .15 + k * .34, back + .45, s=r.uniform(.9, 1.05))
        elif e == "bench":
            S.bench(p, -W / 2 - .35, cy - .1, yaw=math.pi / 2, L=.6)
        elif e == "scales":
            S.scales(p, x_open0 - .3 if room else -W / 2 - .45, front - .5 if room else front - .3)

    # ---- back and gable (batch 6, every side counts): the depot reads as a depot from all six turns
    rr = Y.rng(a, 61)
    Y.sign_board(p, xc, back, z0 + hgt - .55, sz[0], player, facing=1)       # the sign, readable from behind
    hz = top + .04
    Y.gable_hatch(p, W / 2, cy, hz, 1, w=.44 + .06 * level, h=min(.5, rise * .62))   # loading hatch, hoist beam
    if room:
        Y.back_window(a, -W / 2 + room / 2, back, z0 + .82)
    if up:
        for x in (-1.15, 1.15):
            Y.back_window(a, x * W / 5.4, back, z0 + hgt + .08 + up * .55, shutter=False)
    Y.cart(p, .15 - .35 * level, back + .62, yaw=math.pi + rr.uniform(-.2, .2), load="crates" if level else None, r=rr)
    Y.crate_stack(p, W / 2 - .5, back + .45, rr, yaw=rr.uniform(-.3, .3), n=3 + (level > 0) + (level > 1))

    a.socket("door", (xc, front - .3, 0))
    a.socket("entry", (xc, L["entry"], 0))
    S.site(p, W, D, z0, top + rise - z0, cy=cy,
           planks_at=(-W / 2 - .8, cy - .2), stones_at=(W / 2 - .9, front - .8),
           stones2=(-W / 2 + .5, front - .9) if level == 2 else None)
