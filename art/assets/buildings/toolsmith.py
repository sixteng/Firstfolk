"""Toolsmith: iron + planks in, tools out.

Silhouette: a homely timber workshop whose right half is an open-fronted forge bay under the same
roof: from the camera you look straight in at the glowing hearth with its sooty hood and a stone
flue through the roof. The job prop is the big dark anvil on its log block in front of the bay,
with a grindstone beside it and a peg board of saws, axes and hammers on the front wall.
Tells apart from the weaponsmith (all stone, heavy square chimney, spear rack, dummy) by its
warm timber/plaster walls, the open bay and the slim flue. Front = -y.
"""
import math
import kit
from kit import C, mix
from parts import settlement as st
from parts import producers as pr
from parts import smithy as sm
from parts import farmyard as fy
from parts import backs as B

META = {
    "id": "toolsmith",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Toolsmith",
    # life effects (ASSET_SPEC): forge coals flicker and light the open wing, hearth smoke from the flue,
    # sparks off the anvil, the bellows pump ("axis": "up"; variants without bellows keep an empty hub_0)
    "effects": {"smoke_0": {"kind": "hearth", "rate": 1.1}, "glow_0": {"radius": 1.2},
                "spark_0": {"rate": 1.0},
                "hub_0": {"motion": "pump", "axis": "up", "speed": .8, "amount": .04}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    walls = ("timber", "plank", "timber", "stone", "plank", "timber")[v % 6]
    roof = ("thatch", "tile", "tile", "thatch", "thatch", "tile")[v % 6]
    wing_roof = ("plank", "tile", "plank", "plank", "thatch", "tile")[v % 6]
    bay_side = ("plank", "plank", "wattle")[v % 3]
    a.mirror = v % 2 == 1
    wr, wb = r.uniform(1.45, 1.6), r.uniform(1.35, 1.5)     # closed cottage (left) and open forge wing (right)
    d = r.uniform(1.75, 1.9)
    db = d - .1
    hgt, pitch = r.uniform(1.1, 1.22), r.uniform(.8, .92)
    cx = -.2
    w = wr + wb
    xl, xr = cx - w / 2, cx + w / 2
    rx = xl + wr / 2                    # cottage centre
    bx = xr - wb / 2                    # wing centre
    z0 = .3
    fh, bh = z0 + hgt + r.uniform(.42, .5), z0 + hgt - .15    # wing roof: high open front, low back

    p.stage = 1
    st.plinth(p, w + .3, d + .3, z0, cx=cx + .05)
    door_x = rx - r.uniform(.15, .3)
    p.box((.62, .3, .12), loc=(door_x, -d / 2 - .25, .06), colour=C["stone"], bevel=.03)
    # the forge floor: beaten earth darkened by soot
    p.box((wb - .1, db - .15, .02), loc=(bx + .05, 0, z0 + .005), colour=mix(C["dirt_dark"], C["soot"], .35), wobble=0)

    p.stage = 2
    if walls == "plank":
        kit.plank_walls(p, wr, d, hgt, z0, cx=rx, boards=3)
    else:
        kit.timber_walls(p, wr, d, hgt, z0, cx=rx, braces=r.random() < .6)
    # the wing: corner posts and a front lintel, open to the camera
    x1 = xr + .05
    for y, hh in ((-db / 2, fh), (db / 2, bh)):
        p.box((.13, .13, hh - z0), loc=(x1, y, (hh + z0) / 2), colour=C["beam"])
    p.box((wb + .15, .14, .14), loc=(bx + .05, -db / 2, fh - .06), colour=C["beam"], bevel=.015)
    p.limb((x1, -db / 2, fh - .45), (x1 - .4, -db / 2, fh - .05), .035, .035, seg=4, colour=C["beam"])   # knee brace
    p.stage = 3
    if walls == "stone":
        kit.stone_socle(p, wr, d, .5, z0, cx=rx)
    kit.gable_end(p, wr, d, pitch, z0 + hgt, C["plaster"] if walls != "plank" else C["plank"], cx=rx)
    if bay_side == "wattle":
        side = lambda co, n: mix(C["thatch_dark"], C["plank_dark"], .4 + .3 * kit.noise.noise(co * 9))
    else:
        side = lambda co, n: mix(C["plank_dark"], C["plank"], .3 + .3 * kit.noise.noise(co * 4))
    p.box((wb, .07, bh - z0), loc=(bx + .05, db / 2 - .03, (bh + z0) / 2), colour=side, wobble=0)
    # the right side wall only half way up, so the hearth glow shows from the side as well
    p.box((.07, db - .1, .7), loc=(x1, .1, z0 + .35), colour=side, wobble=0)
    st.door(a, door_x, -d / 2, z0, w=.46, h=.8)
    st.window(a, xl, r.uniform(-.25, .25), z0 + .68, "left")
    # tools hung on the front wall between the door and the forge
    sm.tool_rack(p, door_x + .62, -d / 2 - .02, facing=-1, L=.66, z=z0 + .02, h=.78, seed=v)

    # the forge near the front of the wing (hearth 1/3, flue 4.5, bellows 5 inside the helper)
    fs_ = sm.hearth(a, bx + .12, db / 2 - .5, w=.85, d=.7, h=.85, flue_h=r.uniform(1.35, 1.5), bellows=v % 3 != 2,
                    move=1)
    a.socket("smoke_0", fs_["flue"])
    a.socket("hub_0", fs_["bellows"])

    p.stage = 4
    kit.gable_roof(p, wr, d, pitch, z0 + hgt, oh=r.uniform(.26, .32), kind=roof, cx=rx)
    pr.lean_to_roof(p, bx + .07, 0, wb - .05, db, fh, bh, oh=.18, kind=wing_roof)
    r.random()

    p.stage = 5
    # the anvil in front of the forge, the job prop, with a quench tub and a grindstone
    ax, ay = bx - .05, -d / 2 - .55
    az = sm.anvil(p, ax, ay, yaw=r.uniform(-.15, .15), s=1.35)
    a.socket("spark_0", (ax, ay, az))
    a.socket("glow_0", (bx + .05, -db / 2 - .1, 0))          # at the open front of the forge wing
    a.socket("work_0", (ax - .5, ay - .05, 0), yaw=math.pi / 2)
    sm.quench_tub(p, ax + .6, ay + .25)
    pr.grindstone(p, xr + .55, .45)
    kit.banner(p, xl - .15, -d / 2 - .2, 0, C["p_blue"], h=r.uniform(1.25, 1.5))
    if v % 2 == 0:
        fy.hanging_sign(p, xr + .1, -db / 2 + .05, fh - .25, C["p_blue"], out=(1, 0), size=.36)

    a.socket("in_0", (xl - .5, .35, 0), yaw=math.pi / 2)              # iron bars by the left wall
    a.socket("in_1", (rx + .1, d / 2 + .55, 0), yaw=0)               # planks (for handles) behind
    a.socket("out_0", (xr + .6, -d / 2 - .45, 0), yaw=0)             # finished tools out front right

    extras = ["barrel", "bench", "scrap"]
    r.shuffle(extras)
    for e in extras[:r.randint(1, 2)]:
        if e == "barrel":   # (batch 6: the quench barrel at the back stands in for it)
            pass
        elif e == "bench":
            st.bench(p, door_x + .6, -d / 2 - .6)
        else:   # (batch 6: the scrap heap behind the forge is drawn on every variant below)
            pass

    # batch 6, the back: a quench barrel and a scrap pile behind the forge wing, a few tools on its back
    # wall, a back window in the cottage and a ridge pennant
    p.stage = 3
    B.back_window(a, rx + .35, d / 2, z0 + .68, shutter=False)
    p.stage = 5
    B.water_butt(p, bx - .35, d / 2 + .4, s=.95)
    B.scrap_pile(p, bx + .3, d / 2 + .5, r=.26, seed=v)
    B.ridge_pennant(p, xl + .2, 0, z0 + hgt + pitch + .08)

    a.socket("door", (door_x, -d / 2 - .3, 0))
    a.socket("entry", (door_x, -d / 2 - 1.2, 0))
    pr.construction_site_at(p, cx, w, d, z0, hgt)


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
