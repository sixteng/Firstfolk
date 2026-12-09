"""Profession hat: woodcutter. Sits on the settler's `hat` socket (origin = where it rests on the head)."""
import parts.settler_props as P

META = {"id": "hat-woodcutter", "kind": "prop", "variants": 2, "name": "Hat (woodcutter)", "attach": "hat"}


def build(a):
    P.hat(a.p, "woodcutter", a.rng, a.variant)
    P.clean(a.p)
