"""House levels 0..2: one home that grows in place.

The core cottage keeps its spot and its size family across levels, so an upgrade reads as the same home
growing: variant k of house-0, house-1 and house-2 share the core's width, depth, door position and wall
type (taken from a family rng seeded by the variant index, not by the asset id).

Level 0: timber or plank cottage with a thatch roof.                       capacity 6
Level 1: same core raised on a stone socle, plus a side wing, more windows.  capacity 10
Level 2: two storeys: brick ground floor, jettied timber upper floor, tile roof, wing.  capacity 16
Sockets: door, entry, in_0 (the firewood rack on the right).
Life (batch 4): smoke_0 (hearth) on the main chimney, smoking while someone is home. Levels 1 and 2 hang a
small flickering lantern by the door (glow_0, a lit doorway for the street at night).
"""
import math
import random
import kit
from kit import C, mix, smooth
from parts import settlement as S
from parts import life

CX = .3   # the core sits right of centre; the wing grows on the left


def build(a, level):
    p, r, v = a.p, a.rng, a.variant
    fam = random.Random(7919 * (v + 1))          # shared by every level of this variant
    w, d = fam.uniform(2.45, 2.7), fam.uniform(1.9, 2.05)
    walls = ("timber", "plank", "timber", "timber", "plank", "timber")[v % 6]
    door_off = fam.uniform(-.55, -.3)
    a.mirror = v % 2 == 1
    player = C["p_blue"]
    if level == 2:
        w, d = w + .3, d + .15
    roof = ("thatch",) * 6 if level == 0 else \
        ("thatch", "tile", "thatch", "thatch", "tile", "thatch") if level == 1 else ("tile",) * 6
    roof = roof[v % 6]
    z0 = (.25, .32, .34)[level]
    hgt = fam.uniform(1.2, 1.3) + (.15 if level == 1 else 0)
    if level == 2:
        hgt = 1.3
    up = 1.15 if level == 2 else 0
    jet = .12 if level == 2 else 0
    top = z0 + hgt + (up + .1 if up else 0)
    rise = (d / 2 + jet) * r.uniform(.95, 1.1)
    x_door = CX + door_off * w / 2
    front = -d / 2

    # wing (levels 1 and 2), on the left of the core
    ww, wd = (1.15, 1.6) if level == 1 else (1.3, 1.75)
    wcx = CX - w / 2 - ww / 2 + .02
    wcy = (wd - d) / 2 + .0
    whgt = hgt - .2 if level == 1 else 1.25

    # ---- 1 foundation
    p.stage = 1
    S.plinth(p, w + .3, d + .3, z0, cx=CX)
    if level:
        p.box((ww + .2, wd + .2, z0 - .04), loc=(wcx, wcy, (z0 - .04) / 2), colour=C["stone_dark"], wobble=.01)
    step_h = max(.1, z0 - .12)
    p.box((.68, .3, step_h), loc=(x_door, front - .27, step_h / 2), colour=C["stone"], bevel=.03)

    # ---- 2 frame (level 2: the brick ground floor goes up here)
    p.stage = 2
    if level == 2:
        S.brick_wall(p, w, d, hgt, z0, cx=CX)
        p.box((w + .3, d + .3 + 2 * jet, .12), loc=(CX, 0, z0 + hgt + .05), colour=C["beam"], bevel=.02)
        for i in range(7):  # joist ends under the jetty
            p.box((.1, .16, .1), loc=(CX - w / 2 + .15 + i * (w - .3) / 6, front - jet - .02, z0 + hgt - .03),
                  colour=C["beam"], bevel=.01)
        p.stage = 3
        zu = z0 + hgt + .11
        if walls == "plank":
            kit.plank_walls(p, w, d + 2 * jet, up, zu, cx=CX, boards=4)
        else:
            kit.timber_walls(p, w, d + 2 * jet, up, zu, cx=CX, braces=True)
    elif walls == "plank":  # level 1: the stone socle covers the lowest boards
        kit.plank_walls(p, w, d, hgt - .45 * level, z0 + .45 * level, cx=CX, boards=4 - level)
    else:
        kit.timber_walls(p, w, d, hgt - .45 * level, z0 + .45 * level, cx=CX, braces=fam.random() < .7)
    if level:
        p.stage = 2
        wwalls = "timber" if (walls == "plank") != (level == 2) else "plank"
        if level == 2:
            S.plinth(p, ww, wd, z0 + .55, cx=wcx, cy=wcy)  # a stone wing on level 2
            kit.timber_walls(p, ww, wd, whgt - .55, z0 + .55, cx=wcx, cy=wcy, braces=False)
        elif wwalls == "plank":
            kit.plank_walls(p, ww, wd, whgt, z0, cx=wcx, cy=wcy, boards=3)
        else:
            kit.timber_walls(p, ww, wd, whgt, z0, cx=wcx, cy=wcy, braces=False)

    # ---- 3 walls, gables, door, windows
    p.stage = 3
    if level == 1:
        kit.stone_socle(p, w, d, .55, z0, cx=CX)
    gcol = C["plank"] if walls == "plank" else C["plaster"]
    kit.gable_end(p, w, d + 2 * jet, rise, top, gcol, cx=CX)
    if level:
        kit.gable_end(p, ww, wd, wd / 2 * .9, z0 + whgt, C["plank"] if wwalls == "plank" else C["plaster"],
                      cx=wcx, cy=wcy)
    S.door(a, x_door, front - (.02 if level < 2 else .02), z0, w=.5, h=.84 + .04 * level)
    wz = z0 + .72 + .05 * level
    shut = player if v % 3 == 0 else None
    fx = [x_door + .95]
    if CX + w / 2 - (x_door + .95) > .9:
        fx.append(x_door + 1.65)
    if level >= 1:
        fx = [x_door + .9, min(CX + w / 2 - .4, x_door + 1.75)]
    for x in fx:
        S.window(a, x, front, wz, "front", shutter=shut, box=level >= 1 and v % 2 == 0)
    S.window(a, CX + w / 2, .0, wz, "right")
    if level == 0:
        S.window(a, CX - w / 2, .1, wz, "left", shutter=False)
    if up:
        zw = z0 + hgt + .11 + up * .55
        for i in range(3):
            x = CX - w / 2 + w * (i + .5) / 3
            S.window(a, x, front - jet, zw, "front", shutter=shut if i != 1 else None, box=i != 1)
        S.window(a, CX + w / 2, 0, zw, "right")
    if level:
        S.window(a, wcx, wcy - wd / 2, z0 + .7, "front", shutter=False, box=v % 3 == 1)
        S.window(a, wcx - ww / 2, wcy, z0 + .7, "left", shutter=False)

    # ---- 4 roof, then chimneys
    p.stage = 4
    oh = r.uniform(.26, .32)
    kit.gable_roof(p, w, d + 2 * jet, rise, top, oh=oh, kind=roof, cx=CX)
    if level:
        p.stage = 4.2
        S.lean_roof(p, ww + .1, wd, wd / 2 * .9, z0 + whgt, oh=.2, kind=roof, cx=wcx - .05, cy=wcy)
    p.stage = 4.5
    chx = CX + (w / 2 - .45) * (1 if fam.random() < .6 else -1)
    S.chimney(p, chx, .3, top, rise * .7 + .55, s=.3 + .03 * level)
    a.socket("smoke_0", (chx, .3, top + rise * .7 + .55 - .25 + .07))
    if level == 2:
        S.chimney(p, wcx, wcy + .2, z0 + whgt, wd / 2 * .9 + .45, s=.26)

    # ---- 5 finishing: firewood rack, door sign, pennant, little props
    p.stage = 5
    if level:   # a door lantern on the wall right of the door, between the porch post and the window
        life.lantern(a, x_door + .53, front - .03, z0 + 1.02 + .04 * level, "glow_0")
    S.log_rack(a, CX + w / 2 + .5, .15, w=.75, d=min(1.3, d - .3), yaw_sock=math.pi / 2)
    keep, p.player = p.player, True
    p.box((.3, .04, .18), loc=(x_door, front - .07 - (jet if False else 0), z0 + .84 + .04 * level + .2),
          colour=player, bevel=.01)
    p.player = keep
    gx = CX - w / 2 - .02 if not level else wcx - ww / 2 - .05
    gz = top + rise - .05 if not level else z0 + whgt + wd / 2 * .9 - .05
    S.pennant(p, gx, (0 if not level else wcy), gz, player, h=.6)
    if level >= 1:  # a little porch roof over the door
        p.box((.85, .5, .05), loc=(x_door, front - .26, z0 + 1.05 + .04 * level), rot=(-.35, 0, 0),
              colour=C["plank_dark"] if roof == "thatch" else C["roof_tile_dark"], bevel=.01)
        for sx in (-1, 1):
            p.limb((x_door + sx * .35, front - .02, z0 + .8), (x_door + sx * .35, front - .42, z0 + 1.0), .025, .025,
                   seg=5, colour=C["beam"])
    props = ["bench", "barrel", "garden", "stump"]
    r.shuffle(props)
    for e in props[:r.randint(1, 3)]:
        if e == "bench":
            S.bench(p, x_door + .95, front - .38, L=.7)
        elif e == "barrel":
            S.barrel(p, CX + w / 2 - .05, front - .35, s=.85)
        elif e == "garden":  # a few vegetable rows behind a low fence, at the back
            gy = d / 2 + .55
            for i in range(2):
                for k in range(4):
                    p.sphere(.11, loc=(CX - .6 + k * .32, gy + i * .32, .06), scale=(1, 1, .6), u=5, vv=3,
                             colour=(C["leaf"], C["leaf_dark"], C["leaf_light"])[(i + k) % 3])
        elif e == "stump":
            kit.stump(p, x_door - .75, front - .7, s=r.uniform(.7, .9))

    a.socket("door", (x_door, front - .3, 0))
    a.socket("entry", (x_door, front - 1.3, 0))
    S.site(p, w, d + 2 * jet, z0, top + rise - z0, cx=CX,
           planks_at=(CX - .35, d / 2 + 1.0), stones_at=(CX + .1, front - 1.05))
