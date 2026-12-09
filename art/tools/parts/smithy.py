"""Shared parts for the smiths and the trade house (batch 3, worker K): toolsmith, weaponsmith,
trade-house, caravan.

Everything draws through kit primitives into a Piece, so stage tags, weathering and the palette
rules apply as usual. Positions are kit metres (x right, y back, z up, front = -y). Callers set
p.stage before each call unless the helper says otherwise.
"""
import math
import kit
from kit import C, mix, mul, smooth
from mathutils import noise, Vector

SOOT = C["soot"]


def stone_col(co, n):
    return mix(C["stone_dark"], C["stone"], .4 + .6 * max(0.0, n.z) + .25 * noise.noise(co * 4 + kit.NOISE_OFS))


def dark_stone(co, n):
    """Sterner, darker rubble stone for the weaponsmith."""
    return mix(mul(C["stone_dark"], .82), C["stone_dark"], .35 + .5 * max(0.0, n.z) +
               .35 * noise.noise(co * 3.3 + kit.NOISE_OFS))


# ---------------------------------------------------------------- forge
def anvil(p, x, y, yaw=0.0, s=1.0):
    """The job prop: a big dark anvil with a horn on a squat log block. Top at about .62 * s."""
    p.cyl(.15 * s, .17 * s, .34 * s, loc=(x, y, .17 * s), seg=8,
          colour=lambda co, n: C["log_end"] if n.z > .9 else C["bark_dark"], smooth_shade=False)
    c, sn = math.cos(yaw), math.sin(yaw)
    z = .34 * s

    def iron(co, n):
        return mix(C["iron"], C["iron_light"], .55 * max(0.0, n.z) ** 4)
    p.box((.2 * s, .16 * s, .1 * s), loc=(x, y, z + .05 * s), rot=(0, 0, yaw), colour=C["iron"], bevel=.015)   # foot
    p.box((.12 * s, .1 * s, .1 * s), loc=(x, y, z + .14 * s), rot=(0, 0, yaw), colour=C["iron"])              # waist
    p.box((.36 * s, .15 * s, .1 * s), loc=(x, y, z + .23 * s), rot=(0, 0, yaw), colour=iron, bevel=.015)       # face
    hx, hy = x + c * .27 * s, y + sn * .27 * s
    p.cyl(.06 * s, .005, .2 * s, loc=(hx, hy, z + .23 * s), rot=(0, math.pi / 2, yaw), seg=6, colour=iron)    # horn
    # a hammer resting on the face
    p.box((.11 * s, .045 * s, .045 * s), loc=(x - c * .06 * s, y - sn * .06 * s - .02, z + .3 * s), rot=(0, 0, yaw + .5),
          colour=C["iron_bar"], wobble=0)
    p.limb((x - c * .04 * s, y - .02, z + .3 * s), (x - c * .04 * s + .14 * s, y - .17 * s, z + .3 * s), .014, .014,
           seg=4, colour=C["plank"])
    return z + .28 * s


