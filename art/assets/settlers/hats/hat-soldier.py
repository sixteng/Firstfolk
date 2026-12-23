"""Profession hat: iron kettle helmet with a player-colour band and plume. Sits on the settler's `hat` socket (origin = where it rests on the head)."""
import parts.settler_props as P

META = {"id": "hat-soldier", "kind": "prop", "variants": 2, "name": "Hat (soldier)", "attach": "hat"}


def build(a):
    P.hat(a.p, "soldier", a.rng, a.variant)
    P.clean(a.p)
