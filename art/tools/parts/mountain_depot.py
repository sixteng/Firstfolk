"""Mountain depot levels 0..1 (batch 7, worker W): the small depot that only stands on mountains.

A rugged stone-and-timber waystation in the depot family: dry-stone store walls with big corner
quoins and timber gables, a steep slate or shingle roof held down by weight poles and stones, a
sheltered loading porch with the goods pallets under it, a pack-frame rack on the back wall, a stone
chimney, and a cairn with the player pennant by the path. It sits on a rough rock-and-dry-stone
footing of its own so it looks bedded into the mountain (it often stands high on a terrace).

Family marks shared with depot-0..2: the player-colour sign board under the eaves (front and back),
the porters' bench, a hand cart, the hanging yard lantern, goods pallets, a loading hatch on a gable.
What keeps it apart: no plank shed or open bays (lowland depot), no adit, rails or spoil (mines), no
block stacks or hoist (quarry).

Level 0: store + porch, 2 pallets under the porch + 2 in the side yard (4, storage 40).
Level 1: wider and taller store plus a second stone shed on the far gable, 3 porch + 3 yard (6, storage 80).
Kit metres: x right, y back, z up, front (door) = -y.
"""
import math
import random
import kit
from kit import C, mix, mul, smooth
from mathutils import noise, Vector
from parts import settlement as S
from parts import life
from parts import nature
from parts import yards as Y

LEVELS = {
    0: dict(W=(2.45, 2.6), D=1.75, cy=.55, hgt=(1.2, 1.3), z0=.34, porch=1.0, door_x=-.62,
            porch_pal=[.28, .92], yard=[(1.82, -.55), (1.82, .38)], pal=.6, shed=None, entry=-2.25),
    1: dict(W=(3.05, 3.15), D=1.9, cy=.6, hgt=(1.5, 1.58), z0=.38, porch=1.05, door_x=-.9,
            porch_pal=[-.05, .6, 1.24], yard=[(2.1, -.75), (2.1, .15), (2.1, 1.0)], pal=.6,
            shed=dict(w=1.05, d=1.45, hgt=1.05), entry=-2.3),
}

SLATE = (mul(C["stone_dark"], .62), mix(C["stone_dark"], C["iron"], .35))
SHINGLE = (C["bark_dark"], mix(C["plank_dark"], C["bark"], .5))


# ---------------------------------------------------------------- colours
def drystone(z0, seed):
    """Dry-stone walling: grey courses with darker joints, a little moss low down and on the tops."""
    off = Vector((seed * .37, seed * .11, 0))

    def col(co, n):
        k = noise.noise(co * 4.2 + off)
        joint = .5 + .5 * math.sin(co.z * 34 + 2.2 * noise.noise(co * 2.0 + off))
        c = mix(C["stone_dark"], C["stone"], .28 + .35 * k + .25 * smooth(.25, .9, joint) + .25 * max(0, n.z))
        c = mix(c, C["dirt"], .35 * smooth(z0 + .35, z0, co.z))
        return mix(c, C["moss"], .3 * smooth(.25, .6, noise.noise(co * 2.2 + off + Vector((5, 1, 3)))) * smooth(z0 + .5, z0, co.z))
    return col


def rock_footing_col(seed):
    off = Vector((seed * .73, 0, seed * .21))

    def col(co, n):
        k = noise.noise(co * 2.6 + off)
        c = mix(C["stone_dark"], C["stone"], .15 + .4 * max(0, n.z) + .25 * k)
        if n.z > .5:
            c = mix(c, C["moss"], .5 * smooth(.55, .95, n.z + .4 * k))
        return c
    return col