def hearth(a, x, y, w=.9, d=.75, h=.62, hood=True, flue_h=1.6, bellows=True, big=False, move=0):
    """Stone forge hearth with live glowing coals (a.fire) and a sooty hood + flue going up.
    Stages: hearth 1 (base) / 3 (fire, hood), flue 4.5, bellows 5.
    move: _MOVE id for the bellows' top board and handle (they pump while working).
    Returns where the life-effect sockets go: {"fire": coals, "flue": top of the flue, "bellows": the
    bellows board (or where it would be)}."""
    p = a.p
    s0 = p.stage
    p.stage = max(s0, 1)
    p.box((w, d, h), loc=(x, y, h / 2), colour=stone_col, bevel=.04)
    p.stage = max(s0, 3)
    p.box((w * .7, d * .6, .06), loc=(x, y - d * .05, h + .01), colour=C["coal"], wobble=0)
    a.fire.sphere(.16 if not big else .2, loc=(x, y - d * .05, h + .03), scale=(1.5, 1.1, .45), u=8, vv=4,
                  colour=lambda co, n: mix(C["ember"], C["fire"], smooth(h, h + .08, co.z)), smooth_shade=True)
    a.fire(.6).box((w * .35, .04, .12), loc=(x, y - d / 2 - .01, h - .2), colour=C["ember"])   # glow through the tuyere hole
    if hood:
        ht = h + .55

        def hc(co, n):
            return mix(C["stone_dark"], SOOT, .3 + .55 * smooth(ht - .4, ht + .3, co.z))
        p.prism([(x - w / 2 - .02, y - d / 2 - .02, ht), (x + w / 2 + .02, y - d / 2 - .02, ht),
                 (x + w * .2, y - d * .05, ht + .45), (x - w * .2, y - d * .05, ht + .45)],
                (0, d * .55, 0), hc)
        for sx in (-1, 1):
            p.box((.1, .1, .58), loc=(x + sx * (w / 2 - .04), y - d / 2 + .04, h + .28), colour=C["beam"], wobble=0)
        p.box((w + .08, .1, .1), loc=(x, y - d / 2 + .02, ht - .02), colour=C["beam"], bevel=.01)
    p.stage = max(s0, 4.5)
    fw = .38 if not big else .55

    def fc(co, n):
        return mix(mix(C["stone_dark"], C["stone"], .5 + .3 * noise.noise(co * 4 + kit.NOISE_OFS)), SOOT,
                   .7 * smooth(h + flue_h - .5, h + flue_h + .3, co.z))
    p.box((fw, fw, flue_h), loc=(x, y + d * .15, h + .5 + flue_h / 2), colour=fc, bevel=.03)
    p.box((fw + .1, fw + .1, .08), loc=(x, y + d * .15, h + .5 + flue_h), colour=SOOT, bevel=.02)
    p.stage = max(s0, 5)
    bx = x - w / 2 - .32
    if bellows:   # leather bellows on the side of the hearth, nozzle into it
        p.prism([(bx - .22, y - .2, h - .05), (bx + .22, y - .2, h - .05), (bx + .3, y - .2, h + .08),
                 (bx - .3, y - .2, h + .1)], (0, .4, 0), C["leather"])
        m0, p.move = p.move, move
        p.box((.66, .44, .04), loc=(bx, y, h + .12), rot=(0, .12, 0), colour=C["plank_dark"], wobble=0)
        p.move = m0
        p.limb((bx + .25, y, h + .0), (x - w / 2 + .02, y, h - .1), .03, .025, seg=5, colour=C["iron"])
        for sx in (-1, 1):
            p.box((.06, .06, h - .05), loc=(bx + sx * .2, y, (h - .05) / 2), colour=C["plank_dark"], wobble=0)
        m0, p.move = p.move, move
        p.limb((bx - .3, y, h + .14), (bx - .55, y, h + .32), .02, .02, seg=4, colour=C["plank"])   # handle
        p.move = m0
    p.stage = s0
    return {"fire": (x, y - d * .05, h + .03), "flue": (x, y + d * .15, h + .5 + flue_h + .1),
            "bellows": (bx, y, h + .12)}


def quench_tub(p, x, y, r=.27, h=.26):
    p.cyl(r, r * .92, h, loc=(x, y, h / 2), seg=10,
          colour=lambda co, n: C["iron"] if abs(co.z - h * .2) < .03 or abs(co.z - h * .8) < .03 else C["plank_dark"])
    p.cyl(r * .9, r * .9, .02, loc=(x, y, h - .02), seg=10, colour=C["water_deep"], smooth_shade=False, ao=0)
    p.cyl(r + .01, r + .01, .03, loc=(x, y, h - .01), seg=10, colour=C["plank_dark"], smooth_shade=False)


def tongs(p, x, y, z, yaw=0.0):
    c, s = math.cos(yaw), math.sin(yaw)
    for k in (-1, 1):
        p.limb((x, y, z), (x + c * .3 + k * s * .03, y + s * .3 - k * c * .03, z + .02), .01, .008, seg=4, colour=C["iron"])


