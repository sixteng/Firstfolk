"""Profession hat: miller. Sits on the settler's `hat` socket (origin = where it rests on the head)."""
import parts.settler_props as P

META = {"id": "hat-miller", "kind": "prop", "variants": 2, "name": "Hat (miller)", "attach": "hat"}


def build(a):
    P.hat(a.p, "miller", a.rng, a.variant)
    P.clean(a.p)