# ---------------------------------------------------------------- pieces
def footing(p, r, x0, x1, y0, y1, h, seed):
    """The rough base: a dry-stone platform with batter, boulders bedded round its foot."""
    cx, cy, w, d = (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0
    p.box((w, d, h), loc=(cx, cy, h / 2 - .03), colour=drystone(0, seed), bevel=.05, wobble=.02)
    p.box((w + .14, d + .14, h * .45), loc=(cx, cy, h * .22 - .03), colour=drystone(0, seed + 1), bevel=.04, wobble=.02)
    col = rock_footing_col(seed)
    spots = [(x0, y0), (x1, y0), (x0, y1), (x1, y1), (cx + w * .22, y0), (x0, cy), (x1, cy + d * .1), (cx - w * .2, y1)]
    for i, (bx, by) in enumerate(spots):
        rr = r.uniform(.2, .3) if i < 4 else r.uniform(.14, .2)
        nature.blob(p, (bx + r.uniform(-.08, .08), by + r.uniform(-.06, .06), .02), rr, col,
                    scale=(r.uniform(1.1, 1.4), r.uniform(.9, 1.2), r.uniform(.6, .85)), ico=1, jitter=.2,
                    seed=r.randrange(1000), floor=-.05, smooth_shade=False)


def stone_walls(p, r, w, d, hgt, z0, cx, cy, seed):
    """Dry-stone walls: a rough core, big quoins at the corners, odd stones standing proud of the faces."""
    p.box((w, d, hgt), loc=(cx, cy, z0 + hgt / 2), colour=drystone(z0, seed), bevel=.03, wobble=.015)
    n = int(hgt / .24)
    for sx in (-1, 1):
        for sy in (-1, 1):
            for i in range(n):
                big = (i + (sx > 0)) % 2 == 0
                p.box((.3 if big else .2, .2 if big else .3, .21),
                      loc=(cx + sx * (w / 2 - .08), cy + sy * (d / 2 - .08), z0 + .12 + i * .24),
                      colour=mix(C["stone"], C["stone_dark"], .2 + .2 * ((i + sy) % 3)), bevel=.02, wobble=0)
    # proud stones on the long faces and the gable walls (cheap: 12 tris each)
    for face in ("front", "back", "left", "right"):
        long_ = face in ("front", "back")
        span = (w if long_ else d) - .55
        for k in range(4 if long_ else 3):
            t = r.uniform(-.5, .5) * span
            z = z0 + r.uniform(.15, hgt - .15)
            s = (r.uniform(.16, .26), .05, r.uniform(.09, .14))
            colr = mix(C["stone"], C["stone_dark"], r.uniform(0, .5))
            if face == "front":
                p.box(s, loc=(cx + t, cy - d / 2 - .015, z), colour=colr, wobble=0)
            elif face == "back":
                p.box(s, loc=(cx + t, cy + d / 2 + .015, z), colour=colr, wobble=0)
            else:
                sx = -1 if face == "left" else 1
                p.box((s[1], s[0], s[2]), loc=(cx + sx * (w / 2 + .015), cy + t, z), colour=colr, wobble=0)


def weighted_roof(p, r, w, d, rise, z0, kind, cx=0.0, cy=0.0, oh=.28):
    """Steep slab roof (slate or shingle) laid in courses from the eave up, with a weight pole and a
    row of round stones on each slope: the mountain way to keep a roof on in a gale."""
    lo, hi = SLATE if kind == "slate" else SHINGLE
    ang = math.atan2(rise, d / 2)
    L = (d / 2 + oh) / math.cos(ang)
    th = .1

    def rc(co, n):
        t = smooth(z0 - oh, z0 + rise, co.z)
        c = mix(lo, hi, .25 + .6 * t + .2 * noise.noise(Vector((co.x * 6, co.y, co.z * 6))))
        m = smooth(.1, .5, noise.noise(co * 1.6 + Vector((4.0, 2.0, 7.0)))) * (1 - t) * kit.WEATHER["moss"]
        return mix(c, C["moss"], m * 1.4 * kit.WEATHER["amount"])
    s0 = p.stage
    courses = 5
    for side in (-1, 1):
        p.stage = s0
        y = cy + side * (L / 2 * math.cos(ang))
        z = z0 + rise - L / 2 * math.sin(ang)
        p.box((w + 2 * oh, L, th), loc=(cx, y, z + th / 2), rot=(-side * ang, 0, 0), colour=rc, bevel=.012,
              sag=kit.WEATHER["roof_sag"] * .5)
        for i in range(courses):
            p.stage = s0 + .1 + .6 * (courses - 1 - i) / courses
            dist = L * ((i + .5) / courses - .5)
            yc = y + side * math.cos(ang) * dist
            zc = z - math.sin(ang) * dist + th * .75
            # each course in two or three uneven runs, so the edge line steps like real slates
            xs = [-(w / 2 + oh), r.uniform(-.4, .4) * w / 2, w / 2 + oh]
            for a_, b_ in zip(xs, xs[1:]):
                p.box((b_ - a_ + .02, L / courses * 1.12, .045), loc=(cx + (a_ + b_) / 2, yc, zc),
                      rot=(-side * (ang - .1), r.uniform(-.02, .02), 0), colour=rc, wobble=.01)
        # weight pole about a third up from the eave, and stones sitting on it
        p.stage = s0 + .85
        dist = -L * .18
        yp = y + side * math.cos(ang) * dist + side * math.sin(ang) * .12
        zp = z - math.sin(ang) * dist + .12
        p.cyl(.05, .05, w + 2 * oh - .1, loc=(cx, yp, zp), rot=(0, math.pi / 2, 0), seg=6, colour=C["bark"],
              smooth_shade=False)
        n = 4 if w < 2.8 else 5
        for k in range(n):
            sx = cx + (k - (n - 1) / 2) * (w + 2 * oh - .5) / (n - 1) + r.uniform(-.08, .08)
            s = r.uniform(.11, .15)
            p.sphere(s, loc=(sx, yp - side * .07, zp + .06), scale=(1.2, 1, .75), u=6, vv=4,
                     colour=mix(C["stone"], C["stone_dark"], r.uniform(.1, .5)))
    p.stage = s0 + .9
    p.box((w + 2 * oh + .04, .2, .09), loc=(cx, cy, z0 + rise + .05), colour=mul(lo, .85), wobble=.01)  # ridge board
    p.stage = s0


def porch_roof(p, x0, x1, y_wall, y_front, z_wall, z_front, kind):
    """Single-slope porch roof from the store wall out over the posts."""
    lo, hi = SLATE if kind == "slate" else SHINGLE
    run, drop = y_wall - y_front + .25, z_wall - z_front
    ang = math.atan2(drop, run)
    L = math.hypot(run, drop)
    yc, zc = (y_wall + y_front - .25) / 2, (z_wall + z_front) / 2 - .02
    p.box((x1 - x0, L, .07), loc=((x0 + x1) / 2, yc, zc), rot=(ang, 0, 0),
          colour=lambda co, n: mix(lo, hi, .35 + .3 * noise.noise(Vector((co.x * 6, co.y, co.z * 6)))), bevel=.01,
          sag=kit.WEATHER["roof_sag"] * .4)
    for t in (.3, .75):   # two slate courses
        y = y_wall + (y_front - .25 - y_wall) * t
        z = z_wall - drop * (t + .12) + .05
        p.box((x1 - x0 + .03, L * .36, .035), loc=((x0 + x1) / 2, y, z), rot=(ang - .05, 0, 0), colour=hi, wobble=.01)


def pack_frames(p, x, y, z0, n, r, facing=1):
    """A rail on the wall with porters' pack frames (wooden back-carriers with straps) hanging on it.
    z0 = the ground at the wall's foot."""
    zt, zb = z0 + .74, z0 + .06
    p.box((n * .42 + .2, .06, .06), loc=(x, y + facing * .05, zt), colour=C["beam"], wobble=0)
    for k in range(n):
        fx = x + (k - (n - 1) / 2) * .42
        lean = facing * (.13 + r.uniform(0, .04))
        for sx in (-1, 1):   # the two uprights, splayed a little at the foot
            p.limb((fx + sx * .12, y + facing * .06, zt), (fx + sx * .15, y + lean, zb), .022, .02, seg=4,
                   colour=C["plank_dark"])
        for t in (.2, .65):
            z = zt - (zt - zb) * t
            p.box((.32, .03, .035), loc=(fx, y + facing * .07 + (lean - facing * .06) * t, z),
                  colour=C["plank"], wobble=0)
        for sx in (-1, 1):   # shoulder straps
            p.box((.05, .02, .45), loc=(fx + sx * .06, y + facing * .1 + lean * .4, zt - .25), colour=C["leather"],
                  wobble=0)
        if k % 2 == 0:   # a tied bundle still on one of them
            kit.sack(p, (fx, y + lean + facing * .16, zb + .1), s=.7, yaw=r.uniform(-.3, .3))


def cairn(p, r, x, y, player):
    """A way-marker cairn: stacked flat stones with a pole and the player pennant (double flag: reads
    from every turn)."""
    z = 0.0
    for i, s in enumerate((.36, .3, .24, .18, .13)):
        h = s * .55
        p.sphere(s, loc=(x + r.uniform(-.03, .03), y + r.uniform(-.03, .03), z + h * .45),
                 scale=(1, r.uniform(.85, 1.05), .55), rot=(0, 0, r.uniform(0, 3)), u=7, vv=4,
                 colour=mix(C["stone"], C["stone_dark"], .15 + .2 * (i % 2)))
        z += h * .85
    Y.ridge_pennant(p, x, y, z - .05, player, h=1.1)


def shed(a, r, x, cy, w, d, hgt, z0, kind, seed, side):
    """Second store (level 1): a low dry-stone shed against a gable, plank door to the front, its own
    small weighted roof."""
    p = a.p
    p.stage = 1
    p.box((w + .2, d + .2, z0), loc=(x, cy, z0 / 2 - .03), colour=drystone(0, seed + 7), bevel=.04, wobble=.02)
    p.stage = 3
    stone_walls(p, r, w, d, hgt, z0, x, cy, seed + 5)
    gx = x + side * (w / 2 + .02)            # plank door in the outer gable wall
    p.box((.07, .6, .84), loc=(gx, cy, z0 + .42), colour=C["beam"], wobble=0)
    p.box((.08, .5, .76), loc=(gx + side * .02, cy, z0 + .38), colour=C["plank_dark"], bevel=.015, wobble=0)
    p.box((.04, .05, .05), loc=(gx + side * .06, cy + .15, z0 + .4), colour=C["iron"], wobble=0)
    Y.back_window(a, x, cy + d / 2, z0 + hgt * .6, w=.2, h=.2, shutter=False)
    p.stage = 4
    weighted_roof(p, r, w, d, d / 2 * .95, z0 + hgt, kind, cx=x, cy=cy, oh=.18)


# ---------------------------------------------------------------- the depot
def build(a, level):
    p, r, v = a.p, a.rng, a.variant
    L = LEVELS[level]
    roof = ("slate", "shingle", "slate", "slate", "shingle", "slate")[v % 6]
    gable_wood = v % 3 != 1          # timber gables; every third variant has stone right up to the ridge
    a.mirror = v % 2 == 1
    player = C["p_blue"]
    W, D, cy, z0 = r.uniform(*L["W"]), L["D"], L["cy"], L["z0"]
    hgt = r.uniform(*L["hgt"])
    rise = D / 2 * r.uniform(1.15, 1.3)         # steep: snow slides off
    front, back = cy - D / 2, cy + D / 2
    pd = L["porch"]
    py = front - pd                               # porch post line
    seed = a.seed % 997
    top = z0 + hgt
    dx = L["door_x"]
    sh = L["shed"]
    shx = -W / 2 - sh["w"] / 2 - .02 if sh else 0

    # ---- 1 footing: rough rock and dry-stone platform under store and porch, steps up to the porch
    p.stage = 1
    footing(p, r, -W / 2 - .12, W / 2 + .12, py - .18, back + .14, z0, seed)
    p.box((W - .05, pd + .05, .04), loc=(0, (front + py) / 2, z0 + .01),
          colour=lambda co, n: mix(C["stone"], C["stone_dark"], .3 + .4 * noise.noise(co * 3.5)), wobble=0)  # flagstones
    for i in range(2):   # two stone steps in front of the door
        sz = z0 * (2 - i) / 3
        p.box((.78, .26, sz), loc=(dx, py - .3 - .22 * (1 - i), sz / 2), colour=C["stone"], bevel=.025)

    # ---- 2 frame: corner quoins go up with the walls (stage 3); here the porch posts and beam
    p.stage = 2
    pz = top - .32
    px = [-W / 2 + .1, (dx + L["porch_pal"][0]) / 2 + .05, W / 2 - .1]
    for x in px:
        p.box((.14, .14, pz - z0), loc=(x, py + .05, z0 + (pz - z0) / 2), colour=C["beam"], bevel=.02)
        p.box((.2, .2, .08), loc=(x, py + .05, z0 + .03), colour=C["stone_dark"], wobble=0)   # post stone
    p.box((W + .1, .14, .14), loc=(0, py + .05, pz), colour=C["beam"], bevel=.02)
    for x in (px[0], px[-1]):
        for s in (-1, 1):
            if (x < 0 and s < 0) or (x > 0 and s > 0):
                continue
            p.box((.06, .06, .5), loc=(x + s * .17, py + .05, pz - .2), rot=(0, s * .8, 0), colour=C["beam"], bevel=.008)
    p.box((W + .3, .14, .14), loc=(0, front - .02, top + .02), colour=C["beam"], bevel=.02)   # wall plate
    p.box((W + .3, .14, .14), loc=(0, back + .02, top + .02), colour=C["beam"], bevel=.02)

    # ---- 3 walls: dry-stone store, door, small windows, gables
    p.stage = 3
    stone_walls(p, r, W, D, hgt, z0, 0, cy, seed)
    S.door(a, dx, front - .02, z0, w=.5, h=.84)
    p.box((.72, .1, .1), loc=(dx, front - .06, z0 + .92), colour=C["beam"], wobble=0)          # lintel
    S.window(a, W * .12 if level else W * .05, front, z0 + hgt * .62, "front", shutter=None, w=.22, h=.22)
    S.window(a, -W / 2, cy + .2, z0 + hgt * .6, "left", w=.22, h=.22)
    Y.back_window(a, W * .32, back, z0 + hgt * .62, w=.22, h=.22)
    if gable_wood:
        kit.gable_end(p, W, D, rise, top, C["plank_dark"], cy=cy)
        for sx in (-1, 1):   # timber framing on the gable boards
            p.box((.06, .08, rise * .8), loc=(sx * (W / 2 + .01), cy, top + rise * .4), colour=C["beam"], wobble=0)
    else:
        kit.gable_end(p, W, D, rise, top, mix(C["stone_dark"], C["stone"], .5), cy=cy)
    if sh:
        shed(a, r, shx, cy + .1, sh["w"], sh["d"], sh["hgt"], z0 * .7, roof, seed, -1)
        p.stage = 3

    # ---- 4 roofs from the eaves up, chimney at 4.5
    p.stage = 4
    weighted_roof(p, r, W, D, rise, top, roof, cy=cy, oh=.26)
    p.stage = 4.2
    porch_roof(p, -W / 2 - .2, W / 2 + .2, front + .05, py, top - .02, pz + .1, roof)
    p.stage = 4.5
    chx = W / 2 - .45 if not sh else W / 2 - .5
    chh = rise + .55
    p.box((.36, .36, chh), loc=(chx, back - .3, top + chh / 2 - .25), colour=drystone(top, seed + 3), bevel=.02)
    p.box((.44, .44, .07), loc=(chx, back - .3, top + chh - .22), colour=C["stone_dark"], wobble=0)  # cap slab
    a.socket("smoke_0", (chx, back - .3, top + chh - .18 + .06))

    # ---- 5 finishing: signs, hatch, lantern, pallets, bench, cart, pack frames, cairn
    p.stage = 5
    sw = .95 + .2 * level
    sx_sign = (px[1] + px[2]) / 2
    keep, p.player = p.player, True
    p.box((sw, .06, .26), loc=(sx_sign, py - .04, pz - .2), colour=player, bevel=.015, wobble=0)    # sign under the porch beam
    p.player = keep
    Y.sign_board(p, -W * .08, back, top - .2, sw, player, facing=1, h=.24)                                     # readable from behind
    Y.gable_hatch(p, W / 2, cy, top + .04, 1, w=.4, h=min(.46, rise * .5))                          # loading hatch
    life.lantern(a, px[1], py - .02, pz - .06, "glow_0")
    if sh:   # porters' bench: against the shed front, or along the left gable
        S.bench(p, shx, cy + .1 - sh["d"] / 2 - .25, L=.62)
    else:
        S.bench(p, -W / 2 - .38, front + .3, yaw=math.pi / 2, L=.62)

    for i, x in enumerate(L["porch_pal"]):
        S.pallet(a, f"out_{i}", x, (front + py) / 2 + .04, z=z0 + .03, size=min(L["pal"], pd - .3))
    n0 = len(L["porch_pal"])
    for j, (x, y) in enumerate(L["yard"]):
        S.pallet(a, f"out_{n0 + j}", x, y, size=L["pal"], yaw=r.uniform(-.06, .06))

    # the back is a second front: pack frames on the wall, a hand cart, firewood
    rr = Y.rng(a, 71)
    pack_frames(p, -W * .15, back + .02, z0, 3 if level else 2, rr, facing=1)
    Y.cart(p, W / 2 - .2, back + .78, yaw=math.pi + rr.uniform(-.25, .25), load="sacks" if v % 2 else None, r=rr)
    for k in range(3):   # firewood: along the left gable, or behind the shed
        for j in range(2 if k < 2 else 1):
            if sh:
                kit.log_x(p, (shx - .15 + j * .32, cy + .1 + sh["d"] / 2 + .18, .07 + k * .13), length=.3, r=.065)
            else:
                kit.log_x(p, (-W / 2 - .2, back - .35 - j * .32, .07 + k * .13), length=.3, r=.065, yaw=math.pi / 2)
    cairn(p, rr, dx - .85, py - .5, player)

    a.socket("door", (dx, front - .3, 0))
    a.socket("entry", (dx, L["entry"], 0))
    S.site(p, W, D + pd, z0, top + rise - z0, cy=cy - pd / 2,
           planks_at=(-W / 2 - .8, back - .4), stones_at=(W / 2 - .4, py - .85),
           stones2=(-W / 2 - .2, py - 1.0) if level else None)
