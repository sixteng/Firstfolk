"""Depot add-ons (batch 8, worker X): the warehouse and the porter lodge.

Both are single-tile buildings with no levels that stand inside a depot's network. They belong to the
depot family (player-colour sign boards, pallets, lanterns) but each must read apart at play zoom:

warehouse     a big CLOSED store: a Nordic raised storehouse on squat staddle stones over a stone pad,
              heavy log or plank walls, an overhanging loft storey, a steep deep roof (shingle, turf or
              thatch), a ramp up to a landing at wide double doors, and a hoist beam with pulley over a
              gable loft hatch. No bench, no cart, no chimney, no lit windows (nobody lives there).
              8 goods pallets: 2 on the landing at the doors, 2 in front under the eaves, 2 under the
              hoist on the left gable, 2 on the right gable.
porter lodge  a LONG, LOW bunkhouse for 4 carriers: log or plank walls, a shallow roof, 4 small shuttered
              windows in a row on the long front, the door at the right end under a porch roof with a
              bench, a wall rack with pack frames and a carrying yoke, sacks and boots by the door, a wash
              trough and water butt on the left gable, firewood along the back, one hearth chimney.
              The porter emblem (a yoke on a player-colour board) over the door and on the gable.

Kit metres: x right, y back, z up, front (door) = -y. Small size: reach <= 3.0 m from the centre.
"""
import math
import kit
from kit import C, mix, mul, smooth
from mathutils import noise, Vector
from parts import settlement as S
from parts import life
from parts import yards as Y
from parts import backs as B

SHINGLE = (C["bark_dark"], mix(C["plank_dark"], C["bark"], .5))
TURF = (mix(C["moss"], C["leaf_dark"], .45), mix(C["leaf_dark"], C["leaf"], .35))


# ---------------------------------------------------------------- walls and roofs
def log_walls(p, w, d, hgt, z0, cx=0.0, cy=0.0, r=.085, seed=0):
    """Horizontal log walls with the corner ends sticking out past each other (Nordic notched corners).
    The lower half goes up at stage 2, the upper half at stage 3. End grain shows on the log ends."""
    s0 = p.stage
    n = max(4, int(hgt / (r * 1.85)))
    step = hgt / n
    p.stage = max(s0, 3)
    p.box((w - .06, d - .06, hgt), loc=(cx, cy, z0 + hgt / 2), colour=C["plank_dark"], wobble=0)
    for i in range(n):
        p.stage = 2 if i < n // 2 else 3
        z = z0 + step * (i + .5)
        base = mix(C["plank_dark"], C["bark"], .25 + .35 * ((i * 5 + seed) % 3) / 2)

        def col_x(co, nn, base=base):
            return C["log_end"] if abs(nn.x) > .7 else mix(base, C["plank"], .25 * max(0, nn.z))

        def col_y(co, nn, base=base):
            return C["log_end"] if abs(nn.y) > .7 else mix(base, C["plank"], .25 * max(0, nn.z))
        for sy in (-1, 1):
            p.cyl(r, r, w + .3, loc=(cx, cy + sy * d / 2, z), rot=(0, math.pi / 2, 0), seg=6,
                  colour=col_x, smooth_shade=True)
        for sx in (-1, 1):
            p.cyl(r, r, d + .3, loc=(cx + sx * w / 2, cy, z + step * .35), rot=(math.pi / 2, 0, 0), seg=6,
                  colour=col_y, smooth_shade=True)
    p.stage = s0
    return r   # how far the wall face stands out from the w x d box


