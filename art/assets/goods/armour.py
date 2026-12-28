"""Armour: a folded mail shirt with a leather cuirass laid on top, an iron cap beside it."""
import math
from kit import C, mix, mul
from parts.goods import carried, stack
from parts import armour as ar

META = {"id": "armour", "kind": "good", "name": "Armour",
        "stack": stack(2, 2, (.68, .46, .17), 8)}


def outline(n, e=.5):
    """n points evenly spaced along a rounded square (a superellipse), so the mail checks come out equal."""
    q = lambda c: math.copysign(abs(c) ** e, c)
    fine = [(q(math.cos(t * math.pi / 360)), q(math.sin(t * math.pi / 360))) for t in range(720)]
    run = [0.0]
    for (x0, y0), (x1, y1) in zip(fine, fine[1:] + fine[:1]):
        run.append(run[-1] + math.hypot((x1 - x0) * 1.4, y1 - y0))
    return [fine[min(range(720), key=lambda i: abs(run[i] - run[-1] * k / n))] for k in range(n)]


def build(a):
    p, r = a.p, a.rng
    with carried():
        # the mail shirt, folded once: a soft square pad with a crease round its middle, checkered as rings
        X, Y, H, x0 = .25, .18, .14, -.07
        U, V = 20, 6
        rim = outline(U)
        v = p.sphere(1, loc=(0, 0, 0), u=U, vv=V)
        cell = {}
        for f in {f for t in v for f in t.link_faces}:
            m = f.calc_center_median()
            cell[f] = math.floor(math.atan2(m.y, m.x) / (2 * math.pi) * U + .01) + \
                math.floor(math.acos(max(-1, min(1, m.z / m.length))) / math.pi * V)
        for t in v:
            rx, ry = rim[round(math.atan2(t.co.y, t.co.x) / (2 * math.pi) * U) % U]
            k = math.hypot(t.co.x, t.co.y) ** .45 * (.93 if abs(t.co.z) < .01 else 1.0) if abs(t.co.z) < .999 else 0
            t.co = (x0 + rx * X * k, ry * Y * k, (math.copysign(abs(t.co.z) ** .7, t.co.z) + 1) / 2 * H)
        at = {tuple(round(c, 4) for c in f.calc_center_median()): k for f, k in cell.items()}
        ar.mail_faces(p, v, lambda m: at[tuple(round(c, 4) for c in m)])
        # the cuirass on top, neck away from the camera, with an iron buckle and two straps
        pts = [(x0 + u, -.15 + w, H - .012) for u, w in ar.cuirass_outline(.4, .3)]
        top = p.prism(pts, (0, 0, .045), lambda co, n: mul(C["leather"], 1.15 if n.z > .5 else .7))
        p.box((.3, .035, .012), loc=(x0, -.1, H + .038), colour=ar.STRAP, wobble=0)
        p.box((.05, .05, .016), loc=(x0, -.1, H + .042), colour=C["iron_light"], wobble=0)
        ar.cap(p, .27, -.05, .02, r=.085, seg=7)
