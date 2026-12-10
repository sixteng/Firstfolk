"""Salt-works: salt from a salt deposit (mountains).

Silhouette: an open boiling house: a broad roof on bare posts with open sides and open gables,
and under it two shallow iron pans on low stone hearths, white crust in the pans and fire glowing
in the hearth mouths. Job prop: the pans plus white salt heaps beside them, and a raised plank brine
tank with a trough at the back. No walls, so it can't be confused with a workshop. Front = -y.
"""
import math
import kit
from kit import C, mix, smooth
from parts import food as fd
from parts import settlement as st
from parts import producers as pr
from parts import yards as Y

META = {
    "id": "salt-works",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Salt works",
    "no_windows": True,
    # life effects (ASSET_SPEC): the pan fires flicker and light the open front, steam rises off the
    # ridge, hearth smoke from the flue
    "effects": {"smoke_0": {"kind": "hearth", "rate": .9}, "smoke_1": {"kind": "steam", "rate": 1.3},
                "glow_0": {"radius": 1.3}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    roof = ("thatch", "tile", "thatch", "tile", "thatch", "tile")[v % 6]
    back = ("half", "none", "half", "half", "none", "half")[v % 6]
    pans = 2 if v % 3 != 2 else 1
    a.mirror = v % 2 == 1
    w, d = r.uniform(2.3, 2.5), r.uniform(1.6, 1.75)
    ph, pitch = r.uniform(1.8, 1.9), r.uniform(.6, .7)
    cx, cy = -.1, .2

    p.stage = 1   # packed floor with a stone kerb
    p.box((w + .3, d + .3, .1), loc=(cx, cy, .05), colour=lambda co, n: mix(C["paved"], C["dirt"], .35), bevel=.03, wobble=.01)

    p.stage = 2   # posts and beams
    for sx in (-1, 0, 1):
        for sy in (-1, 1):
            if sx == 0 and sy < 0:
                continue   # keep the front open
            p.box((.14, .14, ph), loc=(cx + sx * w / 2, cy + sy * d / 2, .1 + ph / 2), colour=C["beam"], bevel=.015)
    for sy in (-1, 1):
        p.box((w + .2, .14, .14), loc=(cx, cy + sy * d / 2, ph + .05), colour=C["beam"], bevel=.015)
    for sx in (-1, 0, 1):
        p.box((.12, d + .15, .12), loc=(cx + sx * w / 2, cy, ph + .15), colour=C["beam"], bevel=.015)
        p.limb((cx + sx * w / 2, cy - d / 2, ph + .2), (cx + sx * w / 2, cy, ph + .1 + pitch), .05, .05, seg=5, colour=C["beam"])
        p.limb((cx + sx * w / 2, cy + d / 2, ph + .2), (cx + sx * w / 2, cy, ph + .1 + pitch), .05, .05, seg=5, colour=C["beam"])

    p.stage = 3   # hearths and pans, half-height back wall, brine tank
    if back == "half":
        for i in range(3):
            c = mix(C["plank_dark"], C["plank"], .3 + .7 * ((i * 3) % 5) / 4)
            p.box((w - .1, .05, .22), loc=(cx, cy + d / 2 - .02, .2 + i * .22), colour=c, bevel=.008)
    pw = (w - .5) / pans - .1
    for i in range(pans):
        x = cx - (w - .5) / 2 + (w - .5) * (i + .5) / pans
        fd.salt_pan(a, x, cy - d / 2 + .3, w=pw, d=.8)
    a.socket("glow_0", (cx - .25, cy - d / 2 - .45, 0))                       # in front of the pan fires
    a.socket("smoke_1", (cx + .2, cy, ph + .2 + pitch + .1))                 # steam out along the ridge
    bx, by = cx + w / 2 + .5, cy + .25
    fd.brine_tank(p, bx, by, w=.75, d=.7, h=.5, legs=.45)

    p.stage = 4
    kit.gable_roof(p, w, d, pitch, ph + .2, oh=r.uniform(.18, .22), kind=roof, cx=cx, cy=cy)
    p.stage = 4.6     # a short stone flue above each hearth, through the roof
    st.chimney(p, cx - w / 2 + .45, cy + .35, ph + .3, .9, s=.26)
    a.socket("smoke_0", (cx - w / 2 + .45, cy + .35, ph + .3 + .9 - .18))

    p.stage = 5
    # white salt heaps drying in front of the pans, a rake, a shovel
    hx = cx - (w - .5) / 2 + .2
    fd.salt_heap(p, cx + w / 2 - .45, cy - d / 2 - .35, r=.28, seed=v)
    fd.salt_heap(p, cx + w / 2 - .1, cy - d / 2 - .15, r=.2, seed=v + 3)
    if v % 2 == 0:
        fd.salt_heap(p, hx - .3, cy - d / 2 - .3, r=.22, seed=v + 7)
    p.limb((cx + .1, cy - d / 2 - .4, 0), (cx + .45, cy - d / 2 - .1, 1.1), .02, .02, seg=4, colour=C["plank"])
    p.box((.3, .05, .1), loc=(cx + .45, cy - d / 2 - .1, 1.15), rot=(0, .3, .4), colour=C["plank_dark"], wobble=0)
    # a firewood stack against the left side (decoration: the hearths' fuel comes with the job)
    for k in range(2):
        for i in range(3 - k):
            kit.log_x(p, (cx - w / 2 - .3, cy + .1 + (i - 1 + k * .5) * .17, .08 + k * .14), length=.7, r=.07, yaw=math.pi / 2)
    a.socket("out_0", (cx - w / 2 - .4, cy - d / 2 - .55, 0), yaw=0)
    a.socket("work_0", (cx, cy - d / 2 + .15, .1), yaw=0)
    Y.ridge_pennant(p, cx + w / 2 - .02, cy, ph + .2 + pitch - .08, C["p_blue"], h=.6)   # batch 6: colour from every side
    kit.banner(p, cx - w / 2 - .1, cy + d / 2 + .1, 0, C["p_blue"], h=r.uniform(1.3, 1.6))
    if r.random() < .5:
        st.barrel(p, bx + .05, by - .7)

    a.socket("door", (cx + .3, cy - d / 2 - .25, 0))
    a.socket("entry", (cx + .3, cy - d / 2 - 1.15, 0))
    pr.construction_site_at(p, cx, w, d, .1, ph, cy=cy)


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
