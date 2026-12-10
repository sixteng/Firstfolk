"""Fisher's hut: fish from a nearby water body. No inputs, fish out.

Silhouette: a small plank hut raised on short stilts, a plank jetty running out from the front
edge (the game places the fisher on a shore, so the jetty hangs over the water), a rowboat pulled
up beside it and fishing nets drying on a pole rack. Jetty + nets are the job props. Front = -y.
"""
import math
import kit
from kit import C, mix
from parts import farmstead as fs
from parts import settlement as st
from parts import yards as Y
from parts import food

META = {
    "id": "fisher",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Fisher's hut",
    # life effects: thin smoke from the stovepipe
    "effects": {"smoke_0": {"kind": "hearth", "rate": 0.6}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    walls = ("plank", "plank", "timber", "plank", "timber", "plank")[v % 6]
    roof = ("thatch", "thatch", "tile", "thatch", "thatch", "tile")[v % 6]
    boat = (C["plank"], C["plank_dark"], C["plank"], mix(C["plank"], C["beam"], .4), C["plank"], C["plank_dark"])[v % 6]
    nets = 2 if v % 3 else 1
    a.mirror = v % 2 == 1

    hx, hy = .55, .75
    w, d = r.uniform(1.85, 2.05), r.uniform(1.45, 1.6)
    zs = r.uniform(.45, .55)            # deck height on the stilts
    hgt, pitch = r.uniform(1.05, 1.2), r.uniform(.8, .95)
    jx = -.75                           # jetty centre line
    z0 = zs + .08

    p.stage = 1  # foundation: shore sand, stone pads under the stilts, the shore end of the jetty
    p.sphere(1.0, loc=(-.1, -1.5, -.03), scale=(1.65, .95, .07), ico=2, jitter=.12, seed=v, smooth_shade=True,
             colour=lambda co, n: mix(C["sand"], C["dirt"], .3 + .4 * kit.noise.noise(co * 3 + kit.NOISE_OFS)))
    stilts = [(sx * (w / 2 - .05), sy * (d / 2 - .05)) for sx in (-1, 1) for sy in (-1, 1)] + [(0, -d / 2 - .25), (-w / 2 + .3, -d / 2 - .25)]
    for sx, sy in stilts:
        p.box((.26, .26, .12), loc=(hx + sx, hy + sy, .06), colour=C["stone"], bevel=.03)

    p.stage = 2  # frame: stilts, deck beams, corner posts (walls helpers tag their infill 3)
    for sx, sy in stilts:
        p.box((.13, .13, zs), loc=(hx + sx, hy + sy, zs / 2 + .06), colour=C["bark"], bevel=.015)
    for sy in (-1, 1):
        p.box((w + .12, .12, .1), loc=(hx, hy + sy * (d / 2 - .05), zs - .04), colour=C["beam"], wobble=0)
    p.box((w + .12, .12, .1), loc=(hx, hy - d / 2 - .25, zs - .04), colour=C["beam"], wobble=0)
    if walls == "plank":
        kit.plank_walls(p, w, d, hgt, z0, cx=hx, cy=hy, boards=4)
    else:
        kit.timber_walls(p, w, d, hgt, z0, cx=hx, cy=hy, braces=r.random() < .5)

    p.stage = 3  # deck and porch boards, gables, door, window, steps, jetty planks
    for i in range(7):
        p.box((w + .2, (d + .4) / 7 * .95, .07), loc=(hx, hy - .2 - (d + .4) / 2 + (d + .4) * (i + .5) / 7, zs + .035),
              colour=mix(C["plank_dark"], C["plank"], .3 + .6 * ((i * 7) % 5) / 4), wobble=0)
    kit.gable_end(p, w, d, pitch, z0 + hgt, C["plank"] if walls == "plank" else C["plaster"], cx=hx, cy=hy)
    door_x = hx + r.uniform(-.45, -.25)
    st.door(a, door_x, hy - d / 2, z0, w=.44, h=.78)
    st.window(a, hx + .5, hy - d / 2, z0 + .62, "front", w=.24, h=.22)
    st.window(a, hx + w / 2, hy + .1, z0 + .62, "right", w=.24, h=.22)
    for i in range(3):   # steps down from the porch
        p.box((.5, .22, .06), loc=(door_x, hy - d / 2 - .55 - i * .18, zs - .12 - i * .16), colour=C["plank_dark"], wobble=0)
    for sx in (-1, 1):
        p.box((.05, .62, .05), loc=(door_x + sx * .27, hy - d / 2 - .72, zs * .55), rot=(.9, 0, 0), colour=C["beam"], wobble=0)
    fs.jetty(p, jx, -.25, -2.66, w=.72, z=.34)
    p.box((.62, .9, .06), loc=(jx + .05, .05, .2), rot=(.45, 0, 0), colour=C["plank_dark"], wobble=0)   # ramp up to the jetty

    p.stage = 4  # roof
    kit.gable_roof(p, w, d, pitch, z0 + hgt, oh=.26, kind=roof, cx=hx, cy=hy)
    r.random()     # (was: 60% had a stovepipe; every hut has one now so every hut can smoke; rng order kept)
    p.stage = 4.6  # stovepipe
    p.cyl(.07, .07, .6, loc=(hx + .5, hy + .35, z0 + hgt + pitch * .5), seg=7, colour=C["iron"])
    a.socket("smoke_0", (hx + .5, hy + .35, z0 + hgt + pitch * .5 + .3 + .04))

    p.stage = 5  # finishing: boat, nets, mooring posts, banner, baskets
    fs.rowboat(p, 1.25, -1.55, yaw=math.pi / 2 + r.uniform(.25, .45), L=r.uniform(1.6, 1.8), colour=boat)
    p.limb((jx + .42, -2.55, 0), (jx + .42, -2.55, .62), .05, .045, seg=6, colour=C["bark"])          # mooring post
    p.cyl(.07, .07, .06, loc=(jx + .42, -2.55, .5), seg=6, colour=C["thatch_dark"])                     # rope coil on it
    fs.net_rack(p, -1.65, 1.05, L=r.uniform(1.3, 1.45), h=1.4, yaw=r.uniform(-.12, .12), nets=nets, seed=v)
    for i in range(1 + v % 2):   # wicker fish traps by the hut
        p.cyl(.13, .05, .42, loc=(hx + w / 2 + .25, hy - .55 + i * .35, .13), rot=(0, math.pi / 2, 0), seg=8,
              colour=lambda co, n: mix(C["thatch_dark"], C["thatch"], .4), smooth_shade=False)
    kit.banner(p, hx + w / 2 + .1, hy + d / 2 - .1, 0, C["p_blue"], h=r.uniform(1.3, 1.5))
    if r.random() < .5:
        fs.bucket(p, jx + .15, -2.2, z=.37, s=.8)
    if r.random() < .6:
        p.limb((jx - .25, -2.5, .37), (jx - .45, -1.2, 1.5), .02, .015, seg=4, colour=C["plank"])     # fishing rod leant on the jetty

    # ---- back (batch 6, every side counts): fish drying under the back eaves, a smoke barrel, a back window,
    # and a second boat turned over on trestles, so a boat shows from every turn
    rr = Y.rng(a, 71)
    yb = hy + d / 2
    Y.back_window(a, hx - .35, yb, z0 + .62, w=.24, h=.22)
    zr = z0 + hgt - .12
    p.limb((hx + .05, yb + .28, zr), (hx + w / 2 + .05, yb + .28, zr), .02, .02, seg=4, colour=C["bark"])
    for x in (hx + w / 2 - .02,):
        p.limb((x, yb + .02, zr), (x, yb + .28, zr), .02, .02, seg=4, colour=C["bark"])
    for i in range(4):
        food.hanging_fish(p, hx + .2 + i * .22, yb + .28, zr - .02)
    bx, by = hx + w / 2 - .15, yb + .55
    p.cyl(.2, .18, .55, loc=(bx, by, .275), seg=10, colour=lambda co, n: C["iron"] if abs(co.z - .1) < .03 or
          abs(co.z - .45) < .03 else (mix(C["plank_dark"], C["soot"], .5) if co.z > .48 else C["plank_dark"]))
    p.cyl(.22, .22, .04, loc=(bx, by, .57), seg=10, colour=C["beam"], smooth_shade=False)                # lid
    p.limb((bx - .12, by, .6), (bx + .12, by, .6), .015, .015, seg=3, colour=C["iron"])                  # handle
    ux, uy, L = hx - 1.1, yb + .62, 1.35
    for u in (-.4, .4):                                                                                    # trestles
        p.box((.06, .5, .06), loc=(ux + u, uy, .3), colour=C["bark"], wobble=0)
        for sy in (-1, 1):
            p.limb((ux + u, uy + sy * .2, 0), (ux + u, uy + sy * .2, .3), .025, .025, seg=4, colour=C["bark"])
    p.mark()
    fs.rowboat(p, 0, 0, yaw=0, L=L, wd=.56, colour=(C["plank_dark"] if boat == C["plank"] else C["plank"]), oars=False)
    for vv in p.since():                                                                                   # keel up
        vv.co.y, vv.co.z = -vv.co.y, .72 - vv.co.z
        vv.co.x += ux
        vv.co.y += uy
    p.limb((ux - .5, uy - .3, .0), (ux - .1, uy - .32, .8), .018, .015, seg=4, colour=C["plank"])         # an oar leant on it

    a.socket("out_0", (hx + .25, -.75, 0), yaw=0)                   # fish crates at the foot of the steps
    a.socket("work_0", (jx, -2.35, .37), yaw=0)                      # the fisher stands at the jetty end
    a.socket("door", (door_x, hy - d / 2 - 1.05, 0))
    a.socket("entry", (door_x, hy - d / 2 - 1.9, 0))
    st.site(p, w, d, z0, hgt + .2, cx=hx, cy=hy, planks_at=(hx - w / 2 - .75, hy + .1), stones_at=(hx + .2, -1.25),
            n_planks=8, n_stones=5)


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