# ---------------------------------------------------------------- racks
def tool_rack(p, x, y, facing=-1, L=1.0, z=.5, h=.8, seed=0):
    """A board of pegs on a wall face (front facing -1 / back 1 = y faces, at wall y) hung with tools:
    saws, axes, hammers, a scythe blade. The toolsmith's wall."""
    s = facing
    p.box((L, .04, h), loc=(x, y + s * .03, z + h / 2), colour=C["plank_dark"], bevel=.01)
    kinds = ("saw", "axe", "hammer", "axe", "pick", "saw", "scythe")
    n = 4 if L < .9 else 5
    for i in range(n):
        k = kinds[(i + seed) % len(kinds)]
        tx = x - L / 2 + (i + .5) * L / n
        ty = y + s * .07
        zt = z + h - .12
        if k == "saw":
            p.box((.07, .02, .1), loc=(tx, ty, zt - .02), colour=C["plank"], wobble=0)
            p.box((.09, .02, .48), loc=(tx, ty - s * .01, zt - .32), colour=C["iron_light"], wobble=0)
        elif k in ("axe", "hammer", "pick"):
            p.limb((tx, ty, zt - .5), (tx, ty, zt + .02), .016, .016, seg=4, colour=C["plank"])
            if k == "axe":
                p.box((.16, .03, .12), loc=(tx + .06, ty, zt - .05), colour=C["iron_light"], bevel=.005)
            elif k == "hammer":
                p.box((.16, .05, .07), loc=(tx, ty, zt - .01), colour=C["iron_light"], wobble=0)
            else:
                p.limb((tx - .13, ty, zt - .08), (tx + .13, ty, zt - .04), .015, .008, seg=4, colour=C["iron_light"])
        else:   # scythe blade
            p.box((.38, .015, .05), loc=(tx, ty, zt - .1), rot=(0, .25, 0), colour=C["iron_light"], wobble=0)


def shield(p, x, y, z, yaw=0.0, r=.22, lean=0.0):
    """Round wooden shield, iron rim, player-colour boss. Faces -y rotated by yaw."""
    rot = (math.pi / 2 + lean, 0, yaw)
    p.cyl(r, r, .04, loc=(x, y, z), rot=rot, seg=10,
          colour=lambda co, n: mix(C["plank_dark"], C["plank"], .35 + .3 * noise.noise(co * 9)), smooth_shade=False)
    p.cyl(r + .015, r + .015, .025, loc=(x + math.sin(yaw) * .005, y - math.cos(yaw) * .005, z), rot=rot, seg=10,
          colour=C["iron"], smooth_shade=False)
    keep, p.player = p.player, True
    ox, oy = math.sin(yaw) * .03, -math.cos(yaw) * .03
    p.sphere(r * .4, loc=(x + ox, y + oy, z), scale=(1, .5, 1), rot=(0, 0, yaw), u=8, vv=4, colour=C["p_blue"])
    # painted stripes across the face
    p.box((r * 1.7, .012, .05), loc=(x + ox * .6, y + oy * .6, z), rot=(lean, 0, yaw), colour=C["p_blue"], wobble=0)
    p.player = keep


def weapon_rack(p, x, y, L=1.2, yaw=0.0, spears=5, shields=2, seed=0):
    """A free-standing A-frame rack: spears leaning on a rail and round shields hung on the front.
    Front faces -y (rotated by yaw)."""
    c, s = math.cos(yaw), math.sin(yaw)

    def at(u, v):
        return x + c * u - s * v, y + s * u + c * v
    for sx in (-1, 1):
        u = sx * L / 2
        a0, a1 = at(u, -.2), at(u, .2)
        top = at(u, 0)
        p.limb((a0[0], a0[1], 0), (top[0], top[1], 1.0), .03, .03, seg=4, colour=C["beam"])
        p.limb((a1[0], a1[1], 0), (top[0], top[1], 1.0), .03, .03, seg=4, colour=C["beam"])
    l0, l1 = at(-L / 2 - .05, 0), at(L / 2 + .05, 0)
    p.limb((l0[0], l0[1], .98), (l1[0], l1[1], .98), .03, .03, seg=4, colour=C["beam"])
    b0, b1 = at(-L / 2, .14), at(L / 2, .14)
    p.limb((b0[0], b0[1], .12), (b1[0], b1[1], .12), .025, .025, seg=4, colour=C["beam"])
    for i in range(spears):
        u = -L / 2 + .12 + i * (L - .24) / max(1, spears - 1)
        f = at(u + .04 * ((i + seed) % 3 - 1), .17)
        t = at(u, -.12)
        p.limb((f[0], f[1], .02), (t[0], t[1], 1.45), .016, .014, seg=4, colour=C["plank"])
        tip = at(u - .002, -.135)
        p.cyl(.035, .0, .16, loc=(tip[0], tip[1], 1.53), rot=(-.2 * c, .2 * s, 0), seg=4, colour=C["iron_light"],
              smooth_shade=False)
    for i in range(shields):
        u = -L / 2 + (i + .5) * L / shields
        sp = at(u, -.12)
        shield(p, sp[0], sp[1], .58, yaw=yaw, r=.23, lean=-.12)


