"""Stone: a cut building block from the quarry. Two variants (squat block / taller block with a chisel edge)."""
from kit import C, mix, smooth
from parts.goods import carried, stack

META = {"id": "stone", "kind": "good", "variants": 2, "name": "Stone",
        "stack": stack(2, 2, (.37, .3, .225), 12)}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    col = lambda co, n: mix(C["stone_dark"], C["stone_block"], .45 + .55 * smooth(-.2, 1, n.z))
    with carried():
        if v == 0:
            w, d, h = r.uniform(.32, .35), r.uniform(.25, .27), .21
            p.box((w, d, h), loc=(0, 0, h / 2), rot=(0, 0, r.uniform(-.04, .04)), colour=col, bevel=.03)
        else:
            w, d, h = r.uniform(.29, .31), .24, .22
            p.box((w, d, h * .8), loc=(0, 0, h * .4), colour=col, bevel=.03)
            p.box((w * .86, d * .82, h * .25), loc=(.015, 0, h * .8 + h * .1), colour=col, bevel=.02)