def board_walls(p, w, d, hgt, z0, cx=0.0, cy=0.0, boards=4):
    """Cheap clapboard walls (the kit's plank_walls cut every board for wobble, too many tris here):
    corner posts at the current stage, a core and overlapping boards at stage 3."""
    s0 = p.stage
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.box((.1, .1, hgt + .02), loc=(cx + sx * w / 2, cy + sy * d / 2, z0 + hgt / 2), colour=C["beam"],
                  bevel=.012, wobble=0)
    p.stage = max(s0, 3)
    p.box((w - .04, d - .04, hgt), loc=(cx, cy, z0 + hgt / 2), colour=C["plank_dark"], wobble=.015)
    bh = hgt / boards
    for i in range(boards):
        z = z0 + bh * (i + .5)
        c = mix(C["plank_dark"], C["plank"], .35 + .65 * ((i * 7) % 5) / 4)
        for sy in (-1, 1):
            p.box((w, .04, bh * 1.08), loc=(cx, cy + sy * (d / 2 + .01), z), rot=(sy * .06, 0, 0), colour=c, wobble=0)
        for sx in (-1, 1):
            p.box((.04, d, bh * 1.08), loc=(cx + sx * (w / 2 + .01), cy, z), rot=(0, -sx * .06, 0), colour=c, wobble=0)
    p.stage = s0


def roof(p, w, d, rise, z0, oh=.3, kind="shingle", cx=0.0, cy=0.0, seed=0):
    """A gable roof (ridge along x) in shingle, turf or thatch. Thatch is the kit's; shingle and turf
    are drawn here: slab per side, then courses from the eaves up, then the ridge."""
    if kind == "thatch":
        kit.gable_roof(p, w, d, rise, z0, oh=oh, kind="thatch", cx=cx, cy=cy)
        return
    ang = math.atan2(rise, d / 2)
    L = (d / 2 + oh) / math.cos(ang)
    s0 = p.stage
    off = Vector((seed * .3, seed * .17, 0))

    def shingle_col(co, n):
        t = smooth(z0 - oh, z0 + rise, co.z)
        c = mix(SHINGLE[0], SHINGLE[1], .25 + .55 * t + .25 * noise.noise(co * 3 + off))
        m = smooth(.15, .55, noise.noise(co * 1.3 + off + Vector((2, 9, 1)))) * (1 - t) * kit.WEATHER["moss"]
        return mix(c, C["moss"], m * 1.4 * kit.WEATHER["amount"])

    def turf_col(co, n):
        k = noise.noise(co * 2.2 + off)
        c = mix(TURF[0], TURF[1], .35 + .5 * k)
        return mix(c, C["au_light"], .18 * smooth(.3, .7, noise.noise(co * 4 + off + Vector((7, 1, 3)))))

    for side in (-1, 1):
        nrm = Vector((0, side * math.sin(ang), math.cos(ang)))
        ctr = Vector((cx, cy + side * (L / 2 * math.cos(ang)), z0 + rise - L / 2 * math.sin(ang)))
        p.stage = s0
        if kind == "turf":
            # birch-bark underlay on boards, a log turf-stop along the eave, then the thick sod on top
            th = .06
            p.box((w + 2 * oh, L, th), loc=tuple(ctr + nrm * th / 2), rot=(-side * ang, 0, 0),
                  colour=C["bark_dark"], bevel=.01, sag=kit.WEATHER["roof_sag"] * .5)
            ey = cy + side * (d / 2 + oh) * .97
            ez = z0 + rise - (d / 2 + oh) * math.tan(ang) + .08
            p.cyl(.06, .06, w + 2 * oh, loc=(cx, ey, ez), rot=(0, math.pi / 2, 0), seg=6, colour=C["bark"])
            p.stage = s0 + .5
            p.box((w + 2 * oh - .04, L - .06, .13), loc=tuple(ctr + nrm * (th + .065)), rot=(-side * ang, 0, 0),
                  colour=turf_col, bevel=.05, sag=kit.WEATHER["roof_sag"], wobble=.03)
        else:
            th = .07
            p.box((w + 2 * oh, L, th), loc=tuple(ctr + nrm * th / 2), rot=(-side * ang, 0, 0),
                  colour=shingle_col, bevel=.012, sag=kit.WEATHER["roof_sag"] * .6)
            courses = 5
            for i in range(courses):
                p.stage = s0 + .1 + .7 * (courses - 1 - i) / courses   # eaves first
                dist = L * ((i + .5) / courses - .5)
                c = ctr + Vector((0, side * math.cos(ang) * dist, -math.sin(ang) * dist)) + nrm * (th + .02)
                p.box((w + 2 * oh + .04, L / courses * 1.15, .045), loc=tuple(c), rot=(-side * (ang - .09), 0, 0),
                      colour=shingle_col, bevel=.008, sag=kit.WEATHER["roof_sag"] * .4, wobble=.012)
    p.stage = s0 + .9
    if kind == "turf":
        p.cyl(.1, .1, w + 2 * oh, loc=(cx, cy, z0 + rise + .13), rot=(0, math.pi / 2, 0), seg=6, colour=turf_col)
    else:   # two ridge boards in a shallow V
        for side in (-1, 1):
            p.box((w + 2 * oh + .06, .22, .04), loc=(cx, cy + side * .08, z0 + rise + .12),
                  rot=(-side * (ang * .8), 0, 0), colour=SHINGLE[0], bevel=.006, wobble=0)
    p.stage = s0


