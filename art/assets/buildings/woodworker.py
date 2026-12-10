"""Woodworker's workshop: planks + logs in, wooden tools out.

Silhouette: a small cottage with an open-fronted plank workshop built onto its right side, a big
wooden great wheel standing at the open front (the job prop: it drives the lathe by a cord and
spins while working), a workbench with a vice along the back wall, a shaving horse, pale shavings
on the floor, and finished rakes and handles leaning on the cottage wall. Deliberately NOT the
sawmill: no saw pit, no blade, no log trestle. Front = -y.
Life: hearth smoke from the cottage chimney; the great wheel (_MOVE 1, hub_0) spins.
"""
import math
import kit
from kit import C, mix, mul, smooth
from parts import settlement as st
from parts import producers as pr
from parts import backs as B

META = {
    "id": "woodworker",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Woodworker's workshop",
    "effects": {"smoke_0": {"kind": "hearth", "rate": .9},
                "hub_0": {"motion": "spin", "speed": .6}},
}


def shavings(p, x, y, r=.3):
    """A low heap of pale curly shavings (decoration, not stock); cheaper than pr.sawdust."""
    p.sphere(r, loc=(x, y, 0), scale=(1, .8, .18), ico=1, jitter=.2, seed=int(x * 13 + y * 7), smooth_shade=True,
             colour=lambda co, n: mix(C["log_end"], C["plank"], .3 + .4 * kit.noise.noise(co * 5)))


def great_wheel(a, x, y, R=.5):
    """Wheel standing in the x-z plane (axle along y, facing the camera) on an A-frame.
    The rim and spokes are the moving part; the frame stays still."""
    p = a.p
    zc = R + .12
    for sy in (-1, 1):                      # A-frame legs either side of the wheel
        yy = y + sy * .1
        p.limb((x - .3, yy, 0), (x, yy, zc + .04), .03, .025, seg=5, colour=C["beam"])
        p.limb((x + .3, yy, 0), (x, yy, zc + .04), .03, .025, seg=5, colour=C["beam"])
    p.limb((x, y - .16, zc), (x, y + .16, zc), .025, .025, seg=6, colour=C["iron"])     # axle
    p.move = 1
    seg = 14
    for i in range(seg):                    # rim from short straight felloes
        a0, a1 = 2 * math.pi * i / seg, 2 * math.pi * (i + 1) / seg
        p.limb((x + R * math.cos(a0), y, zc + R * math.sin(a0)), (x + R * math.cos(a1), y, zc + R * math.sin(a1)),
               .035, .035, seg=4, colour=C["plank"] if i % 2 else mix(C["plank"], C["plank_dark"], .5))
    for i in range(6):                      # spokes
        ang = math.pi * i / 6
        p.limb((x - R * math.cos(ang), y, zc - R * math.sin(ang)), (x + R * math.cos(ang), y, zc + R * math.sin(ang)),
               .018, .018, seg=4, colour=C["plank_dark"])
    p.cyl(.07, .07, .09, loc=(x, y, zc), rot=(math.pi / 2, 0, 0), seg=8, colour=C["log_end"])   # hub
    # crank handle on the front face
    p.limb((x + R * .55, y - .05, zc), (x + R * .55, y - .2, zc), .02, .02, seg=4, colour=C["plank_dark"])
    p.move = 0
    a.socket("hub_0", (x, y, zc), yaw=0.0)    # axis along y (towards the camera)
    return zc


