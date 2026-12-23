"""Profession hat: the guard tower's unarmed watchman: a wool hood. Sits on the settler's `hat` socket (origin = where it rests on the head)."""
import parts.settler_props as P

META = {"id": "hat-guard", "kind": "prop", "variants": 2, "name": "Hat (guard)", "attach": "hat"}


def build(a):
    P.hat(a.p, "guard", a.rng, a.variant)
    P.clean(a.p)
