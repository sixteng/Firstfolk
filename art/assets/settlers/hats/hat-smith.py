"""Profession hat: smith. Sits on the settler's `hat` socket (origin = where it rests on the head)."""
import parts.settler_props as P

META = {"id": "hat-smith", "kind": "prop", "variants": 2, "name": "Hat (smith)", "attach": "hat"}


def build(a):
    P.hat(a.p, "smith", a.rng, a.variant)
    P.clean(a.p)