def gable_boards(p, w, d, rise, z0, oh, cx=0.0, cy=0.0, cross=True):
    """Bargeboards along both gable edges, crossed at the peak like horns (a Nordic storehouse mark)."""
    ang = math.atan2(rise, d / 2)
    L = (d / 2 + oh) / math.cos(ang) + (.18 if cross else 0)
    for sx in (-1, 1):
        x = cx + sx * (w / 2 + oh + .02)
        for side in (-1, 1):
            c = Vector((x, cy + side * (L / 2 * math.cos(ang)) - side * (.09 if cross else 0) * math.cos(ang),
                        z0 + rise + .1 - L / 2 * math.sin(ang) + (.09 if cross else 0) * math.sin(ang)))
            p.box((.05, L, .11), loc=tuple(c), rot=(-side * ang, 0, 0), colour=C["beam"], bevel=.008, wobble=0)


# ---------------------------------------------------------------- props
def staddle(p, x, y, z_pad, h):
    """A staddle stone: a tapered stone stem with a wide flat cap, so mice can't climb into the store."""
    col = lambda co, n: mix(C["stone_dark"], C["stone"], .45 + .3 * max(0, n.z) + .2 * noise.noise(co * 5))
    p.cyl(.13, .08, h - .08, loc=(x, y, z_pad + (h - .08) / 2), seg=7, colour=col, smooth_shade=False)
    p.cyl(.2, .2, .08, loc=(x, y, z_pad + h - .04), seg=8, colour=col, smooth_shade=False)


def pack_frame(p, x, y, z, s=1.0, lean=.06):
    """A wooden pack frame (carrier's back rack) hung on a wall at height z, against the -y face at y."""
    for sx in (-1, 1):
        p.limb((x + sx * .13 * s, y - lean - .02, z), (x + sx * .11 * s, y - .03, z + .62 * s), .02, .018,
               seg=4, colour=C["plank_dark"])
    for k in range(3):
        t = .15 + .33 * k
        p.box((.3 * s, .03, .03), loc=(x, y - .03 - lean * (1 - t), z + .62 * s * t), colour=C["plank"], wobble=0)
    for sx in (-1, 1):   # shoulder straps
        p.box((.04, .025, .36 * s), loc=(x + sx * .07 * s, y - .06 - lean * .5, z + .3 * s), colour=C["leather"],
              wobble=0)


def yoke(p, x, y, z, w=.78):
    """A carrying yoke hung flat on the wall: a bowed bar with a rope and hook at each end."""
    pts = [(x - w / 2, y, z - .02), (x - w / 4, y, z + .05), (x, y, z + .07), (x + w / 4, y, z + .05),
           (x + w / 2, y, z - .02)]
    for a_, b_ in zip(pts, pts[1:]):
        p.limb(a_, b_, .028, .028, seg=5, colour=C["plank"])
    for sx in (-1, 1):
        p.box((.015, .015, .26), loc=(x + sx * (w / 2 - .03), y - .01, z - .15), colour=C["sack_tie"], wobble=0)
        p.box((.04, .03, .05), loc=(x + sx * (w / 2 - .03), y - .01, z - .3), colour=C["iron"], wobble=0)


def boots(p, x, y, yaw=0.0):
    c, s = math.cos(yaw), math.sin(yaw)
    for k in (-1, 1):
        bx, by = x + c * k * .07, y + s * k * .07
        p.box((.08, .1, .16), loc=(bx, by, .08), rot=(0, 0, yaw), colour=C["boots"], bevel=.01, wobble=0)
        p.box((.08, .16, .06), loc=(bx - s * -.04, by - c * .04, .03), rot=(0, 0, yaw), colour=C["boots"],
              bevel=.01, wobble=0)


