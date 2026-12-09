"""Profession hat: baker. Sits on the settler's `hat` socket (origin = where it rests on the head)."""
import parts.settler_props as P

META = {"id": "hat-baker", "kind": "prop", "variants": 2, "name": "Hat (baker)", "attach": "hat"}


def build(a):
    P.hat(a.p, "baker", a.rng, a.variant)
    P.clean(a.p)
