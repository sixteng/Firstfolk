"""Wooden tools: a bundle of pale wooden hand tools tied with rope, for workers without iron tools.

Two rake handles and a pitchfork lie side by side (long axis x), the rake heads at one end and the
fork's wooden tines at the other, a mallet tucked on top, two rope ties. All pale wood and rope,
no iron and no crate, so it reads apart from the iron `tools` good at a glance.
"""
import math
from kit import C, mix
from parts.goods import carried, stack, rope_x

META = {"id": "wooden-tools", "kind": "good", "name": "Wooden tools",
        "stack": stack(1, 3, (0, .2, .1), 9)}

PALE = mix(C["plank"], C["log_end"], .45)


def build(a):
    p, r = a.p, a.rng
    with carried():
        L, rr, z = .74, .018, .03
        # three handles side by side: rake, pitchfork, rake
        for i, (yy, kind) in enumerate(((-.065, "rake"), (0.0, "fork"), (.065, "rake"))):
            dx = r.uniform(-.02, .02)
            x0, x1 = -L / 2 + dx, L / 2 + dx
            hc = PALE if i != 1 else C["plank"]
            p.limb((x0, yy, z), (x1, yy, z), rr, rr * .9, seg=5, colour=hc)
            if kind == "rake":   # crossbar at +x end with short pegs pointing down/forward
                p.box((.05, .2, .035), loc=(x1 + .01, yy + (.035 if yy > 0 else -.035), z), colour=PALE, bevel=.006)
                for k in range(5):
                    p.box((.018, .018, .055), loc=(x1 + .02, yy + (.035 if yy > 0 else -.035) - .08 + k * .04, z - .03), rot=(0, .5, 0),
                          colour=C["log_end"], wobble=0)
            else:                # pitchfork: three wooden tines spreading at -x end
                for k in (-1, 0, 1):
                    p.limb((x0 + .02, yy, z), (x0 - .2, yy + k * .06, z + .015), .013, .007, seg=4, colour=PALE)
        # mallet on top of the bundle
        mx = r.uniform(-.06, -.02)
        p.limb((mx - .2, .0, z + .045), (mx + .12, 0, z + .045), .013, .013, seg=5, colour=C["plank_dark"])
        p.cyl(.055, .055, .15, loc=(mx + .15, 0, z + .05), rot=(math.pi / 2, 0, 0), seg=8, colour=C["log_end"])
        # two rope ties
        for x in (-.25, .24):
            rope_x(p, x, 0, z + .005, .088, w=.03)
