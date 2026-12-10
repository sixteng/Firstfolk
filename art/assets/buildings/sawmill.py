"""Sawmill: logs in, planks and offcuts out.

Silhouette: one broad, open saw shed under a big mono-pitch roof (high at the front, so the camera
sees in), with a small lean-to office on one side. No gable cottage, so it can't be mistaken for the
woodcutter's hut.
Job prop, in the open yard in front of the shed: a big log raised high on two trestles, half sawn,
with pale boards peeled off its top, a wide bright pit-saw blade standing in the cut, and a pale
sawdust heap underneath. Front = -y.
"""
import math
import kit
from kit import C, mix, smooth
from parts import producers as pr
from parts import yards as Y

META = {
    "id": "sawmill",             # = building id in mods/base/production.json
    "kind": "building",
    "size": "medium",
    "variants": 6,
    "name": "Sawmill",
    # life effects: the pit saw rips up and down through the log; thin smoke from the office stove
    "effects": {"hub_0": {"motion": "pump", "axis": "up", "speed": 0.7, "amount": 0.22},
                "smoke_0": {"kind": "hearth", "rate": 0.6}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    shed_roof = ("plank", "tile", "plank", "thatch", "plank", "tile")[v % 6]
    office = ("plank", "timber", "stone", "plank", "timber", "plank")[v % 6]
    back_wall = ("half", "full", "half", "full", "half", "half")[v % 6]
    a.mirror = v % 2 == 1

    # the saw shed is the main mass; the office leans against its right side
    sw, sd = r.uniform(3.0, 3.25), r.uniform(2.0, 2.2)
    front_h, back_h = r.uniform(2.3, 2.45), r.uniform(1.55, 1.65)
    ow, od = r.uniform(1.05, 1.2), r.uniform(1.45, 1.6)
    sx = -.45
    sy = .55
    ox = sx + sw / 2 + ow / 2 + .02
    oy = sy - (sd - od) / 2 + .05
    ofh, obh = r.uniform(1.4, 1.5), 1.05          # office lean-to: high at the shed, low on the outside
    W = (ox + ow / 2) - (sx - sw / 2)
    cx = ((ox + ow / 2) + (sx - sw / 2)) / 2

    p.stage = 1  # foundation: packed-earth floor with a timber sill, office plinth, doorstep
    p.box((sw + .3, sd + .3, .08), loc=(sx, sy, .04), colour=C["dirt"], bevel=.02, wobble=.01)
    p.box((sw + .1, sd + 1.6, .05), loc=(sx, sy - .8, .025), colour=C["dirt"], bevel=.02, wobble=.01)  # trodden yard
    p.box((ow + .2, od + .2, .24), loc=(ox, oy, .12), bevel=.04,
          colour=lambda co, n: mix(C["stone_dark"], C["stone"], .4 + .6 * max(0, n.z)))
    z0 = .24
    door_x = ox + r.uniform(-.1, .1)
    p.box((.56, .28, .1), loc=(door_x, oy - od / 2 - .2, .05), colour=C["stone"], bevel=.03)

    # shed frame: three posts at the front, three at the back, beams, rafters, knee braces
    p.stage = 2
    xs = (-1, 0, 1)
    for px in xs:
        for py, hh in ((-1, front_h), (1, back_h)):
            p.box((.17, .17, hh), loc=(sx + px * (sw / 2 - .08), sy + py * (sd / 2 - .08), hh / 2),
                  colour=C["beam"], bevel=.02)
    p.box((sw + .15, .17, .17), loc=(sx, sy - sd / 2 + .08, front_h - .06), colour=C["beam"], bevel=.02)
    p.box((sw + .15, .17, .17), loc=(sx, sy + sd / 2 - .08, back_h - .06), colour=C["beam"], bevel=.02)
    ang = math.atan2(front_h - back_h, sd)
    for px in xs:
        p.box((.12, math.hypot(sd, front_h - back_h) + .5, .12),
              loc=(sx + px * (sw / 2 - .08), sy, (front_h + back_h) / 2 - .03), rot=(-ang, 0, 0), colour=C["beam"], bevel=.015)
    for px in (-1, 1):  # knee braces at the outer front posts
        x0 = sx + px * (sw / 2 - .08)
        p.limb((x0, sy - sd / 2 + .08, front_h - .6), (x0 - px * .5, sy - sd / 2 + .08, front_h - .1),
               .04, .04, seg=5, colour=C["beam"])
    # office frame
    for px in (-1, 1):
        for py in (-1, 1):
            hh = ofh if px < 0 else obh
            p.box((.1, .1, hh - z0), loc=(ox + px * ow / 2, oy + py * od / 2, z0 + (hh - z0) / 2), colour=C["beam"], bevel=.015)

    # walls: boarded back wall of the shed (the front and sides stay open), office walls
    p.stage = 3
    rows = 4 if back_wall == "half" else 7
    for i in range(rows):
        c = mix(C["plank_dark"], C["plank"], .3 + .7 * ((i * 3) % 5) / 4)
        p.box((sw - .1, .05, .21), loc=(sx, sy + sd / 2 - .03, .16 + i * .21), rot=(.05, 0, 0), colour=c, bevel=.008)
    if office == "stone":
        kit.stone_socle(p, ow, od, obh - z0, z0, cx=ox, cy=oy)
    elif office == "timber":
        p.box((ow, od, obh - z0), loc=(ox, oy, z0 + (obh - z0) / 2), bevel=.02,
              colour=lambda co, n: mix(C["plaster_shade"], C["plaster"], smooth(z0, obh, co.z)))
    else:
        for i in range(4):
            c = mix(C["plank_dark"], C["plank"], .35 + .65 * ((i * 7) % 5) / 4)
            p.box((ow + .02, od + .02, (obh - z0) / 4 * 1.05), loc=(ox, oy, z0 + (obh - z0) * (i + .5) / 4), colour=c, bevel=.008)
    # the triangle up to the high side is boards in every variant
    p.prism([(ox - ow / 2, oy - od / 2, obh), (ox + ow / 2, oy - od / 2, obh), (ox - ow / 2, oy - od / 2, ofh)],
            (0, od, 0), C["plank_dark"])
    p.box((.42, .08, .72), loc=(door_x, oy - od / 2 - .03, z0 + .36), colour=C["door"], bevel=.02)
    p.box((.05, .04, .05), loc=(door_x + .12, oy - od / 2 - .08, z0 + .38), colour=C["iron"])
    kit.window(p, a.wnd, ox + ow / 2, oy + .1, z0 + .5, "side")

    # roofs
    p.stage = 4
    pr.lean_to_roof(p, sx, sy, sw, sd, front_h, back_h, oh=.3, th=.12, kind=shed_roof)
    p.stage = 4.3
    pr.side_lean_to_roof(p, ox, oy, ow, od, ofh, obh, kind="plank" if shed_roof != "plank" else "tile")
    p.stage = 4.6  # stovepipe from the office
    p.cyl(.08, .08, .7, loc=(ox + .2, oy + .35, obh + .45), seg=8, colour=C["iron"])
    a.socket("smoke_0", (ox + .2, oy + .35, obh + .45 + .35 + .04))

    # finishing: the sawing trestle in the yard in front of the shed
    p.stage = 5
    log_len = r.uniform(2.6, 2.8)
    tx = sx + r.uniform(-.15, .1)
    ty = sy - sd / 2 - .85
    hub = pr.sawing_trestle(p, tx, ty, log_len, 1.05, boards=2 + v % 2, move=1)
    a.socket("hub_0", hub)
    pr.sawdust(p, tx + .15, ty - .05, r=.55, pale=True)
    pr.sawdust(p, tx - .9, ty + .2, r=.3, pale=True)
    a.socket("work_0", (tx + .35, ty - .55, 0), yaw=0)

    # stock: logs at the yard's left end, planks inside the shed, offcuts by the office
    a.socket("in_0", (sx - sw / 2 + .05, ty - .1, 0), yaw=math.pi / 2)
    a.socket("out_0", (sx + .1, sy + .15, .08), yaw=0)
    a.socket("out_1", (ox + .1, oy - od / 2 - .85, 0), yaw=0)

    Y.ridge_pennant(p, sx + sw / 2 - .1, sy - sd / 2 - .05, front_h + .05, C["p_blue"], h=.6)   # batch 6: colour from every side
    kit.banner(p, sx - sw / 2 - .05, sy + sd / 2 - .1, 0, C["p_blue"], h=r.uniform(1.4, 1.7))
    extras = ["barrel", "grindstone", "stump", "bench"]
    r.shuffle(extras)
    for e in extras[:r.randint(1, 3)]:
        if e == "barrel":
            p.cyl(.17, .15, .38, loc=(ox + ow / 2 + .25, oy - .3, .19), seg=10,
                  colour=lambda co, n: C["iron"] if abs(co.z - .08) < .03 or abs(co.z - .3) < .03 else C["plank_dark"])
        elif e == "grindstone":
            pr.grindstone(p, sx + sw / 2 - .5, sy + .35)
        elif e == "stump":
            kit.stump(p, sx - sw / 2 + .2, sy - sd / 2 - .3, s=r.uniform(.8, 1.05))
        elif e == "bench":
            p.box((.55, .22, .05), loc=(ox + ow / 2 + .1, oy + .45, .3), rot=(0, 0, math.pi / 2), colour=C["plank"], bevel=.01)
            for k in (-1, 1):
                p.box((.18, .06, .28), loc=(ox + ow / 2 + .1, oy + .45 + k * .22, .14), colour=C["plank_dark"])

    a.socket("door", (door_x, oy - od / 2 - .28, 0))
    a.socket("entry", (door_x, oy - od / 2 - 1.2, 0))
    pr.construction_site_at(p, cx, W, sd, .08, back_h - .2, cy=sy)


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
