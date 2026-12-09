"""Headquarters: the settlement's first building. One huge start depot with the first settlers' quarters.

Silhouette: a long, tall hall (the quarters) on a high fieldstone base, long side to the camera, with
a steep roof whose gable ends carry crossed horn boards. A square stone watchtower with a timber top
and a pointed roof stands at its left end and flies the big player flag: no other building has a
tower, so the HQ reads from across the map. In the middle of the front a gabled porch shelters the
double door, with a player-colour board above it. On the right an open storehouse wing (one long
lean-to with pallets inside) and a fenced yard of pallets in front show that it stores goods.
Two chimneys: people live here. Front = -y.

Goods piles: 14 pallets (4 under the wing, 10 in the yard), like the level 2 depot (storage 400).
The HQ starts finished, but it still has construction stages so the checks and a future rebuild work.
"""
import math
import kit
from kit import C, mix, mul, smooth
from parts import settlement as st
from parts import farmstead as fs
from parts import producers as pr
from parts import smithy as sm

META = {
    "id": "hq",
    "kind": "building",
    "size": "large",
    "variants": 6,
    "name": "Headquarters",
    # life effects (ASSET_SPEC): the warm heart of the settlement at night. Two flickering lanterns on
    # the porch posts pool light on the steps, hearth smoke from the big chimney (one chimney smokes)
    "effects": {"smoke_0": {"kind": "hearth", "rate": 1.1}, "glow_0": {"radius": 1.6}},
}


def horns(p, x, cy, d, z_ridge, rise, side):
    """Crossed boards over a gable end (x = the gable's plane): the old longhall mark."""
    ang = math.atan2(rise, d / 2)
    L = .75
    for s in (-1, 1):
        y = cy + s * .16
        p.box((.07, L, .1), loc=(x + side * .05, y + s * L / 2 * math.cos(ang) * .55,
                                  z_ridge + L / 2 * math.sin(ang) * .55),
              rot=(-s * (math.pi / 2 - ang) * .9, 0, 0), colour=C["beam"], bevel=.01)