def practice_dummy(p, x, y, yaw=0.0, lean=.08):
    """A straw-stuffed sack man on a post with a crossbar of arms: the weaponsmith's yard."""
    p.cyl(.045, .04, 1.4, loc=(x, y, .7), rot=(lean, 0, 0), seg=6, colour=C["beam"], smooth_shade=False)
    zt = 1.1
    off = math.sin(lean) * zt
    p.sphere(.2, loc=(x, y - off, zt - .12), scale=(1, .75, 1.35), u=8, vv=6,
             colour=lambda co, n: mix(C["sack"], C["thatch"], .3 + .3 * noise.noise(co * 6)))
    c, s = math.cos(yaw), math.sin(yaw)
    p.limb((x - c * .42, y - s * .42 - off, zt), (x + c * .42, y + s * .42 - off, zt), .035, .035, seg=5,
           colour=C["plank_dark"])
    p.sphere(.12, loc=(x, y - off * 1.25, zt + .3), u=8, vv=5, colour=C["sack"])
    p.box((.2, .04, .03), loc=(x, y - off * 1.25 - .1, zt + .3), colour=C["sack_tie"], wobble=0)   # rope across the face
    for sx in (-1, 1):   # straw sticking out of the arms
        p.cyl(.05, .0, .12, loc=(x + c * sx * .48, y + s * sx * .48 - off, zt), rot=(0, sx * math.pi / 2, yaw), seg=4,
              colour=C["thatch"], smooth_shade=False)


# ---------------------------------------------------------------- stone walls
def stone_walls(p, w, d, hgt, z0, cx=0.0, cy=0.0, colour=None, seed=0, open_front=None):
    """Solid rubble-stone walls with dressed quoins at the corners and a few proud stones. Stage: corners
    at p.stage, wall infill at 3. open_front: (x0, x1) gap in the front wall (open smithy bay)."""
    col = colour or dark_stone
    s0 = p.stage
    # quoins first (the 'frame' stage for a stone building)
    for sx in (-1, 1):
        for sy in (-1, 1):
            for i in range(int(hgt / .26)):
                big = i % 2 == 0
                p.box((.26 if big else .18, .18 if big else .26, .22),
                      loc=(cx + sx * (w / 2 - .07), cy + sy * (d / 2 - .07), z0 + .13 + i * .26),
                      colour=mix(C["stone"], C["stone_dark"], .2 + .25 * (i % 3)), bevel=.02, wobble=0)
    p.stage = max(s0, 3)
    th = .2
    if open_front is None:
        p.box((w - .1, d - .1, hgt), loc=(cx, cy, z0 + hgt / 2), colour=col, bevel=.02)
    else:
        x0, x1 = open_front
        p.box((w - .1, th, hgt), loc=(cx, cy + d / 2 - .05 - th / 2, z0 + hgt / 2), colour=col, bevel=.02)   # back
        for sx in (-1, 1):
            p.box((th, d - .1, hgt), loc=(cx + sx * (w / 2 - .05 - th / 2), cy, z0 + hgt / 2), colour=col, bevel=.02)
        fl = x0 - (cx - w / 2 + .05)
        if fl > .05:
            p.box((fl, th, hgt), loc=(cx - w / 2 + .05 + fl / 2, cy - d / 2 + .05 + th / 2, z0 + hgt / 2), colour=col,
                  bevel=.02)
        fr = (cx + w / 2 - .05) - x1
        if fr > .05:
            p.box((fr, th, hgt), loc=(x1 + fr / 2, cy - d / 2 + .05 + th / 2, z0 + hgt / 2), colour=col, bevel=.02)
    # a few proud stones break up the flat faces
    for i in range(10):
        side = i % 4
        t = ((i * 37 + seed * 13) % 17) / 17 - .5
        zz = z0 + .2 + ((i * 11 + seed * 5) % 9) / 9 * (hgt - .35)
        if side < 2:
            yy = cy + (-1 if side == 0 else 1) * (d / 2 - .03)
            xx = cx + t * (w - .5)
            if open_front and side == 0 and open_front[0] - .1 < xx < open_front[1] + .1:
                continue
            p.box((.2, .06, .12), loc=(xx, yy, zz), colour=mix(C["stone"], C["stone_dark"], .3), bevel=.015, wobble=.01)
        else:
            xx = cx + (-1 if side == 2 else 1) * (w / 2 - .03)
            p.box((.06, .2, .12), loc=(xx, cy + t * (d - .5), zz), colour=mix(C["stone"], C["stone_dark"], .3),
                  bevel=.015, wobble=.01)
    p.stage = s0


