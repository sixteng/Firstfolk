"""Charcoal burner: logs in, charcoal out.

Silhouette: a low, round, smoking earth dome (the clamp) with a ring of dark vents and embers glowing
at its foot. Nothing else in the village is a turf dome. Beside it the burner's conical hut of poles
and bark (or turf, or thatch), and the bare frame of the next clamp waiting for logs. A rake and a
shovel lean at the hut. Front = -y.
"""
import math
import kit
from kit import C, mix, smooth
from parts import earthfire as ef
from parts import settlement as st

META = {
    "id": "charcoal-burner",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Charcoal burner",
    "no_windows": True,
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    hut = ("bark", "turf", "thatch", "bark", "turf", "thatch")[v % 6]
    a.mirror = v % 2 == 1

    cx, cy = .55, .2
    R = r.uniform(.95, 1.08)
    H = r.uniform(.72, .82)
    ef.clamp(a, cx, cy, R=R, H=H, seed=v, vents=6 + v % 2)
    a.socket("work_0", (cx - .15, cy - R - .45, 0), yaw=0)

    hx, hy = -1.45, .65
    hr = r.uniform(.78, .86)
    door = ef.cone_hut(a, hx, hy, r=hr, h=r.uniform(1.85, 2.0), kind=hut, seed=v)

    p.stage = 5
    # the next clamp waiting: pole and stakes; the logs pile up beside it
    fx, fy = 1.6, -1.3
    ef.clamp_frame(p, fx, fy, r=.42, h=.85)
    a.socket("in_0", (fx - .85, fy + .05, 0), yaw=math.pi / 2)
    # charcoal goes into a pallet in front of the hut
    st.pallet(a, "out_0", -.75, -1.35, yaw=r.uniform(-.2, .2), size=.7)
    ef.rake(p, hx + hr - .05, hy - .35, lean=(-.3, .12), yaw=.9)
    ef.shovel(p, hx + hr + .0, hy - .15, lean=(-.32, .06), yaw=.9)
    if r.random() < .7:
        ef.bucket(p, cx - R - .25, cy - .55, colour=C["water"])
    if v % 3 == 0:
        kit.stump(p, hx - .2, hy - hr - .75, s=.8)
    kit.banner(p, hx - hr - .1, hy + .25, 0, C["p_blue"], h=r.uniform(1.3, 1.5))

    a.socket("door", (door[0], door[1] - .1, 0))
    a.socket("entry", (door[0], door[1] - 1.05, 0))
    st.site(p, 2 * R, 2 * R, .05, .9, cx=cx, cy=cy, planks_at=(-.6, -1.4), stones_at=(1.3, -1.45), n_planks=6, n_stones=5)