def build(a):
    p, r, v = a.p, a.rng, a.variant
    roof = ("thatch", "tile", "thatch", "tile", "thatch", "tile")[v % 6]
    upper = ("timber", "plank", "timber", "timber", "plank", "timber")[v % 6]
    wing_roof = ("plank", "plank", "tile", "plank", "tile", "plank")[v % 6]
    a.mirror = v % 2 == 1
    player = C["p_blue"]

    # The hall
    w, d = r.uniform(4.0, 4.25), r.uniform(2.15, 2.3)
    cx, cy = -.15, .55
    z0 = .28
    base = r.uniform(.62, .7)        # fieldstone lower storey
    hgt = r.uniform(1.15, 1.25)      # timber upper wall
    rise = r.uniform(1.35, 1.5)      # steep roof
    xl, xr = cx - w / 2, cx + w / 2
    yw = cy - d / 2
    top = z0 + base + hgt

    # Tower at the left end, a little forward of the hall's back
    tw = r.uniform(1.0, 1.08)
    tx, ty = xl - tw / 2 + .12, cy - .1
    th_stone = r.uniform(2.7, 2.85)
    th_wood = .85

    # Storehouse wing on the right
    ww, wd = r.uniform(1.55, 1.7), d - .15
    wx = xr + ww / 2 + .02

    # ---- 1 foundation: plinths, the porch deck, steps
    p.stage = 1
    st.plinth(p, w + .3, d + .3, z0, cx=cx, cy=cy)
    st.plinth(p, tw + .2, tw + .2, z0 + .05, cx=tx, cy=ty)
    p.box((ww, wd, .06), loc=(wx, cy, .03),
          colour=lambda co, n: mix(C["plank_dark"], C["plank"], .5 + .4 * kit.noise.noise(co * 3)), wobble=0)
    pw, pd = 1.35, .75               # porch
    for k in range(2):
        p.box((pw + .1 - k * .2, .3, .1 + k * .1), loc=(cx, yw - pd - .1 + k * .25, .05 + k * .05),
              colour=C["stone"], bevel=.02)

    # ---- 2 frame: tower corner stones start, the wing's posts, porch posts, upper-floor beam
    p.stage = 2
    for k in (-1, 1):
        p.box((.13, .13, 1.25), loc=(cx + k * (pw / 2 - .05), yw - pd + .05, z0 + .62), colour=C["beam"], bevel=.015)
    for x in (xr + .1, xr + ww * .5, xr + ww - .05):
        p.box((.13, .13, 1.4), loc=(x, cy - wd / 2 + .05, .7), colour=C["beam"], bevel=.015)
    p.box((ww + .1, .13, .13), loc=(wx, cy - wd / 2 + .05, 1.38), colour=C["beam"], bevel=.015)
    p.box((w + .3, d + .3, .1), loc=(cx, cy, z0 + base + .02), colour=C["beam"], bevel=.02)

    # ---- 3 walls: stone lower storey, timber or plank upper storey, the tower, gables, door, windows
    p.stage = 3
    sm.stone_walls(p, w, d, base, z0, cx=cx, cy=cy, colour=sm.stone_col, seed=v)
    if upper == "timber":
        kit.timber_walls(p, w, d, hgt, z0 + base + .06, cx=cx, cy=cy, braces=True)
    else:
        fs.board_walls(p, w, d, hgt, z0 + base + .06, cx=cx, cy=cy)
    gcol = C["plaster"] if upper == "timber" else C["plank"]
    kit.gable_end(p, w, d, rise, top + .06, gcol, cx=cx, cy=cy)
    # tower: stone shaft, then a timber room on top with small windows
    sm.stone_walls(p, tw, tw, th_stone, z0 + .05, cx=tx, cy=ty, colour=sm.stone_col, seed=v + 7)
    zt = z0 + .05 + th_stone
    p.box((tw + .22, tw + .22, .1), loc=(tx, ty, zt + .02), colour=C["beam"], bevel=.02)
    kit.timber_walls(p, tw + .08, tw + .08, th_wood, zt + .07, cx=tx, cy=ty, braces=False)
    st.window(a, tx, ty - (tw + .08) / 2, zt + .07 + th_wood * .55, "front", shutter=False, w=.22, h=.24)
    st.window(a, tx - (tw + .08) / 2, ty, zt + .07 + th_wood * .55, "left", w=.22, h=.24)
    st.window(a, tx, ty - tw / 2, z0 + .05 + th_stone * .55, "front", shutter=False, w=.14, h=.3)   # arrow slit
    # wing back and end walls (the front stays open on the goods)
    p.box((ww, .07, 1.25), loc=(wx, cy + wd / 2 - .03, .66), colour=mix(C["plank_dark"], C["plank"], .45), bevel=.01)
    p.box((.07, wd, .9), loc=(xr + ww - .02, cy, .5), colour=mix(C["plank_dark"], C["plank"], .55), bevel=.01)
    # double door under the porch
    for k in (-1, 1):
        p.box((.36, .08, .95), loc=(cx + k * .19, yw - .035, z0 + .48), colour=C["door"], bevel=.015, wobble=0)
        p.box((.05, .04, .05), loc=(cx + k * .06, yw - .09, z0 + .5), colour=C["iron"])
    p.box((.86, .07, 1.02), loc=(cx, yw - .01, z0 + .51), colour=C["beam"], wobble=0)
    # windows: small ones in the stone storey, a row in the upper storey (the quarters glow at night)
    zu = z0 + base + .06 + hgt * .52
    for f in (-.36, -.2, .2, .36):
        st.window(a, cx + f * w, yw, zu, "front", shutter=player if v % 3 == 0 else None, box=(v + int(f * 10)) % 2 == 0)
    for f in (-.33, .33):
        st.window(a, cx + f * w, yw - .05, z0 + base * .55, "front", shutter=False, w=.22, h=.2)
    st.window(a, xr, cy + .3, zu, "right")
    # porch gable over the door
    fs.gable_tri_y(p, pw, z0 + 1.25, .5, yw - pd + .02, gcol, cx=cx, thick=.07)
    p.box((pw + .12, .14, .14), loc=(cx, yw - pd + .05, z0 + 1.25), colour=C["beam"], bevel=.015)

    # ---- 4 roofs from the eaves up, then the chimneys
    p.stage = 4
    kit.gable_roof(p, w, d, rise, top + .06, oh=r.uniform(.3, .36), kind=roof, cx=cx, cy=cy)
    fs.gable_roof_y(p, pw, pd + .2, .5, z0 + 1.25, oh=.14, kind="tile" if roof == "tile" else "thatch",
                    cx=cx, cy=yw - (pd - .2) / 2)
    pr.side_lean_to_roof(p, wx, cy, ww + .1, wd + .1, top - .15, 1.45, oh=.15, kind=wing_roof)
    # tower roof: a tall four-sided spire
    p.stage = 4.3
    sh = 1.45
    p.cyl((tw + .38) * .74, 0, sh, loc=(tx, ty, zt + .07 + th_wood + sh / 2), rot=(0, 0, math.pi / 4), seg=4,
          colour=lambda co, n: mix(C["roof_tile_dark"] if roof == "tile" else C["thatch_dark"],
                                   C["roof_tile"] if roof == "tile" else C["thatch"],
                                   .3 + .6 * smooth(zt, zt + 2.0, co.z)),
          smooth_shade=False)
    p.stage = 4.6
    st.chimney(p, cx - w * .28, cy + .35, top + .06, rise + .45)
    a.socket("smoke_0", (cx - w * .28, cy + .35, top + .06 + rise + .45 - .18))
    st.chimney(p, cx + w * .3, cy + .3, top + .06, rise + .35, s=.28)

    # ---- 5 finishing: horn boards, flag, sign, pallets, fence, props
    p.stage = 5
    for x, side in ((xl, -1), (xr, 1)):
        horns(p, x, cy, d, top + .06 + rise, rise, side)
    # the big flag on the tower: the HQ's mark
    fz = zt + .07 + th_wood + sh - .1
    p.cyl(.04, .035, 1.4, loc=(tx, ty, fz + .7), seg=6, colour=C["plank_dark"])
    p.sphere(.06, loc=(tx, ty, fz + 1.42), colour=C["log_end"], u=6, vv=4)
    keep, p.player = p.player, True
    p.box((.62, .035, .42), loc=(tx + .34, ty, fz + 1.12), rot=(0, 0, .12), colour=player, bevel=.01)
    p.box((.24, .035, .42), loc=(tx + .74, ty - .05, fz + 1.1), rot=(0, 0, -.22), colour=mul(player, .85))
    # the board over the porch
    p.box((.9, .06, .3), loc=(cx, yw - pd - .02, z0 + 1.08), colour=player, bevel=.015)
    p.player = keep
    p.box((.98, .05, .05), loc=(cx, yw - pd - .05, z0 + 1.25), colour=C["beam"])
    p.box((.2, .03, .16), loc=(cx - .18, yw - pd - .07, z0 + 1.08), colour=C["plank"], wobble=0)   # crate
    # porch lanterns: an iron bracket out of the front of each post, a small cage with a live flame
    for k in (-1, 1):
        lx, ly, lz = cx + k * (pw / 2 - .05), yw - pd - .06, z0 + .98
        p.box((.03, .14, .03), loc=(lx, ly + .02, lz + .16), colour=C["iron"], wobble=0)                # bracket
        p.box((.13, .13, .03), loc=(lx, ly - .06, lz + .1), colour=C["iron"], wobble=0)                 # cap
        p.cyl(.035, .0, .05, loc=(lx, ly - .06, lz + .14), seg=4, colour=C["iron"], smooth_shade=False)
        for sx in (-1, 1):
            for sy in (-1, 1):
                p.box((.015, .015, .16), loc=(lx + sx * .055, ly - .06 + sy * .055, lz), colour=C["iron"], wobble=0)
        p.box((.12, .12, .025), loc=(lx, ly - .06, lz - .09), colour=C["iron"], wobble=0)               # base
        a.fire(.8).box((.08, .08, .12), loc=(lx, ly - .06, lz), colour=C["fire"], wobble=0)             # flame (_FIRE)
    a.socket("glow_0", (cx, yw - pd - .3, 0))
    p.box((.22, .03, .14), loc=(cx + .16, yw - pd - .07, z0 + 1.07), colour=C["sack"], wobble=0)   # sack

    # goods: 4 pallets under the wing, 10 in the fenced yard in front
    for i in range(4):
        st.pallet(a, f"out_{i}", xr + .45 + (i % 2) * .75, cy - .35 + (i // 2) * .8, size=.66)
    yard = []
    yy = (yw - .95, yw - 1.85)
    for row, y in enumerate(yy):
        for x in (-2.35, -1.5, 1.2, 2.05, 2.9):
            yard.append((x + (.25 if row else 0), y))
    for j, (x, y) in enumerate(yard):
        st.pallet(a, f"out_{4 + j}", cx + x, y, size=.72, yaw=r.uniform(-.06, .06))
    fy = yw - 2.4
    fl, fr = cx - 2.95, cx + 3.55
    st.fence(p, fl, yw - .2, fl, fy)
    st.fence(p, fr, cy - wd / 2 - .1, fr, fy)
    st.fence(p, fl, fy, cx - .75, fy)
    st.fence(p, cx + .75, fy, fr, fy)
    for gx in (cx - .75, cx + .75):   # gate posts
        p.box((.13, .13, 1.0), loc=(gx, fy, .5), colour=C["beam"], bevel=.015)

    # props: barrels and a bench by the door, a cart by the wing
    for k in range(1 + v % 3):
        st.barrel(p, cx - pw / 2 - .3 - k * .33, yw - .3, s=r.uniform(.9, 1.05))
    st.bench(p, cx + pw / 2 + .45, yw - .25, L=.65)
    if v % 2 == 0:
        st.handcart(p, xr + ww + .45, cy + .55, yaw=-math.pi / 2 + r.uniform(-.2, .2))

    a.socket("door", (cx, yw - pd - .35, 0))
    a.socket("entry", (cx, fy - .3, 0))
    pr.construction_site_at(p, cx, w, d, z0, top + rise - z0, cy=cy)