def wash_trough(p, x, y, yaw=0.0, L=.75):
    """A plank wash trough on two trestles with water in it."""
    p.box((L, .34, .2), loc=(x, y, .52), rot=(0, 0, yaw), colour=C["plank_dark"], bevel=.01)
    p.box((L - .1, .24, .02), loc=(x, y, .615), rot=(0, 0, yaw), colour=C["water"], wobble=0)
    c, s = math.cos(yaw), math.sin(yaw)
    for k in (-1, 1):
        p.box((.06, .32, .42), loc=(x + c * k * L * .35, y + s * k * L * .35, .21), rot=(0, 0, yaw),
              colour=C["beam"], wobble=0)


def emblem(p, x, y, z, player, facing=-1, w=.62, h=.34):
    """The porter emblem: a carrying yoke with two hanging loads, dark on a player-colour board.
    facing -1 = the board faces -y (front), +1 = +y (back); 'x' = the board faces -x / +x (gables)."""
    keep, p.player = p.player, True
    if facing in (-1, 1):
        p.box((w, .05, h), loc=(x, y + facing * .06, z), colour=player, bevel=.01, wobble=0)
    else:
        sx = -1 if facing == "-x" else 1
        p.box((.05, w, h), loc=(x + sx * .06, y, z), colour=player, bevel=.01, wobble=0)
    p.player = keep
    mark = C["beam"]
    if facing in (-1, 1):
        o = y + facing * .09
        p.box((w * .7, .02, .04), loc=(x, o, z + h * .18), colour=mark, wobble=0)               # the yoke bar
        for k in (-1, 1):
            p.box((.015, .02, h * .3), loc=(x + k * w * .28, o, z), colour=mark, wobble=0)       # ropes
            p.box((.09, .02, .08), loc=(x + k * w * .28, o, z - h * .22), colour=mark, wobble=0)  # loads
        p.box((.05, .02, .07), loc=(x, o, z + h * .3), colour=mark, wobble=0)                   # the head
    else:
        sx = -1 if facing == "-x" else 1
        o = x + sx * .09
        p.box((.02, w * .7, .04), loc=(o, y, z + h * .18), colour=mark, wobble=0)
        for k in (-1, 1):
            p.box((.02, .015, h * .3), loc=(o, y + k * w * .28, z), colour=mark, wobble=0)
            p.box((.02, .09, .08), loc=(o, y + k * w * .28, z - h * .22), colour=mark, wobble=0)
        p.box((.02, .05, .07), loc=(o, y, z + h * .3), colour=mark, wobble=0)


def vent(p, x, y, z, facing="front", w=.22, h=.1):
    """A dark air slit with a little board hood (storehouses breathe, they have no glass)."""
    if facing == "front":
        p.box((w, .05, h), loc=(x, y - .02, z), colour=C["soot"], wobble=0)
        p.box((w + .08, .1, .03), loc=(x, y - .06, z + h / 2 + .02), rot=(-.3, 0, 0), colour=C["plank_dark"], wobble=0)
    elif facing == "back":
        p.box((w, .05, h), loc=(x, y + .02, z), colour=C["soot"], wobble=0)
        p.box((w + .08, .1, .03), loc=(x, y + .06, z + h / 2 + .02), rot=(.3, 0, 0), colour=C["plank_dark"], wobble=0)
    else:
        s = -1 if facing == "left" else 1
        p.box((.05, w, h), loc=(x + s * .02, y, z), colour=C["soot"], wobble=0)
        p.box((.1, w + .08, .03), loc=(x + s * .06, y, z + h / 2 + .02), rot=(0, s * .3, 0), colour=C["plank_dark"],
              wobble=0)


