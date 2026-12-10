"""Brewery: wheat + water in, beer out.

Silhouette: a tall brewhouse with a steep roof crowned by a louvred roof lantern (the steam vent),
a wide double door thrown open at the front with a big copper kettle on its firebox in the doorway,
half out in the light. The copper dome under the lantern is the job prop. Dark standing casks
(not the golden beer keg good) stand by the left wall. Front = -y.
"""
import math
import kit
from kit import C, mix, smooth
from parts import food as fd
from parts import settlement as st
from parts import producers as pr
from parts import yards as Y

META = {
    "id": "brewery",
    "kind": "building",
    "size": "medium",
    "variants": 6,
    "name": "Brewery",
    # life effects (ASSET_SPEC): steam from the roof lantern, the fire under the kettle lights the apron
    "effects": {"smoke_0": {"kind": "steam", "rate": 1.2}, "glow_0": {"radius": 1.1}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    walls = ("timber", "stone", "plank", "timber", "stone", "plank")[v % 6]
    roof = ("tile", "thatch", "tile", "thatch", "tile", "thatch")[v % 6]
    lant_roof = "tile" if roof == "tile" else ("thatch" if v % 3 else "tile")
    side_shed = v % 3 != 2       # a malt store lean-to on the right
    a.mirror = v % 2 == 1
    w, d = r.uniform(2.9, 3.1), r.uniform(2.2, 2.35)
    hgt, pitch = r.uniform(1.55, 1.7), r.uniform(1.15, 1.3)
    cx, cy = -.25, .35
    z0 = .3
    dx = cx + r.uniform(-.25, .05)       # the wide doorway
    dw = 1.25

    p.stage = 1
    st.plinth(p, w + .3, d + .3, z0, cx=cx, cy=cy)
    p.box((dw + .4, 1.0, .14), loc=(dx, cy - d / 2 - .5, .07), colour=C["stone"], bevel=.03)   # threshold apron

    p.stage = 2
    if walls == "plank":
        kit.plank_walls(p, w, d, hgt, z0, cx=cx, cy=cy, boards=6)
    else:
        kit.timber_walls(p, w, d, hgt, z0, cx=cx, cy=cy, braces=False)
    p.stage = 3
    if walls == "stone":
        kit.stone_socle(p, w, d, hgt * .55, z0, cx=cx, cy=cy)
    kit.gable_end(p, w, d, pitch, z0 + hgt, C["plaster"] if walls == "timber" else C["plank_dark"], cx=cx, cy=cy)
    # the wide doorway: a dark opening in a heavy frame, both leaves swung open against the wall
    fy = cy - d / 2
    p.box((dw + .2, .1, 1.25), loc=(dx, fy - .03, z0 + .62), colour=C["beam"], wobble=0)
    p.box((dw, .1, 1.15), loc=(dx, fy - .05, z0 + .57), colour=C["window"], wobble=0)
    for k in (-1, 1):
        p.box((dw / 2, .07, 1.1), loc=(dx + k * (dw / 2 + .08 + dw / 4 * .9), fy - .14, z0 + .55),
              rot=(0, 0, k * .25), colour=C["door"], bevel=.015)
    xw = dx + dw / 2 + .7
    if xw < cx + w / 2 - .25:
        st.window(a, xw, fy, z0 + 1.0, "front", box=v % 2 == 0)
    st.window(a, cx - w / 2, cy + .3, z0 + 1.0, "left")
    st.window(a, cx + w / 2, cy - .1, z0 + 1.0, "right")

    # the kettle stands on the apron right in front of the open doorway, out from under the eave,
    # its vapour pipe running back into the wall
    p.stage = 3.5
    kx, ky = dx, fy - .62
    fd.kettle(p, kx, ky, z0=.14, r=r.uniform(.42, .47), h=.7, pipe_back=.62)
    a.fire.box((.3, .05, .12), loc=(kx, ky - .55, .27),                           # fire under the kettle (_FIRE)
               colour=lambda co, n: mix(C["ember"], C["fire"], smooth(.22, .32, co.z)))
    a.socket("glow_0", (kx, ky - .95, 0))

    p.stage = 4
    kit.gable_roof(p, w, d, pitch, z0 + hgt, oh=r.uniform(.28, .34), kind=roof, cx=cx, cy=cy)
    p.stage = 4.8
    lw = r.uniform(.8, 1.0)
    lx = cx + r.uniform(-.2, .2)
    fd.roof_lantern(p, lx, cy, z0 + hgt + pitch - .05, lw, .6, h=.48, kind=lant_roof)
    a.socket("smoke_0", (lx, cy, z0 + hgt + pitch - .05 + .48 + .45))   # steam out over the lantern's little roof

    p.stage = 5
    if side_shed:
        sx = cx + w / 2 + .55
        for k in (-1, 1):
            p.box((.08, .08, 1.15), loc=(sx + .45, cy + k * .7, .57), colour=C["beam"], bevel=.01)
        p.box((1.25, 1.7, .06), loc=(sx, cy, 1.25), rot=(0, .3, 0), colour=C["plank_dark"], bevel=.01)
        p.box((1.0, 1.4, .05), loc=(sx, cy, .03), colour=C["plank_dark"], bevel=.01)
        a.socket("in_0", (sx, cy, .06), yaw=math.pi / 2)       # wheat sacks in the malt store
    else:
        a.socket("in_0", (cx + w / 2 + .6, cy + .3, 0), yaw=math.pi / 2)
    # casks against the left wall
    bx = cx - w / 2 - .45
    fd.tun(p, bx, cy + .55, r=.36, h=.8, lid=True)
    fd.tun(p, bx - .1, cy - .2, r=.32, h=.7)
    if v % 2 == 0:
        p.cyl(.28, .28, .6, loc=(bx + .05, cy - .85, .3), rot=(math.pi / 2, 0, .2), seg=10,
              colour=lambda co, n: C["plank_dark"] if abs(n.z) < .95 or True else C["beam"])
    a.socket("in_1", (cx - w / 2 - .55, cy - d / 2 - .75, 0), yaw=0)          # water by the casks
    a.socket("out_0", (dx + dw / 2 + .75, fy - .85, 0), yaw=0)                # beer kegs by the door
    a.socket("work_0", (kx - .65, ky - .45, 0), yaw=math.pi / 2)              # stirring at the kettle
    Y.ridge_pennant(p, cx + w / 2 - .02, cy, z0 + hgt + pitch - .08, C["p_blue"], h=.6)   # batch 6: colour from every side
    st.pennant(p, cx - w / 2 + .05, cy, z0 + hgt + pitch * .2, C["p_blue"], h=.8) if v % 2 else \
        kit.banner(p, cx + w / 2 + .15, cy - d / 2 - .45, 0, C["p_blue"], h=r.uniform(1.4, 1.7))
    if r.random() < .6:
        st.bench(p, cx + w / 2 - .45, fy - .45, yaw=0)

    a.socket("door", (dx + .5, fy - .25, 0))
    a.socket("entry", (dx + .75, fy - 1.3, 0))
    pr.construction_site_at(p, cx, w, d, z0, hgt, cy=cy)


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
