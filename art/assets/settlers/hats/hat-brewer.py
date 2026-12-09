"""Profession hat: brewer. Sits on the settler's `hat` socket (origin = where it rests on the head)."""
import parts.settler_props as P

META = {"id": "hat-brewer", "kind": "prop", "variants": 2, "name": "Hat (brewer)", "attach": "hat"}


def build(a):
    P.hat(a.p, "brewer", a.rng, a.variant)
    P.clean(a.p)