# ---------------------------------------------------------------- the warehouse
def warehouse(a):
    p, r, v = a.p, a.rng, a.variant
    walls = ("log", "plank", "log", "log", "plank", "log")[v % 6]
    rkind = ("shingle", "turf", "shingle", "thatch", "turf", "shingle")[v % 6]
    a.mirror = v % 2 == 1
    player = C["p_blue"]
    W, D, cy = r.uniform(2.45, 2.6), 1.75, .62
    pad = .12                                   # stone pad under the stilts
    z0 = pad + r.uniform(.3, .34)               # underside of the sill beams
    zfl = z0 + .12                              # store floor
    hgt = r.uniform(1.2, 1.28)                  # ground storey
    jet = .16                                   # the loft overhangs front and back
    loft = r.uniform(.72, .8)
    zl = zfl + hgt + .1
    top = zl + loft
    rise = (D / 2 + jet) * r.uniform(1.3, 1.42)  # steep: clearly taller-roofed than any depot
    oh = r.uniform(.4, .46)
    front, back = cy - D / 2, cy + D / 2
    land = .5                                   # the landing deck in front of the doors
    ramp_l = 1.0
    foot = front - land - ramp_l

    # ---- 1 foundation: the stone pad and the staddle stones
    p.stage = 1
    S.plinth(p, W + .5, D + .45, pad, cy=cy)
    for x in (-W / 2 + .12, 0, W / 2 - .12):
        for y in (front + .1, back - .1):
            staddle(p, x, y, pad, z0 - pad)
    p.box((1.0, .3, .1), loc=(0, foot - .1, .05), colour=C["stone"], bevel=.02)   # stone at the ramp foot

    # ---- 2 frame: sill beams and floor, corner posts; the ramp and the landing on its posts
    p.stage = 2
    p.box((W + .12, D + .12, .12), loc=(0, cy, z0 + .06), colour=C["beam"], bevel=.02)
    for x in (-.85, .85):
        p.box((.1, .1, zfl), loc=(x, front - land + .06, zfl / 2), colour=C["beam"], bevel=.01)
    p.box((1.9, land + .04, .07), loc=(0, front - land / 2, zfl - .035), colour=C["plank"], bevel=.01)
    ang = math.atan2(zfl, ramp_l)
    rl = math.hypot(zfl, ramp_l)
    p.box((.78, rl, .06), loc=(0, front - land - ramp_l / 2, zfl / 2), rot=(ang, 0, 0),
          colour=lambda co, n: mix(C["plank_dark"], C["plank"], .4 + .3 * kit.noise.noise(co * 4)), bevel=.01)
    for sx in (-1, 1):   # stringers
        p.box((.07, rl + .05, .12), loc=(sx * .41, front - land - ramp_l / 2, zfl / 2 - .02), rot=(ang, 0, 0),
              colour=C["beam"], bevel=.01, wobble=0)
    for k in range(4):   # cleats so a loaded carrier doesn't slip
        t = (k + .6) / 4.6
        p.box((.7, .04, .03), loc=(0, foot + ramp_l * t, zfl * t + .04), colour=C["plank_dark"], wobble=0)

    # ---- 3 walls: the store, the overhanging loft, the gables, the double doors
    p.stage = 2
    if walls == "log":
        wf = log_walls(p, W, D, hgt, zfl, cy=cy, r=.085, seed=v)
    else:
        board_walls(p, W, D, hgt, zfl, cy=cy, boards=5)
        wf = .03
    p.stage = 2
    p.box((W + .3, D + .3 + 2 * jet, .1), loc=(0, cy, zl - .05), colour=C["beam"], bevel=.02)
    for i in range(6):   # joist ends under the jetty
        x = -W / 2 + .1 + i * (W - .2) / 5
        for sy in (-1, 1):
            p.box((.09, .14, .09), loc=(x, cy + sy * (D / 2 + jet - .02), zl - .12), colour=C["beam"], wobble=0)
    p.stage = 3
    board_walls(p, W + .08, D + 2 * jet, loft, zl, cy=cy, boards=3)
    kit.gable_end(p, W + .08, D + 2 * jet, rise, top, C["plank_dark"], cy=cy)
    # wide double doors standing open, swung flat against the front wall
    dw, dh = 1.0, .98
    yf = front - wf
    p.box((dw + .14, .08, dh + .08), loc=(0, yf - .01, zfl + dh / 2 + .02), colour=C["beam"], wobble=0)
    p.box((dw, .06, dh), loc=(0, yf - .03, zfl + dh / 2), colour=C["soot"], wobble=0)     # the dark inside
    for sx in (-1, 1):
        p.box((dw / 2, .06, dh - .04), loc=(sx * (dw / 2 + dw / 4 + .08), yf - .07, zfl + dh / 2),
              colour=C["door"], bevel=.012, wobble=0)
        for zz in (.25, .75):
            p.box((dw / 2 - .04, .03, .05), loc=(sx * (dw / 2 + dw / 4 + .08), yf - .11, zfl + dh * zz),
                  colour=C["iron"], wobble=0)
    # loft: a closed loading hatch over the doors and two air slits each side; back: slits and a hatch
    p.box((.5, .06, .42), loc=(0, front - jet - .03, zl + loft / 2), colour=C["door"], bevel=.01, wobble=0)
    p.box((.46, .03, .04), loc=(0, front - jet - .07, zl + loft / 2 + .08), colour=C["iron"], wobble=0)
    for sx in (-1, 1):
        vent(p, sx * W * .32, front - jet, zl + loft * .55, "front")
        vent(p, sx * W * .3, back + jet, zl + loft * .55, "back")
        vent(p, sx * W * .3, yf + D + 2 * wf, zfl + hgt * .7, "back", w=.18)
    vent(p, W / 2 + wf, cy, zfl + hgt * .72, "right", w=.26)

    # ---- 4 roof from the eaves up, bargeboards
    p.stage = 4
    roof(p, W + .08, D + 2 * jet, rise, top, oh=oh, kind=rkind, cy=cy, seed=v)
    p.stage = 4.8
    gable_boards(p, W + .08, D + 2 * jet, rise, top, oh * .5, cy=cy, cross=rkind != "thatch")

    # ---- 5 finishing: hoist, lantern, sign boards, pennants, pallets, clutter under the eaves
    p.stage = 5
    # hoist beam out of the left gable over a loft hatch, with pulley, rope and hook over the yard pallets
    hx = -(W + .08) / 2
    hz = top + .05
    p.box((.06, .5, .5), loc=(hx - .03, cy, hz + .25), colour=C["door"], bevel=.01, wobble=0)   # loft hatch
    p.box((.06, .56, .05), loc=(hx - .05, cy, hz + .52), colour=C["beam"], wobble=0)
    zb = hz + .72
    p.box((1.05, .13, .13), loc=(hx - .35, cy, zb), colour=C["beam"], bevel=.015)
    p.limb((hx - .02, cy, zb - .48), (hx - .4, cy, zb - .06), .03, .03, seg=4, colour=C["beam"])   # strut
    p.cyl(.09, .09, .06, loc=(hx - .78, cy, zb - .14), rot=(math.pi / 2, 0, 0), seg=8, colour=C["plank_dark"],
          smooth_shade=False)
    rope_lo = 1.05
    p.box((.018, .018, zb - .2 - rope_lo), loc=(hx - .86, cy, (zb - .2 + rope_lo) / 2), colour=C["sack_tie"], wobble=0)
    p.box((.06, .04, .1), loc=(hx - .86, cy, rope_lo - .04), colour=C["iron"], wobble=0)
    # door lantern right of the doors: the warehouse's whole night look
    life.lantern(a, dw / 2 + .35, yf, zfl + dh + .05, "glow_0", bracket=.22)
    # player sign board over the doors, a second on the back; ridge pennants on both gables
    keep, p.player = p.player, True
    p.box((.9, .06, .24), loc=(0, yf - .06, zfl + dh + .2), colour=player, bevel=.01, wobble=0)
    p.player = keep
    p.box((.98, .05, .04), loc=(0, yf - .1, zfl + dh + .35), colour=C["beam"], wobble=0)
    Y.sign_board(p, 0, back + wf, zfl + hgt - .3, .8, player, facing=1, h=.22)
    Y.ridge_pennant(p, -(W / 2 + oh * .5), cy, top + rise + .1, player, h=.5, flip=True)
    Y.ridge_pennant(p, W / 2 + oh * .5, cy, top + rise + .1, player, h=.5)
    # goods pallets: landing (2), front yard under the eaves (2), under the hoist (2), right gable (2)
    spots = [(-.62, front - .27, zfl, .4), (.62, front - .27, zfl, .4),
             (-1.02, foot + .55, 0, .58), (1.02, foot + .55, 0, .58),
             (-W / 2 - .58, cy - .38, 0, .56), (-W / 2 - .58, cy + .36, 0, .56),
             (W / 2 + .56, cy - .38, 0, .54), (W / 2 + .56, cy + .36, 0, .54)]
    for i, (x, y, z, s) in enumerate(spots):
        S.pallet(a, f"out_{i}", x, y, z=z, size=s, yaw=r.uniform(-.06, .06) if z == 0 else 0)
    # the back is a second front: a ladder up to the loft, sacks and barrels under the back eaves
    rb = Y.rng(a, 83)
    Y.ladder(p, -W * .3, back + .55 + jet, top - .2, yaw=math.pi, lean=.4)
    B.back_door(a, W * .22, yf + D + 2 * wf, zfl, w=.5, h=.82)
    Y.sack_pile(p, W * .22 + .05, back + .75, rb, n=2 + v % 2)
    for k in range(1 + v % 2):
        S.barrel(p, -W / 2 + .05 + k * .36, back + .62, s=rb.uniform(.9, 1.0))

    a.socket("door", (0, foot - .05, 0))
    a.socket("entry", (0, foot - .95, 0))
    S.site(p, W + .1, D + 2 * jet, z0, top + rise - z0, cy=cy,
           planks_at=(-W / 2 - .45, cy - .35), stones_at=(W / 2 + .1, back + .35), n_planks=8, n_stones=6)


