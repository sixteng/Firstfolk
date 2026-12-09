"""Profession hat: miner. Sits on the settler's `hat` socket (origin = where it rests on the head)."""
import parts.settler_props as P

META = {"id": "hat-miner", "kind": "prop", "variants": 2, "name": "Hat (miner)", "attach": "hat"}


def build(a):
    P.hat(a.p, "miner", a.rng, a.variant)
    P.clean(a.p)
