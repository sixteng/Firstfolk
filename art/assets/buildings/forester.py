"""Forester's hut: plants saplings around it (extraction "planting"); no goods in or out.

Silhouette: a small timber hut at the forest edge with a fenced nursery bed beside it: rows of tiny
green saplings in dark soil. The bed is the job prop. Around it: a copper watering can, a spade
stuck in the soil, a small open seed sack and a rain barrel. Deliberately NOT the woodcutter: no
log pile, no chopping block, no lean-to woodshed; green and growing instead. Front = -y.
Life: thin hearth smoke from the hut chimney.
"""
import math
import kit
from kit import C, mix, mul, smooth
from mathutils import noise, Vector
from parts import settlement as st
from parts import producers as pr
from parts import goods as gd
from parts import backs as B

META = {
    "id": "forester",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Forester's hut",
    "no_stock": True,     # planks only for building; planting puts saplings on the map, no piles
    "effects": {"smoke_0": {"kind": "hearth", "rate": .7}},
}


def sapling(p, x, y, kind, h, seed):
    """A knee-high young tree: thin stem, a small crown (leafy ball or pine cone)."""
    p.limb((x, y, .1), (x, y, .1 + h * .55), .018, .012, seg=4, colour=C["bark"])
    if kind == "pine":
        p.cyl(h * .25, 0.0, h * .66, loc=(x, y, .1 + h * .55), seg=6, colour=lambda co, n: mix(C["pine_dark"], C["pine"], smooth(.1, .1 + h, co.z)))
    else:
        p.sphere(h * .27, loc=(x, y, .1 + h * .7), scale=(1, 1, .9), u=6, vv=4, jitter=.12, seed=seed,
                 colour=lambda co, n: mix(C["leaf"], C["leaf_light"], .3 + .5 * max(0, n.z)))


def watering_can(p, x, y, yaw=0.0):
    c, s = math.cos(yaw), math.sin(yaw)
    def at(u, v, z):
        return (x + c * u - s * v, y + s * u + c * v, z)
    p.cyl(.11, .1, .2, loc=(x, y, .1), seg=9, colour=lambda co, n: mix(C["copper_dark"], C["copper"], .4 + .5 * max(0, n.z)))
    p.limb(at(.07, 0, .06), at(.27, 0, .22), .022, .014, seg=5, colour=C["copper_dark"])       # spout
    p.cyl(.03, .035, .03, loc=at(.28, 0, .225), rot=(0, 1.0, yaw), seg=6, colour=C["copper"])   # rose
    p.limb(at(-.08, 0, .2), at(.03, 0, .27), .012, .012, seg=4, colour=C["copper_dark"])        # handle
    p.limb(at(.03, 0, .27), at(.08, 0, .2), .012, .012, seg=4, colour=C["copper_dark"])


def spade(p, x, y, lean=.15, yaw=0.0):
    """A spade stuck in the soil: blade half buried, handle up with a T grip."""
    top = (x + math.sin(lean) * math.cos(yaw) * .8, y + math.sin(lean) * math.sin(yaw) * .8, .15 + math.cos(lean) * .8)
    p.box((.16, .025, .2), loc=(x, y, .13), rot=(0, lean, yaw), colour=C["iron_light"], bevel=.006)
    p.limb((x, y, .22), top, .018, .016, seg=5, colour=C["plank"])
    p.limb((top[0] - .06 * math.cos(yaw), top[1] - .06 * math.sin(yaw), top[2]),
           (top[0] + .06 * math.cos(yaw), top[1] + .06 * math.sin(yaw), top[2]), .016, .016, seg=4, colour=C["plank_dark"])