# ---------------------------------------------------------------- the porter lodge
def porter_lodge(a):
    p, r, v = a.p, a.rng, a.variant
    walls = ("log", "plank", "log", "plank", "log", "log")[v % 6]
    rkind = ("turf", "shingle", "turf", "shingle", "thatch", "turf")[v % 6]
    a.mirror = v % 2 == 1
    player = C["p_blue"]
    W, D, cy = r.uniform(3.4, 3.55), r.uniform(1.5, 1.6), .32
    z0 = .26
    hgt = r.uniform(1.08, 1.14)
    rise = D / 2 * r.uniform(.6, .7)          # a low pitch: long and low, not a steep cottage
    oh = r.uniform(.3, .36)
    top = z0 + hgt
    front, back = cy - D / 2, cy + D / 2
    x_door = W / 2 - .48
    wins = [-W / 2 + .85 + i * .56 for i in range(4)]     # one small window per bunk

    # ---- 1 foundation
    p.stage = 1
    S.plinth(p, W + .3, D + .3, z0, cy=cy)
    p.box((.62, .3, .12), loc=(x_door, front - .3, .06), colour=C["stone"], bevel=.03)
    p.box((1.75, .8, .05), loc=(W / 2 - .78, front - .45, .025), colour=mix(C["stone"], C["dirt"], .35),
          bevel=.01, wobble=0)   # trodden flagstones under the porch

    # ---- 2/3 walls (log walls rise over stages 2-3), gables, door, windows
    p.stage = 2
    if walls == "log":
        wf = log_walls(p, W, D, hgt, z0, cy=cy, r=.08, seed=v + 3)
    else:
        board_walls(p, W, D, hgt, z0, cy=cy, boards=4)
        wf = .03
    p.stage = 3
    kit.gable_end(p, W, D, rise, top, C["plank"] if walls == "plank" else C["plank_dark"], cy=cy)
    S.door(a, x_door, front - wf + .02, z0, w=.48, h=.82)
    shut = player if v % 3 == 0 else None
    for x in wins:
        S.window(a, x, front - wf + .02, z0 + .7, "front", shutter=shut, w=.22, h=.22)
    S.window(a, W / 2 + wf - .02, cy, z0 + .72, "right", w=.22, h=.22)

    # ---- 4 roof, porch roof, chimney
    p.stage = 4
    roof(p, W, D, rise, top, oh=oh, kind=rkind, cy=cy, seed=v + 11)
    p.stage = 4.4
    px0, px1 = wins[-1] - .32, W / 2 + .12
    pz_hi, pz_lo = top - .06, top - .3
    pd = .78
    pang = math.atan2(pz_hi - pz_lo, pd)
    p.box((px1 - px0 + .1, math.hypot(pd, pz_hi - pz_lo) + .08, .05),
          loc=((px0 + px1) / 2, front - wf - pd / 2, (pz_hi + pz_lo) / 2 + .03), rot=(pang, 0, 0),
          colour=SHINGLE[1] if rkind != "thatch" else C["plank_dark"], bevel=.01)
    for x in (px0 + .05, px1 - .05):
        p.box((.08, .08, pz_lo), loc=(x, front - wf - pd + .06, pz_lo / 2), colour=C["beam"], bevel=.01)
    p.box((px1 - px0, .08, .08), loc=((px0 + px1) / 2, front - wf - pd + .06, pz_lo - .02), colour=C["beam"],
          wobble=0)
    p.stage = 4.5
    chx = -W / 2 + .7 + r.uniform(-.1, .1)
    chy = cy + D * .22
    zc = top + rise * (1 - (chy - cy) / (D / 2))
    S.chimney(p, chx, chy, zc - .1, .7, s=.3)
    a.socket("smoke_0", (chx, chy, zc - .1 + .7 - .25 + .07))

    # ---- 5 finishing
    p.stage = 5
    # porch: bench under the window, sacks and boots by the door, lantern on the corner post
    S.bench(p, wins[-1] - .02, front - wf - .3, L=.62)
    kit.sack(p, (x_door + .42, front - wf - .22, 0), s=.85, yaw=.4)
    boots(p, x_door - .38, front - wf - .14, yaw=.2)
    life.lantern(a, px1 - .05, front - wf - pd + .06, pz_lo - .08, "glow_0", bracket=.14)
    # the porter emblem over the door, and on the right gable
    emblem(p, x_door, front - wf, z0 + .98, player, facing=-1, w=.5, h=.24)
    emblem(p, W / 2 + wf, cy, top + rise * .35, player, facing="+x", w=.5, h=.26)
    # pack-frame rack on the front wall left of the windows: pegs, two frames, the yoke above
    rx = -W / 2 + .35
    p.box((.6, .05, .06), loc=(rx, front - wf - .03, z0 + .95), colour=C["beam"], wobble=0)
    pack_frame(p, rx - .14, front - wf, z0 + .22, s=.95)
    pack_frame(p, rx + .17, front - wf, z0 + .25, s=.9, lean=.08)
    yoke(p, rx + .02, front - wf - .07, z0 + 1.0, w=.55)
    # left gable: wash trough and water butt; ridge pennants on both gables
    wash_trough(p, -W / 2 - .5, cy - .15, yaw=math.pi / 2, L=.72)
    B.water_butt(p, -W / 2 - .42, cy + .55, s=.9)
    Y.ridge_pennant(p, -W / 2 - oh * .4, cy, top + rise + .05, player, h=.45, flip=True)
    Y.ridge_pennant(p, W / 2 + oh * .4, cy, top + rise + .05, player, h=.45)
    # the back is a second front: back window, a back door and firewood for the hearth along the wall
    rb = Y.rng(a, 47)
    yb = back + wf
    B.back_window(a, -W * .1, yb - .02, z0 + .72, shutter=False, w=.22, h=.22)
    B.back_door(a, W / 2 - .55, yb - .02, z0, w=.44, h=.76)
    B.firewood_stack(p, -W / 2 + .75, back + wf + .25, L=1.2, h=.5, dep=.32, roof=False, r=.085, posts=False)
    if v % 2 == 0:
        B.split_block(p, .55, back + .75, axe=True, billets=2, seed=v)
    else:
        Y.sack_pile(p, .5, back + .65, rb, n=2)

    a.socket("door", (x_door, front - wf - .3, 0))
    a.socket("entry", (x_door, front - 1.35, 0))
    S.site(p, W, D, z0, top + rise - z0, cy=cy,
           planks_at=(.15, back + .3), stones_at=(-W / 2 - .2, front - .95), n_planks=8, n_stones=6)
