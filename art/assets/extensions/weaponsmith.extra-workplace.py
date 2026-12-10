"""Weaponsmith extension "Second anvil": a small forge with glowing coals and an anvil on its stump under a
pent roof, a quench tub and swords, a spear and a shield on the rack, dark stone like the weaponsmith. Front = -y. Batch 9, worker Z2."""
from parts import extfire as X

META = {
    "id": "weaponsmith.extra-workplace",
    "kind": "building",
    "size": "extension",
    "variants": 4,
    "name": "Second anvil",
    "no_windows": True,
    "effects": {"smoke_0": {"kind": "hearth", "rate": .8}, "glow_0": {"radius": .8}, "spark_0": {"rate": .7}},
}


def build(a):
    v = a.variant
    a.mirror = v % 2 == 1
    X.second_anvil(a, ("tile", "thatch", "tile", "plank")[v], kind="weapon", seed=v)
