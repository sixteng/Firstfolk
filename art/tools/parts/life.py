"""Shared helpers for batch 4 "alive" markers (ASSET_SPEC "Life effects"): flickering lanterns and the
small moving-part bookkeeping. Fire faces go through a.fire, moving parts set p.move while drawn."""
from kit import C


def lantern(a, x, y, z, glow, out=(0, -1), bracket=.2, strength=.4):
    """A small iron wall lantern hanging from a bracket that sticks out of a wall at (x, y), its top at
    height z. out = the direction away from the wall (unit x/y). The flame box is live fire (_FIRE,
    dim by default) and the light pool socket `glow` sits on the ground under it."""
    p = a.p
    ox, oy = out
    lx, ly = x + ox * bracket, y + oy * bracket
    # bracket arm along `out`
    p.box((.04 + abs(ox) * (bracket - .04), .04 + abs(oy) * (bracket - .04), .03),
          loc=(x + ox * bracket / 2, y + oy * bracket / 2, z), colour=C["iron"], wobble=0)
    p.box((.02, .02, .06), loc=(lx, ly, z - .04), colour=C["iron"], wobble=0)            # hook
    p.box((.13, .13, .03), loc=(lx, ly, z - .08), colour=C["iron"], wobble=0)            # cap
    a.fire(strength).box((.08, .08, .11), loc=(lx, ly, z - .15), colour=C["fire"], wobble=0)
    for sx in (-1, 1):                                                                   # two corner bars
        p.box((.015, .015, .11), loc=(lx + sx * .045, ly - .045, z - .15), colour=C["iron"], wobble=0)
    p.box((.12, .12, .03), loc=(lx, ly, z - .22), colour=C["iron"], wobble=0)            # base
    a.socket(glow, (lx, ly, 0))


class moving:
    """with moving(p, n): everything drawn inside gets _MOVE = n (moves with socket hub_<n-1>)."""
    def __init__(self, p, n):
        self.p, self.n = p, n

    def __enter__(self):
        self.keep, self.p.move = self.p.move, self.n
        return self.p

    def __exit__(self, *exc):
        self.p.move = self.keep