def build(a):
    p, r, v = a.p, a.rng, a.variant
    walls = ("timber", "plank", "timber", "stone", "plank", "timber")[v % 6]
    roof = ("thatch", "thatch", "tile", "thatch", "tile", "thatch")[v % 6]
    trees = ("mixed", "pine", "leafy", "mixed", "pine", "leafy")[v % 6]
    a.mirror = v % 2 == 1
    w, d = r.uniform(1.75, 1.95), r.uniform(1.5, 1.65)
    hgt, pitch = r.uniform(1.0, 1.12), r.uniform(.8, .95)
    cx = -.75
    # nursery bed to the right of the hut, a little forward
    bx0, bx1 = cx + w / 2 + .45, cx + w / 2 + .45 + r.uniform(1.3, 1.45)
    by0, by1 = -d / 2 - .55, d / 2 - .05
    bcx, bcy = (bx0 + bx1) / 2, (by0 + by1) / 2

    p.stage = 1
    st.plinth(p, w + .26, d + .26, .26, cx=cx)
    z0 = .26
    door_x = cx + r.uniform(-.35, -.15)
    p.box((.62, .28, .11), loc=(door_x, -d / 2 - .23, .055), colour=C["stone"], bevel=.03)
    # the bed: dark tilled soil in a low plank border
    p.box((bx1 - bx0, by1 - by0, .14), loc=(bcx, bcy, .05), bevel=.03,
          colour=lambda co, n: mix(C["dirt_dark"], C["mud"], .5 + .5 * noise.noise(co * 6 + Vector((3.0, 1.0, 0)))) if n.z > .5 else C["dirt_dark"])
    for (sx, sy, lx, ly) in ((bcx, by0, bx1 - bx0 + .08, .06), (bcx, by1, bx1 - bx0 + .08, .06),
                             (bx0, bcy, .06, by1 - by0), (bx1, bcy, .06, by1 - by0)):
        p.box((lx, ly, .18), loc=(sx, sy, .08), colour=C["plank_dark"], bevel=.01, wobble=0)

    p.stage = 2
    if walls == "plank":
        kit.plank_walls(p, w, d, hgt, z0, cx=cx)
    else:
        kit.timber_walls(p, w, d, hgt, z0, cx=cx, braces=r.random() < .6)
    p.stage = 3
    if walls == "stone":
        kit.stone_socle(p, w, d, .5, z0, cx=cx)
    kit.gable_end(p, w, d, pitch, z0 + hgt, C["plaster"] if walls == "timber" else C["plank"], cx=cx)
    st.door(a, door_x, -d / 2, z0, w=.46, h=.78)
    st.window(a, door_x + .72, -d / 2, z0 + .64, "front", box=True)
    st.window(a, cx - w / 2, r.uniform(-.25, .25), z0 + .64, "left")

    p.stage = 4
    kit.gable_roof(p, w, d, pitch, z0 + hgt, oh=r.uniform(.24, .3), kind=roof, cx=cx)
    p.stage = 4.5
    chx = cx - w / 2 + .38
    st.chimney(p, chx, .25, z0 + hgt + .2, .95, s=.28)
    a.socket("smoke_0", (chx, .25, z0 + hgt + .2 + .95 - .25 + .07))

    p.stage = 5
    # saplings: rows across the bed, sizes growing towards the back (planted earlier)
    rows, cols = 3, 4
    for i in range(rows):
        for j in range(cols):
            x = bx0 + (bx1 - bx0) * (j + .5) / cols + r.uniform(-.04, .04)
            y = by0 + (by1 - by0) * (i + .5) / rows + r.uniform(-.03, .03)
            kind = trees if trees != "mixed" else ("pine" if (i + j) % 2 else "leafy")
            sapling(p, x, y, kind, r.uniform(.5, .6) + .1 * i, v * 31 + i * 5 + j)
    # a low wattle fence on the back and outer sides of the bed (keeps deer off), open to the front
    st.fence(p, bx0 - .12, by1 + .14, bx1 + .14, by1 + .14, post_every=.7)
    st.fence(p, bx1 + .14, by0 + .1, bx1 + .14, by1 + .14, post_every=.7)
    watering_can(p, bx0 + .35, by0 - .3, yaw=r.uniform(-.4, .4))
    spade(p, bx1 - .2, by0 + .12, lean=.18, yaw=r.uniform(.2, .6))
    # the seed sack: small, open, by the hut corner
    sx, sy = cx + w / 2 + .2, -d / 2 - .3
    top = gd.sack(p, sx, sy, 0, .55, C["sack"], C["sack_tie"], squash=.85, seed=v)
    p.sphere(.05, loc=(sx, sy, top - .01), scale=(1, 1, .4), u=6, vv=3, colour=C["bark_dark"])   # seeds/cones
    # a rain barrel at the back corner for watering
    st.barrel(p, cx + w / 2 + .22, d / 2 - .1, s=r.uniform(.9, 1.05))
    kit.banner(p, cx - w / 2 - .14, -d / 2 - .22, 0, C["p_blue"], h=r.uniform(1.2, 1.45))
    if r.random() < .5:
        st.bench(p, cx - w / 2 - .05, d / 2 + .3, L=.65)
    if v % 3 == 2:   # a heeled-in bundle of bare-root whips leaning on the wall
        for k in range(4):
            bx = cx + w / 2 + .1
            p.limb((bx, -.2 + k * .07, .02), (bx + .15, -.2 + k * .07 + .03, .75 + .05 * k), .015, .008, seg=4,
                   colour=C["bark"])

    # batch 6, the back: a second seed bed of seedlings behind the hut, a back window, a ridge pennant
    p.stage = 3
    B.back_window(a, cx + .2, d / 2, z0 + .64, shutter=False)
    p.stage = 5
    B.seed_bed(p, cx - .1, d / 2 + .6, w=1.35, d=.55, n=8, seed=v)
    B.ridge_pennant(p, cx + w / 2 - .2, 0, z0 + hgt + pitch + .08)

    a.socket("work_0", (bcx - .2, by0 - .25, 0), yaw=0)       # tending the bed from the front
    a.socket("door", (door_x, -d / 2 - .28, 0))
    a.socket("entry", (door_x, -d / 2 - 1.15, 0))
    pr.construction_site_at(p, cx, w, d, z0, hgt)


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
