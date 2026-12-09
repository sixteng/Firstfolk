"""Profession hat: farmer. Sits on the settler's `hat` socket (origin = where it rests on the head)."""
import parts.settler_props as P

META = {"id": "hat-farmer", "kind": "prop", "variants": 2, "name": "Hat (farmer)", "attach": "hat"}


def build(a):
    P.hat(a.p, "farmer", a.rng, a.variant)
    P.clean(a.p)
