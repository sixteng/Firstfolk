"""Trade house (logistics layer 3): caravans carry goods between networks.

Silhouette: a tall two-storey warehouse, long side to the camera, with a cross gable in the middle
of the front roof holding a loft door and a hoist beam with rope and hook (no other building has
one). In front runs a wide raised loading porch under a plank canopy with a big player-colour
sign board on its edge; a covered cart bay with a wagon leans against the right end, and a
hitching rail stands out front where the caravan waits. Pallets for the eight goods piles sit
on the left (in) and front right (out). Tells apart from the depot (open-sided shed with fenced
yards, single storey) by the height, the hoist gable, the porch canopy and the wagon. Front = -y.
"""
import math
import kit
from kit import C, mix, mul, smooth
from parts import settlement as st
from parts import producers as pr
from parts import farmstead as fs
from parts import smithy as sm
from parts import life

META = {
    "id": "trade-house",
    "kind": "building",
    "size": "medium",
    "variants": 6,
    "name": "Trade house",
    # life effects: a flickering lantern on the porch post
    "effects": {"glow_0": {"radius": 0.6}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    walls = ("plank", "timber", "stone", "plank", "timber", "stone")[v % 6]
    roof = ("tile", "thatch", "tile", "thatch", "tile", "tile")[v % 6]
    canopy = ("plank", "plank", "tile")[v % 3]
    # the cart bay roof is the other material from the main roof, so it reads from the game camera
    # (it was plank on a near-flat pitch and vanished); see the steeper pitch below
    a.mirror = v % 2 == 1
    w, d = r.uniform(3.2, 3.45), r.uniform(2.1, 2.3)
    hgt, pitch = r.uniform(1.85, 1.95), r.uniform(.95, 1.05)
    cx, cy = -.35, .4
    xl, xr = cx - w / 2, cx + w / 2
    yw = cy - d / 2                      # front wall
    z0 = .3

    p.stage = 1
    st.plinth(p, w + .3, d + .3, z0, cx=cx, cy=cy)
    # the loading porch deck: raised planks on stone piers along the front
    pd = r.uniform(.9, 1.0)
    yf = yw - pd
    zp = z0 + .05
    for i in range(4):
        x = xl + .15 + i * (w - .3) / 3
        p.box((.2, .2, zp), loc=(x, yf + .15, zp / 2), colour=sm.stone_col, bevel=.02, wobble=0)
    n = 5
    for i in range(n):
        p.box((w + .1, pd / n * .96, .06), loc=(cx, yw - (i + .5) * pd / n, zp + .03),
              colour=mix(C["plank_dark"], C["plank"], .3 + .5 * ((i * 3) % 4) / 3), wobble=.01)
    for k in range(2):   # steps up to the deck in front of the doors
        p.box((1.0, .26, .12 + k * .12), loc=(cx, yf - .38 + k * .22, .06 + k * .06), colour=C["stone"], bevel=.02)

    p.stage = 2
    if walls == "plank":
        fs.board_walls(p, w, d, hgt, z0, cx=cx, cy=cy)
    elif walls == "timber":
        kit.timber_walls(p, w, d, hgt, z0, cx=cx, cy=cy, braces=True)
    else:
        sm.stone_walls(p, w, d, hgt, z0, cx=cx, cy=cy, colour=sm.stone_col, seed=v)
    # canopy posts + beam over the middle; a low hand rail along the open deck ends
    cw_ = min(w * .56, 1.9)
    for k in (-1, 1):
        p.box((.12, .12, 1.0), loc=(cx + k * cw_ / 2, yf + .15, zp + .5), colour=C["beam"], bevel=.012)
    p.box((cw_ + .2, .13, .13), loc=(cx, yf + .15, zp + 1.0), colour=C["beam"], bevel=.012)
    p.stage = 5
    life.lantern(a, cx - cw_ / 2, yf + .15 - .06, zp + .92, "glow_0", bracket=.18)   # on the left porch post
    p.stage = 2
    for k in (-1, 1):
        x_end = cx + k * (w / 2 - .05)
        p.box((.08, .08, .5), loc=(x_end, yf + .12, zp + .25), colour=C["beam"], wobble=0)
        p.box((abs(x_end - (cx + k * cw_ / 2)), .06, .06), loc=((x_end + cx + k * cw_ / 2) / 2, yf + .12, zp + .48),
              colour=C["plank_dark"], wobble=.01)

    p.stage = 3
    gc = C["plank"] if walls == "plank" else (C["plaster"] if walls == "timber" else sm.stone_col)
    kit.gable_end(p, w, d, pitch, z0 + hgt, gc, cx=cx, cy=cy)
    # wide double doors in the middle, a floor band between the storeys, upper windows
    for k in (-1, 1):
        p.box((.5, .08, 1.05), loc=(cx + k * .26, yw - .035, z0 + .53), colour=C["door"], bevel=.015, wobble=0)
        p.box((.4, .09, .05), loc=(cx + k * .26, yw - .05, z0 + .53), rot=(0, k * .9, 0), colour=C["beam"], wobble=0)
    p.box((1.14, .07, 1.12), loc=(cx, yw - .01, z0 + .56), colour=C["beam"], wobble=0)
    p.box((w + .04, .08, .1), loc=(cx, yw - .04, z0 + 1.12), colour=C["beam"], wobble=0)
    for k in (-1, 1):
        st.window(a, cx + k * (w * .32), yw, z0 + 1.5, "front", shutter=None if v % 2 else C["p_blue"])
        st.window(a, cx + k * (w * .32), yw, z0 + .6, "front", shutter=False, w=.22, h=.22)
    st.window(a, xl, cy + r.uniform(-.3, .3), z0 + 1.45, "left")
    # the hoist gable: a wall rising through the front roof, with the loft door
    hw = 1.05
    hz = z0 + hgt
    p.box((hw, .1, .5), loc=(cx, yw + .0, hz + .25), colour=gc if not callable(gc) else gc, wobble=0)
    fs.gable_tri_y(p, hw, hz + .5, .42, yw - .05, gc, cx=cx, thick=.1)
    p.box((.5, .06, .55), loc=(cx, yw - .06, hz + .27), colour=mul(C["door"], .8), bevel=.01, wobble=0)
    p.box((.6, .07, .08), loc=(cx, yw - .07, hz + .02), colour=C["beam"], wobble=0)

    p.stage = 4
    kit.gable_roof(p, w, d, pitch, z0 + hgt, oh=r.uniform(.25, .3), kind=roof, cx=cx, cy=cy)
    fs.gable_roof_y(p, hw, 1.2, .42, hz + .5, oh=.14, kind="tile" if roof == "tile" else "thatch", cx=cx, cy=yw + .38)
    # porch canopy over the middle of the porch (the doors): high at the wall, low at the front edge;
    # the deck ends stay open so the walls and lower windows show
    cw = min(w * .56, 1.9)
    zh, zl = z0 + 1.3, zp + 1.05
    run = pd + .2
    ang = math.atan2(zh - zl, run)
    L = run / math.cos(ang) + .1
    if canopy == "plank":
        k = int((cw + .2) / .3)
        for i in range(k):
            p.stage = 4 + .1 + .7 * i / k
            p.box(((cw + .2) / k * 1.02, L, .06), loc=(cx - cw / 2 - .1 + (i + .5) * (cw + .2) / k, yw - run / 2, (zh + zl) / 2 + .05),
                  rot=(ang, 0, 0), colour=mix(C["plank_dark"], C["plank"], .25 + .6 * ((i * 7) % 5) / 4), bevel=.008, wobble=.01)
    else:
        p.box((cw + .2, L, .08), loc=(cx, yw - run / 2, (zh + zl) / 2 + .06), rot=(ang, 0, 0),
              colour=lambda co, n: mix(C["roof_tile_dark"], C["roof_tile"], .4 + .5 * smooth(zl, zh, co.z)), bevel=.012,
              sag=.03)
        for i in range(3):
            p.stage = 4.2 + .2 * i
            f = (i + .5) / 3
            p.box((cw + .24, L / 3 * 1.1, .04), loc=(cx, yw - run * (1 - f), zl + (zh - zl) * f + .11),
                  rot=(ang - .08, 0, 0), colour=mix(C["roof_tile_dark"], C["roof_tile"], .5 + .3 * f), bevel=.01, wobble=.01)

    p.stage = 4.5   # the hoist beam out of the loft gable, with a rope and hook
    hbz = hz + .72
    p.box((.14, 1.05, .14), loc=(cx, yw - .35, hbz), colour=C["beam"], bevel=.012)
    p.limb((cx, yw - .05, hbz - .45), (cx, yw - .55, hbz - .05), .035, .035, seg=4, colour=C["beam"])
    p.cyl(.08, .08, .06, loc=(cx, yw - .78, hbz - .1), rot=(0, math.pi / 2, 0), seg=8, colour=C["plank_dark"])   # pulley
    p.limb((cx, yw - .82, hbz - .1), (cx, yw - .82, zl + .3), .012, .012, seg=4, colour=C["sack_tie"])
    p.cyl(.05, .0, .1, loc=(cx, yw - .82, zl + .25), seg=4, colour=C["iron"], smooth_shade=False)

    p.stage = 5
    # the big sign on the canopy edge: a player-colour board in a frame
    sz = zl + .3
    sw = min(1.5, w * .44)
    p.box((sw + .12, .06, .5), loc=(cx, yf - .2, sz), rot=(ang * .3, 0, 0), colour=C["beam"], bevel=.01)
    keep, p.player = p.player, True
    p.box((sw, .06, .38), loc=(cx, yf - .23, sz), rot=(ang * .3, 0, 0), colour=C["p_blue"], bevel=.01)
    p.player = keep
    # painted emblem: a crate and a bale side by side
    p.box((.22, .03, .2), loc=(cx - .2, yf - .27, sz), colour=C["plank"], wobble=0)
    p.box((.26, .03, .16), loc=(cx + .18, yf - .27, sz - .01), colour=C["sack"], wobble=0)

    # covered cart bay against the right end with the wagon inside
    bw = r.uniform(1.25, 1.4)
    bxx = xr + bw / 2 + .05
    bay_lo = 1.0
    for y in (cy - d / 2 + .05, cy + d / 2 - .05):
        p.box((.1, .1, bay_lo - .05), loc=(xr + bw, y, (bay_lo - .05) / 2), colour=C["beam"], bevel=.01)
    pr.side_lean_to_roof(p, xr + bw / 2 + .02, cy, bw + .05, d, z0 + 1.55, bay_lo, oh=.15,
                         kind="thatch" if roof == "tile" else "tile")
    p.box((.06, d - .1, .8), loc=(xr + bw, cy + .1, .4), colour=C["plank_dark"], wobble=0) if v % 3 == 0 else None
    sm.wagon(p, bxx, cy - .45, yaw=-math.pi / 2, L=1.5, w=.8)

    # hitching rail out front on the left: the caravan stands here to load
    hx, hy = xl + .75, yf - .75
    sm.hitching_rail(p, hx, hy, L=1.3)
    a.socket("caravan", (hx + .1, hy - .6, 0), yaw=math.pi / 2)
    p.box((.4, .3, .25), loc=(hx - .9, hy - .1, .12), colour=mix(C["plank_dark"], C["hide"], .3), bevel=.02) if v % 2 else \
        fs.trough(p, hx - .85, hy - .1, L=.8, kind="plank", yaw=math.pi / 2)

    # decoration on the porch: crates and bales (not goods piles)
    deco = [("crate", xl + .35, yw - .3), ("bale", xl + .9, yw - .25), ("crate", xr - .4, yw - .3)]
    for i, (kind, x, y) in enumerate(deco[: 2 + v % 2]):
        if kind == "crate":
            sm.crate(p, x, y, z=zp + .06, s=r.uniform(.36, .44), yaw=r.uniform(-.2, .2))
            if r.random() < .5:
                sm.crate(p, x + .03, y, z=zp + .06 + .34, s=.3, yaw=r.uniform(-.3, .3), dark=True)
        else:
            sm.bale(p, x, y, z=zp + .06, yaw=r.uniform(-.2, .2))
    kit.banner(p, xr + bw + .15, cy + d / 2 - .1, 0, C["p_blue"], h=r.uniform(1.9, 2.1))

    # eight goods piles on pallets: in on the left side, out in front on the right
    for i in range(4):
        st.pallet(a, f"in_{i}", xl - .6 - (i % 2) * .9, cy - .5 + (i // 2) * .95, yaw=0, size=.74)
    for i in range(4):
        st.pallet(a, f"out_{i}", cx + .8 + (i % 2) * .85, yf - .75 - (i // 2) * .85, yaw=0, size=.74)

    a.socket("door", (cx, yf - .5, 0))
    a.socket("entry", (cx, yf - 1.3, 0))
    pr.construction_site_at(p, cx, w, d, z0, hgt, cy=cy)