def build(a):
    p, r, v = a.p, a.rng, a.variant
    walls = ("timber", "plank", "stone", "timber", "plank", "timber")[v % 6]
    roof = ("tile", "thatch", "thatch", "tile", "thatch", "thatch")[v % 6]
    shed_roof = ("plank", "plank", "thatch", "plank", "tile", "plank")[v % 6]
    a.mirror = v % 2 == 1
    w, d = r.uniform(1.45, 1.6), r.uniform(1.6, 1.75)
    hgt, pitch = r.uniform(1.05, 1.15), r.uniform(.8, .92)
    cx = -1.0
    # the open workshop: from the cottage's right wall to sx1
    sx0, sx1 = cx + w / 2, cx + w / 2 + r.uniform(1.55, 1.7)
    sy0, sy1 = -d / 2 - .1, d / 2
    shx = (sx0 + sx1) / 2
    sh_hi, sh_lo = hgt + .3, hgt - .15

    p.stage = 1
    st.plinth(p, w + .26, d + .26, .28, cx=cx)
    z0 = .28
    door_x = cx + r.uniform(-.2, -.05)
    p.box((.6, .28, .11), loc=(door_x, -d / 2 - .23, .055), colour=C["stone"], bevel=.03)
    p.box((sx1 - sx0, sy1 - sy0, .08), loc=(shx, (sy0 + sy1) / 2, .04), bevel=.02,                 # plank floor
          colour=lambda co, n: mix(C["plank_dark"], C["plank"], .4) if n.z > .5 else C["plank_dark"])

    p.stage = 2
    if walls == "plank":
        kit.plank_walls(p, w, d, hgt, z0, cx=cx, boards=4)
    else:
        kit.timber_walls(p, w, d, hgt, z0, cx=cx, braces=r.random() < .6)
    for (px, py, ph) in ((sx1 - .05, sy0 + .05, sh_lo), (sx1 - .05, sy1 - .05, sh_lo),
                         (shx, sy1 - .05, (sh_hi + sh_lo) / 2)):
        p.box((.09, .09, ph), loc=(px, py, ph / 2), colour=C["beam"], bevel=.01)
    p.box((.08, sy1 - sy0, .08), loc=(sx1 - .05, (sy0 + sy1) / 2, sh_lo - .04), colour=C["beam"], bevel=.01)

    p.stage = 3
    if walls == "stone":
        kit.stone_socle(p, w, d, .5, z0, cx=cx)
    kit.gable_end(p, w, d, pitch, z0 + hgt, C["plaster"] if walls == "timber" else C["plank"], cx=cx)
    st.door(a, door_x, -d / 2, z0, w=.46, h=.78)
    st.window(a, cx - w / 2, r.uniform(-.25, .25), z0 + .64, "left")
    st.window(a, door_x + .5, -d / 2, z0 + .64, "front", w=.22, h=.24)
    # workshop back wall: vertical boards; the right side is half-boarded, the front is open
    n = 5
    for i in range(n):
        bx = sx0 + (sx1 - sx0) * (i + .5) / n
        hh = sh_hi + (sh_lo - sh_hi) * (i + .5) / n
        p.box(((sx1 - sx0) / n * 1.02, .06, hh), loc=(bx, sy1, hh / 2),
              colour=mix(C["plank_dark"], C["plank"], .3 + .4 * ((i * 5) % 3) / 2), bevel=.008, wobble=.01)
    p.box((.06, (sy1 - sy0) * .55, sh_lo * .6), loc=(sx1, sy1 - (sy1 - sy0) * .275, sh_lo * .3),
          colour=C["plank_dark"], bevel=.008)

    p.stage = 4
    kit.gable_roof(p, w, d, pitch, z0 + hgt, oh=r.uniform(.24, .3), kind=roof, cx=cx)
    # mono-pitch shed roof: boards running down from the cottage wall (high, -x) to the outer posts (low, +x)
    ang = math.atan2(sh_hi - sh_lo, sx1 - sx0)
    L = (sx1 - sx0 + .25) / math.cos(ang)
    lo, hi = {"plank": (C["plank_dark"], C["plank"]), "tile": (C["roof_tile_dark"], C["roof_tile"]),
              "thatch": (C["thatch_dark"], C["thatch"])}[shed_roof]
    nb = 5
    span = sy1 - sy0 + .3
    for i in range(nb):
        p.stage = 4.1 + .6 * i / nb
        p.box((L, span / nb * 1.03, .07), loc=(shx + .1, sy0 - .15 + span * (i + .5) / nb, (sh_hi + sh_lo) / 2 + .05 + (i % 2) * .012),
              rot=(0, ang, 0), colour=mix(lo, hi, .35 + .5 * ((i * 3) % 4) / 3), bevel=.01, wobble=.01)
    p.stage = 4
    p.stage = 4.5
    chx = cx - w / 2 + .35
    st.chimney(p, chx, .3, z0 + hgt + .2, .95, s=.28)
    a.socket("smoke_0", (chx, .3, z0 + hgt + .2 + .95 - .25 + .07))

    p.stage = 5
    # workbench along the back wall, with a wooden leg vice at its right end
    bx, by = shx - .1, sy1 - .32
    p.box((1.05, .38, .07), loc=(bx, by, .58), colour=C["plank"], bevel=.012)
    for kx in (-1, 1):
        for ky in (-1, 1):
            p.box((.07, .07, .54), loc=(bx + kx * .44, by + ky * .13, .3), colour=C["plank_dark"], wobble=0)
    p.box((.06, .06, .5), loc=(bx + .48, by - .22, .36), colour=C["plank_dark"], bevel=.006)           # vice chop
    p.limb((bx + .48, by - .32, .5), (bx + .48, by - .12, .5), .018, .018, seg=4, colour=C["log_end"])  # vice screw
    p.box((.3, .07, .04), loc=(bx - .2, by + .05, .64), rot=(0, 0, .3), colour=C["log_end"], bevel=.005)  # a part on the bench
    # tools on the back wall
    for k in range(3):
        p.box((.03, .02, .26), loc=(bx - .35 + k * .17, sy1 - .05, .95), rot=(0, .15 * (k - 1), 0),
              colour=C["plank_dark"], wobble=0)
    # shaving horse in the workshop's front-left corner
    hx, hy = sx0 + .4, sy0 + .5
    p.box((.85, .14, .06), loc=(hx, hy, .38), rot=(0, -.08, 0), colour=C["plank"], bevel=.01)
    for kx in (-.35, .3):
        p.limb((hx + kx, hy - .07, 0), (hx + kx, hy, .37), .025, .025, seg=4, colour=C["plank_dark"])
        p.limb((hx + kx, hy + .07, 0), (hx + kx, hy, .37), .025, .025, seg=4, colour=C["plank_dark"])
    p.box((.24, .16, .12), loc=(hx + .12, hy, .48), rot=(0, -.2, 0), colour=C["plank_dark"], bevel=.01)  # bridge
    p.box((.05, .05, .5), loc=(hx + .05, hy, .52), rot=(0, .35, 0), colour=C["beam"], wobble=0)          # swinging arm
    # pale shavings on the floor
    shavings(p, hx + .25, hy - .05, r=.32)
    shavings(p, bx - .1, by - .35, r=.3)
    # the great wheel at the open front, right side; a cord runs back to the lathe spindle at the bench
    wx, wy = sx1 - .55, sy0 - .2
    zc = great_wheel(a, wx, wy, R=r.uniform(.5, .56))
    p.limb((wx, wy + .02, zc + .5), (bx + .35, by - .1, .7), .008, .008, seg=3, colour=C["sack_tie"])
    p.box((.5, .08, .08), loc=(bx + .25, by - .1, .7), colour=C["plank_dark"], wobble=0)                # lathe bed on the bench
    # finished rakes and handles leaning on the cottage front wall
    for k in range(r.randint(2, 3)):
        lx = cx - w / 2 + .3 + k * .14
        p.limb((lx, -d / 2 - .32, 0), (lx + .04, -d / 2 - .08, .85), .017, .015, seg=4, colour=C["log_end"])
        if k == 0:   # a rake head on top of the first
            p.box((.26, .05, .04), loc=(lx + .04, -d / 2 - .1, .86), colour=C["log_end"], bevel=.005)
    kit.banner(p, sx1 + .15, sy0 - .05, 0, C["p_blue"], h=r.uniform(1.25, 1.45))
    if r.random() < .5:
        st.barrel(p, cx - w / 2 - .25, d / 2 - .15)

    # batch 6, the back: boards seasoning on a rack against the workshop's back wall, a sawhorse,
    # a back window in the cottage and a ridge pennant
    p.stage = 3
    B.back_window(a, cx + .15, d / 2, z0 + .64, shutter=False)
    p.stage = 5
    B.plank_rack(p, shx + .05, sy1 + .2, L=1.2, yaw=math.pi, planks=4, seed=v)
    B.sawhorse(p, sx1 - .45, sy1 + .8, yaw=.3 + .2 * (v % 3))
    B.ridge_pennant(p, cx - w / 2 + .2, 0, z0 + hgt + pitch + .08)

    a.socket("in_0", (cx - w / 2 - .45, -.15, 0), yaw=math.pi / 2)       # planks along the left wall
    a.socket("in_1", (cx, d / 2 + .5, 0), yaw=0)                         # logs behind the cottage
    a.socket("out_0", (sx0 + .3, sy0 - .6, 0), yaw=0)                  # wooden tools in front of the shop
    a.socket("work_0", (bx, by - .45, 0), yaw=0)                         # at the bench, facing the back wall
    a.socket("door", (door_x, -d / 2 - .28, 0))
    a.socket("entry", (door_x, -d / 2 - 1.15, 0))
    st.site(p, sx1 - cx + w / 2, d, z0, hgt + pitch * .5, cx=(cx - w / 2 + sx1) / 2,
            planks_at=(cx - w / 2 - .6, -d / 2 + .2), stones_at=(sx0 + .1, -d / 2 - .8), n_planks=8, n_stones=5)


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
