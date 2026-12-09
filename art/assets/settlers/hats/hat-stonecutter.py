"""Profession hat: stonecutter. Sits on the settler's `hat` socket (origin = where it rests on the head)."""
import parts.settler_props as P

META = {"id": "hat-stonecutter", "kind": "prop", "variants": 2, "name": "Hat (stonecutter)", "attach": "hat"}


def build(a):
    P.hat(a.p, "stonecutter", a.rng, a.variant)
    P.clean(a.p)
