"""Profession hat: builder. Sits on the settler's `hat` socket (origin = where it rests on the head)."""
import parts.settler_props as P

META = {"id": "hat-builder", "kind": "prop", "variants": 2, "name": "Hat (builder)", "attach": "hat"}


def build(a):
    P.hat(a.p, "builder", a.rng, a.variant)
    P.clean(a.p)