# ---------------------------------------------------------------- trade house
def crate(p, x, y, z=0.0, s=.42, yaw=0.0, dark=False):
    """Closed shipping crate with battens (decoration, not a good)."""
    base = C["plank_dark"] if dark else mix(C["plank"], C["plank_dark"], .4)
    p.box((s, s * .85, s * .8), loc=(x, y, z + s * .4), rot=(0, 0, yaw), colour=base, bevel=.012)
    c, sn = math.cos(yaw), math.sin(yaw)
    for k in (-1, 1):
        p.box((.04, s * .87, s * .82), loc=(x + c * k * s * .38, y + sn * k * s * .38, z + s * .4), rot=(0, 0, yaw),
              colour=C["beam"], wobble=0)


def bale(p, x, y, z=0.0, yaw=0.0, s=1.0):
    """A canvas-wrapped trade bale tied with rope (sack canvas, not wool or cloth)."""
    p.box((.5 * s, .36 * s, .32 * s), loc=(x, y, z + .16 * s), rot=(0, 0, yaw), bevel=.06,
          colour=lambda co, n: mix(C["sack"], C["sack_tie"], .15 + .2 * noise.noise(co * 7)))
    c, sn = math.cos(yaw), math.sin(yaw)
    for k in (-.25, .25):
        p.box((.035, .38 * s, .34 * s), loc=(x + c * k * .5 * s, y + sn * k * .5 * s, z + .16 * s), rot=(0, 0, yaw),
              colour=C["sack_tie"], wobble=0)


def hitching_rail(p, x, y, L=1.4, yaw=0.0):
    c, s = math.cos(yaw), math.sin(yaw)
    for k in (-1, 1):
        p.cyl(.05, .045, .8, loc=(x + c * k * L / 2, y + s * k * L / 2, .4), seg=6, colour=C["beam"], smooth_shade=False)
    p.limb((x - c * (L / 2 + .06), y - s * (L / 2 + .06), .72), (x + c * (L / 2 + .06), y + s * (L / 2 + .06), .72),
           .035, .035, seg=5, colour=C["plank_dark"])
    p.cyl(.06, .06, .03, loc=(x - c * L * .15, y - s * L * .15, .72), rot=(0, math.pi / 2, yaw), seg=6,
          colour=C["iron"])   # tie ring


def wagon(p, x, y, yaw=0.0, L=1.5, w=.85):
    """A covered-bay trade wagon: plank bed, four spoked-look wheels, a shaft. Along local x."""
    c, s = math.cos(yaw), math.sin(yaw)

    def at(u, v):
        return x + c * u - s * v, y + s * u + c * v
    zb = .42
    p.box((L, w, .08), loc=(x, y, zb), rot=(0, 0, yaw), colour=C["plank"], bevel=.01)
    for k in (-1, 1):
        sx, sy = at(0, k * (w / 2 - .03))
        p.box((L, .05, .22), loc=(sx, sy, zb + .14), rot=(0, 0, yaw), colour=C["plank_dark"], wobble=0)
        for u in (-L * .32, L * .32):
            wx, wy = at(u, k * (w / 2 + .06))
            p.cyl(.3, .3, .06, loc=(wx, wy, .3), rot=(math.pi / 2, 0, yaw), seg=10, colour=C["beam"], smooth_shade=False)
            p.cyl(.08, .08, .1, loc=(wx, wy, .3), rot=(math.pi / 2, 0, yaw), seg=6, colour=C["iron"])
    for k in (-1, 1):
        sx, sy = at(L / 2, k * .2)
        ex, ey = at(L / 2 + .8, k * .12)
        p.limb((sx, sy, zb), (ex, ey, .12), .025, .025, seg=4, colour=C["plank_dark"])
