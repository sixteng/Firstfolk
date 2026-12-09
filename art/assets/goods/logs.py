"""Logs: one felled, de-branched trunk section. Two variants (straight / shorter with a branch stub)."""
import kit
from kit import C
from parts.goods import carried, stack

META = {"id": "logs", "kind": "good", "variants": 2, "name": "Logs",
        "stack": stack(1, 4, (0, .18, .155), 10, taper=True)}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    with carried():
        if v == 0:
            rad = .085
            kit.log_x(p, (0, 0, rad), length=r.uniform(.74, .8), r=rad)
        else:
            rad = .09
            kit.log_x(p, (0, 0, rad), length=r.uniform(.64, .7), r=rad, yaw=.04)
            p.limb((.12, 0, rad * 1.7), (.17, -.05, rad * 2.5), .026, .014, seg=5, colour=C["bark_dark"])
