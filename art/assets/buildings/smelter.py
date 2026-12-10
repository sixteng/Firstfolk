"""Smelter: iron ore + fuel in, iron out.

Reads from the camera through a tall, tapered, soot-blackened stone bloomery furnace with a glowing
throat on top and a glowing tap hole at its foot running onto the casting floor. Big leather
bellows sit under an open shed on its left, driven by a water wheel fed by a raised leat (or, on
some variants, worked by a long see-saw lever). A small smelter's cottage at the back right, a
quench trough, a bloom anvil and a slag heap. Not a kiln: grey stone and tall, not a red brick
bottle. Front = -y.
"""
import math
import kit
from kit import C, mix, smooth
from parts import mining as mn
from parts import producers as pr
from parts import yards as Y

META = {
    "id": "smelter",             # = building id in mods/base/production.json
    "kind": "building",
    "size": "medium",
    "variants": 6,
    "name": "Smelter",
    # life effects (ASSET_SPEC): thick soot and sparks from the throat, the tap hole and the molten runnel
    # light the casting floor and spit sparks, the bellows (and the see-saw lever) pump, the water wheel
    # turns. hub_0 pumps up and down ("axis": "up"; the socket facing is horizontal, see the report).
    # Lever variants have no wheel: their hub_1 socket sits at the lever post with nothing tagged.
    "effects": {"smoke_0": {"kind": "soot", "rate": 1.3}, "glow_0": {"radius": 1.4},
                "spark_0": {"rate": 1.0}, "spark_1": {"rate": .5},
                "hub_0": {"motion": "pump", "axis": "up", "speed": .7, "amount": .05},
                "hub_1": {"motion": "spin", "speed": .15}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    walls = ("timber", "stone", "plank", "timber", "stone", "plank")[v % 6]
    roof = ("thatch", "tile", "thatch", "tile", "thatch", "tile")[v % 6]
    shed_roof = ("plank", "plank", "thatch", "plank", "tile", "plank")[v % 6]
    drive = ("wheel", "wheel", "lever", "wheel", "wheel", "lever")[v % 6]
    round_ = v % 3 == 1
    a.mirror = v % 2 == 1

    fx, fy = .15, .55
    fh = r.uniform(2.6, 2.9)
    # casting floor of trodden sand and ash in front of the furnace
    p.stage = 1
    mn.ground_patch(p, fx - .2, -.75, 1.45, .95,
                    lambda co, n: mix(C["sand"], C["dirt_dark"], .45 + .3 * max(0, n.z)), seed=v + 30)
    ty, face = mn.furnace(a, fx, fy, fh, round_=round_, seed=v)
    a.socket("smoke_0", (fx, fy, .3 + fh + .25))
    a.socket("spark_1", (fx, fy, .3 + fh + .2))          # the glowing throat
    a.socket("spark_0", (fx, ty - .2, .35))              # the tap hole
    a.socket("glow_0", (fx, ty - .4, 0))

    # cottage at the back right
    cx, cy = 2.0, 1.25
    w, d = r.uniform(1.4, 1.55), r.uniform(1.2, 1.3)
    hgt, pitch = r.uniform(1.0, 1.1), r.uniform(.75, .85)
    p.stage = 1
    p.box((w + .22, d + .22, .24), loc=(cx, cy, .12), bevel=.04,
          colour=lambda co, n: mix(C["stone_dark"], C["stone"], .4 + .6 * max(0, n.z)))
    z0 = .24
    door_x = cx - r.uniform(.2, .3)
    p.box((.56, .26, .1), loc=(door_x, cy - d / 2 - .2, .05), colour=C["stone"], bevel=.03)
    p.stage = 2
    if walls == "plank":
        kit.plank_walls(p, w, d, hgt, z0, cx=cx, cy=cy, boards=4)
    else:
        kit.timber_walls(p, w, d, hgt, z0, cx=cx, cy=cy, braces=r.random() < .5)
    p.stage = 3
    if walls == "stone":
        kit.stone_socle(p, w, d, .6, z0, cx=cx, cy=cy)
    kit.gable_end(p, w, d, pitch, z0 + hgt, C["plaster"] if walls == "timber" else C["plank"], cx=cx, cy=cy)
    p.box((.42, .08, .72), loc=(door_x, cy - d / 2 - .03, z0 + .36), colour=C["door"], bevel=.02)
    p.box((.05, .04, .05), loc=(door_x + .12, cy - d / 2 - .08, z0 + .38), colour=C["iron"])
    kit.window(p, a.wnd, door_x + .5, cy - d / 2, z0 + .62, "front")
    kit.window(p, a.wnd, cx + w / 2, cy + r.uniform(-.15, .15), z0 + .62, "side")
    p.stage = 4
    kit.gable_roof(p, w, d, pitch, z0 + hgt, cx=cx, cy=cy, oh=r.uniform(.22, .28), kind=roof)

    # bellows shed on the left: four posts, a pent roof falling away from the furnace
    sx0, sx1 = -1.95, -.75
    sy0, sy1 = .05, 1.3
    p.stage = 2
    for xx in (sx0, sx1):
        for yy in (sy0, sy1):
            p.box((.1, .1, 1.9 if xx == sx1 else 1.5), loc=(xx, yy, (1.9 if xx == sx1 else 1.5) / 2), colour=C["beam"], bevel=.015)
        p.box((.1, sy1 - sy0 + .1, .1), loc=(xx, (sy0 + sy1) / 2, 1.9 if xx == sx1 else 1.5), colour=C["beam"], bevel=.015)
    p.stage = 4
    sw = sx1 - sx0
    ang = math.atan2(.4, sw)
    lo, hi = {"plank": (C["plank_dark"], C["plank"]), "tile": (C["roof_tile_dark"], C["roof_tile"]),
              "thatch": (C["thatch_dark"], C["thatch"])}[shed_roof]
    n = 4
    for i in range(n):
        p.stage = 4 + .2 * i
        yy = sy0 - .2 + (sy1 - sy0 + .4) * (i + .5) / n
        p.box((sw + .45, (sy1 - sy0 + .4) / n * 1.03, .1 if shed_roof == "thatch" else .07),
              loc=((sx0 + sx1) / 2 - .05, yy, 1.75 + (i % 2) * .015), rot=(0, -ang, 0),
              colour=mix(lo, hi, .35 + .5 * ((i * 3) % 4) / 3), bevel=.02, sag=.02)
    p.stage = 5
    bx = (sx0 + sx1) / 2 - .05
    face_x = fx - face(.7)
    for k, yy in enumerate((fy - .3, fy + .3)):
        mn.bellows(p, bx, yy, L=1.0, W=.48, open_=r.uniform(.22, .34) if k else r.uniform(.12, .2), move=1)
    a.socket("hub_0", (bx, fy, .8))
    p.limb((bx + .75, fy, .52), (face_x + .05, fy, .62), .05, .05, seg=6, colour=C["iron"])   # tuyere into the furnace
    if drive == "wheel":
        wx, wy = -2.75, .55
        p.move = 2
        hub = mn.water_wheel(p, wx, wy, R=r.uniform(.8, .9), wood="dark")
        p.move = 0
        a.socket("hub_1", hub, yaw=0)                    # axle along y: faces the camera
        mn.leat(p, wx, wy + .1, 2.4, 1.92)
        p.limb((wx, wy + .2, .92), (sx0 + .1, wy + .2, .92), .05, .05, seg=6, colour=C["beam"])   # cam shaft to the bellows
    else:   # a long see-saw lever over the bellows with a rope handle
        p.box((.14, .14, 1.4), loc=(sx0 - .25, fy, .7), colour=C["beam"], bevel=.015)
        a.socket("hub_1", (sx0 - .25, fy, 1.38), yaw=0)     # no wheel here: nothing spins on hub_1
        p.move = 1                                        # the lever pumps with the bellows
        p.box((2.2, .1, .1), loc=(sx0 + .55, fy, 1.38), rot=(0, -.12, 0), colour=C["beam"], bevel=.015)
        for yy in (fy - .3, fy + .3):
            p.limb((bx - .15, yy, 1.3), (bx - .15, yy, .82), .015, .015, seg=4, colour=C["thatch_dark"])
        p.limb((sx0 - .5, fy, 1.42), (sx0 - .5, fy - .1, .8), .015, .015, seg=4, colour=C["thatch_dark"])
        p.box((.24, .06, .06), loc=(sx0 - .5, fy - .1, .78), colour=C["plank_dark"])
        p.move = 0

    # front yard: quench trough, bloom anvil, slag heap
    qx, qy = r.uniform(-1.05, -.9), -1.35
    mn.quench_trough(p, qx, qy)
    mn.anvil_stump(p, fx + .95, -.95)
    mn.slag_heap(p, -2.15, -1.25, r.uniform(.5, .62), r.uniform(.42, .5), r.uniform(.3, .38), seed=v * 5 + 2)
    if r.random() < .6:   # charging ladder up the furnace side
        lx = fx + face(1.2) + .25
        p.limb((lx + .35, fy - .2, 0), (lx - .1, fy - .2, fh + .2), .03, .03, seg=4, colour=C["plank_dark"])
        p.limb((lx + .35, fy + .2, 0), (lx - .1, fy + .2, fh + .2), .03, .03, seg=4, colour=C["plank_dark"])
        for k in range(7):
            t = (k + .5) / 7
            p.limb((lx + .35 - .45 * t, fy - .2, (fh + .2) * t), (lx + .35 - .45 * t, fy + .2, (fh + .2) * t),
                   .018, .018, seg=4, colour=C["plank"])
    Y.ridge_pennant(p, cx + w / 2 - .02, cy, z0 + hgt + pitch - .08, C["p_blue"], h=.6)   # batch 6: colour from every side
    kit.banner(p, cx - w / 2 - .15, cy - d / 2 + .05, 0, C["p_blue"], h=r.uniform(1.4, 1.6))

    a.socket("work_0", (fx + .55, ty - .4, 0), yaw=math.pi * 1.25)   # beside the tap hole, facing it, not in front of the fire
    a.socket("in_0", (2.55, -.45, 0), yaw=0)                       # ore
    a.socket("in_1", (2.45, -1.45, 0), yaw=0)                      # fuel
    a.socket("out_0", (.85, -1.85, 0), yaw=0)                      # iron blooms
    a.socket("door", (door_x, cy - d / 2 - .28, 0))
    a.socket("entry", (door_x, cy - d / 2 - 1.2, 0))
    pr.construction_site_at(p, fx, 1.9, 1.9, .3, 2.4, cy=fy)


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
