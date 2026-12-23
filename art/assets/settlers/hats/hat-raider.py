"""Raider's headgear: a horned leather cap with a fur brim, or a shaggy fur hood. No player colour: raiders
belong to nobody. Sits on the settler's `hat` socket (origin = where it rests on the head)."""
import parts.settler_props as P

META = {"id": "hat-raider", "kind": "prop", "variants": 2, "name": "Hat (raider)", "attach": "hat"}


def build(a):
    P.hat(a.p, "raider", a.rng, a.variant)
    P.clean(a.p)
