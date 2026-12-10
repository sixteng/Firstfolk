"""Toolsmith extension "Second anvil": a small forge with glowing coals and an anvil on its stump under a
pent roof, a quench tub and saws, axes and hammers on the rack. Front = -y. Batch 9, worker Z2."""
from parts import extfire as X

META = {
    "id": "toolsmith.extra-workplace",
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
    X.second_anvil(a, ("thatch", "tile", "thatch", "plank")[v], kind="tool", seed=v)
