"""Salt: a small squat sack, cold white, tied with dark iron wire, crystal lumps on top."""
from kit import C, mix
from parts.goods import carried, stack, sack, lump

META = {"id": "salt", "kind": "good", "name": "Salt",
        "stack": stack(2, 2, (.3, .26, .22), 12)}


def build(a):
    p, r = a.p, a.rng
    with carried():
        top = sack(p, 0, 0, 0, .85, mix(C["salt"], C["water"], .3), C["iron"], squash=.8, seed=6)
        for i in range(4):
            lump(p, .035, (r.uniform(-.09, .09), r.uniform(-.06, .06), .2 + r.uniform(0, .02)), (1, 1, 1),
                 C["salt"], seed=i + 20, jitter=.1)
