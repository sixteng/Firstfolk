"""Tools: an open crate with an axe, a hammer and a pick sticking out, plus a saw blade."""
import math
from kit import C
from parts.goods import carried, stack, crate

META = {"id": "tools", "kind": "good", "name": "Tools",
        "stack": stack(2, 2, (.44, .32, .22), 8)}


def build(a):
    p, r = a.p, a.rng
    with carried():
        top = crate(p, .4, .26, .13, C["plank_dark"])
        # handles lean out of the crate
        for x, lean, head in ((-.1, .45, "axe"), (.03, -.3, "hammer"), (.12, .2, "pick")):
            z0 = .03
            tip = (x + math.sin(lean) * .34, .0, z0 + math.cos(lean) * .34)
            p.limb((x, 0, z0), tip, .017, .015, seg=5, colour=C["plank"])
            hx, hy, hz = tip
            if head == "axe":
                p.box((.05, .03, .1), loc=(hx + .02, hy, hz - .02), rot=(0, lean, 0), colour=C["iron_light"], bevel=.006)
            elif head == "hammer":
                p.box((.1, .045, .045), loc=(hx, hy, hz), rot=(0, lean, 0), colour=C["iron_bar"], bevel=.008)
            else:
                p.limb((hx - .09, hy, hz - .02), (hx + .09, hy, hz - .03), .014, .008, seg=4, colour=C["iron_light"])
        p.box((.3, .012, .08), loc=(0, .1, top + .01), rot=(0, .15, 0), colour=C["iron_light"], wobble=0)
