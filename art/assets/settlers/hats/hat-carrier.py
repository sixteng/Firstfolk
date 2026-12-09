"""Profession hat: carrier. Sits on the settler's `hat` socket (origin = where it rests on the head)."""
import parts.settler_props as P

META = {"id": "hat-carrier", "kind": "prop", "variants": 2, "name": "Hat (carrier)", "attach": "hat"}


def build(a):
    P.hat(a.p, "carrier", a.rng, a.variant)
    P.clean(a.p)
