"""Woodcutter's hut. The reference building: copy this file's shape for new buildings.

- META says what the asset is; build.py reads it.
- build(a) draws ONE variant into a.p using kit parts. Every random choice goes through a.rng,
  so variant k is always the same mesh.
- Tag every part with its construction stage (a.p.stage) before drawing it:
  1 foundation, 2 frame, 3 walls/doors/windows, 4..4.9 roof from the eaves up, 5 finishing props.
  kit.construction_site() adds stakes, scaffolding and shrinking material piles.
- Window glass goes through a.wnd so it glows at night. Banners/signs use the player colour.
- Goods are NOT baked in: stock piles are sockets, the game stacks real goods there.
"""
import math
import random
import kit
from kit import C, mix, smooth
from parts import backs as B

META = {
    "id": "woodcutter",          # = building id in mods/base/production.json
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Woodcutter's hut",
    # life effects: hearth smoke from the chimney
    "effects": {"smoke_0": {"kind": "hearth", "rate": 0.8}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    # Discrete looks cycle over the variant index so every set of 6 shows the spread;
    # continuous sizes come from the seeded rng.
    walls = ("timber", "plank", "timber", "stone", "plank", "timber")[v % 6]
    roof = ("thatch", "thatch", "tile", "thatch", "thatch", "tile")[v % 6]
    a.mirror = v % 2 == 1
    w, d = r.uniform(2.35, 2.75), r.uniform(1.85, 2.15)
    hgt, pitch = r.uniform(1.15, 1.35), r.uniform(.85, 1.05)

    p.stage = 1  # foundation: a stone plinth and a doorstep
    p.box((w + .3, d + .3, .32), loc=(0, 0, .16),
          colour=lambda co, n: mix(C["stone_dark"], C["stone"], .4 + .6 * max(0, n.z)), bevel=.05)
    z0 = .32
    door_x = r.uniform(-.75, -.4)
    p.box((.7, .3, .12), loc=(door_x, -d / 2 - .25, .06), colour=C["stone"], bevel=.03)

    p.stage = 2  # frame / corner posts; the infill inside the wall helpers is tagged 3
    if walls == "plank":
        kit.plank_walls(p, w, d, hgt, z0)
    else:
        kit.timber_walls(p, w, d, hgt, z0, braces=r.random() < .7)
    p.stage = 3  # gables, door, windows
    if walls == "stone":
        kit.stone_socle(p, w, d, .5, z0)
    kit.gable_end(p, w, d, pitch, z0 + hgt, C["plaster"] if walls == "timber" else C["plank"])
    p.box((.48, .08, .8), loc=(door_x, -d / 2 - .03, z0 + .4), colour=C["door"], bevel=.02)
    p.box((.05, .04, .05), loc=(door_x + .15, -d / 2 - .08, z0 + .42), colour=C["iron"])
    kit.window(p, a.wnd, door_x + 1.1, -d / 2, z0 + .7, "front")
    kit.window(p, a.wnd, -w / 2, r.uniform(-.3, .3), z0 + .7, "side")

    p.stage = 4  # roof, from the eaves up
    kit.gable_roof(p, w, d, pitch, z0 + hgt, oh=r.uniform(.28, .36), kind=roof)
    # chimney: 75% of huts drew one from the main rng; the rest now get one from their own rng (so
    # every hut can smoke and the rng order of everything after stays as it was)
    rc = r if r.random() < .75 else random.Random(a.seed + 1)
    p.stage = 4.5
    cx = rc.uniform(.3, .85) * (1 if rc.random() < .6 else -1)
    p.box((.32, .32, 1.3), loc=(cx, .35, z0 + hgt + .55),
          colour=lambda co, n: mix(C["stone_dark"], C["stone"], smooth(1.5, 3.2, co.z)), bevel=.03)
    a.socket("smoke_0", (cx, .35, z0 + hgt + .55 + .65 + .02))

    p.stage = 5  # finishing: lean-to woodshed, chopping block, banner, props
    lw = r.uniform(.85, 1.05)
    for sy in (-1, 1):
        p.box((.08, .08, 1.1), loc=(w / 2 + lw - .1, sy * .8, .55), colour=C["beam"], bevel=.01)
    p.box((lw + .1, 1.9, .07), loc=(w / 2 + lw / 2 - .05, 0, 1.15), rot=(0, .32, 0), colour=C["plank_dark"], bevel=.01)
    p.box((lw, 1.7, .06), loc=(w / 2 + lw / 2, 0, .03), colour=C["plank_dark"], bevel=.01)  # floor boards
    a.socket("out_0", (w / 2 + lw / 2, 0, .06), yaw=math.pi / 2)   # logs stack under the lean-to

    bx, by = r.uniform(-1.75, -1.4), r.uniform(-1.75, -1.45)
    p.cyl(.2, .2, .3, loc=(bx, by, .15), seg=8, colour=lambda co, n: C["log_end"] if n.z > .9 else C["bark"])
    if r.random() < .6:  # axe left in the block
        p.limb((bx, by, .3), (bx + .12, by - .05, .62), .02, .02, colour=C["plank_dark"], seg=5)
        p.box((.03, .15, .1), loc=(bx + .02, by - .01, .33), rot=(.3, 0, .4), colour=C["iron"], bevel=.01)
    a.socket("work_0", (bx + .35, by + .1, 0), yaw=-math.pi / 2)
    kit.banner(p, -w / 2 - .1, d / 2 - .05, 0, C["p_blue"], h=r.uniform(1.3, 1.6))

    extras = ["barrel", "bench", "stump", "sawhorse"]
    r.shuffle(extras)
    for e in extras[:r.randint(1, 3)]:
        if e == "barrel":
            p.cyl(.17, .15, .38, loc=(-w / 2 - .25, -d / 2 + .1, .19), seg=10,
                  colour=lambda co, n: C["iron"] if abs(co.z - .08) < .03 or abs(co.z - .3) < .03 else C["plank_dark"])
        elif e == "bench":
            p.box((.75, .22, .05), loc=(door_x + 1.05, -d / 2 - .32, .3), colour=C["plank"], bevel=.01)
            for sx in (-1, 1):
                p.box((.06, .18, .28), loc=(door_x + 1.05 + sx * .3, -d / 2 - .32, .14), colour=C["plank_dark"])
        elif e == "stump":
            kit.stump(p, w / 2 + .3, -d / 2 - .9, s=r.uniform(.8, 1.1))
        elif e == "sawhorse":
            for sx in (-1, 1):
                p.limb((.9 + sx * .25, -1.6 - .15, 0), (.9 + sx * .25, -1.6 + .15, .45), .03, .03, seg=5, colour=C["plank_dark"])
                p.limb((.9 + sx * .25, -1.6 + .15, 0), (.9 + sx * .25, -1.6 - .15, .45), .03, .03, seg=5, colour=C["plank_dark"])
            kit.log_x(p, (.9, -1.6, .47), length=.8, r=.07)

    # batch 6, the back: a back window, a stacked log pile and the splitting block with split billets,
    # and a ridge pennant so the player colour shows from every turn
    p.stage = 3
    B.back_window(a, r.uniform(.2, .5), d / 2, z0 + .7)
    p.stage = 5
    kit.log_pile(p, -.45, d / 2 + .6, yaw=0.0, rows=(4, 3, 2) if v % 3 == 0 else (3, 2, 1))
    B.split_block(p, .75, d / 2 + .7, axe=v % 3 != 1, billets=3, seed=v)
    B.ridge_pennant(p, -w / 2 + .25, 0, z0 + hgt + pitch + .08)

    a.socket("door", (door_x, -d / 2 - .3, 0))
    a.socket("entry", (door_x, -d / 2 - 1.25, 0))   # where the worn path meets the hut
    kit.construction_site(p, w, d, z0, hgt)


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
