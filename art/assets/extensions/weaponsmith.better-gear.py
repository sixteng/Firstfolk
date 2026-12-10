"""Weaponsmith extension "Additional anvil tools": a free-standing rack under a narrow plank hood, hung with
tongs of several jaws and hammers big to small, swage tops on the shelf, a swage block on a stump in
front and a grindstone for edges, in the weaponsmith's dark wood and stone. Front = -y. Batch 9, worker Z2."""
from parts import extfire as X

META = {
    "id": "weaponsmith.better-gear",
    "kind": "building",
    "size": "extension",
    "variants": 4,
    "name": "Additional anvil tools",
    "no_windows": True,
}


def build(a):
    v = a.variant
    a.mirror = v % 2 == 1
    X.anvil_tools(a, kind="weapon", seed=v)
