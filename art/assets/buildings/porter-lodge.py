"""Porter lodge (depot add-on, batch 8): a long, low bunkhouse for 4 carriers.
The shape lives in art/tools/parts/depot_addons.py (shared with the warehouse)."""
from parts import depot_addons

META = {
    "id": "porter-lodge",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Porter lodge",
    "no_stock": True,     # bunks, not storage
    # life effects: hearth smoke while porters are home, a flickering door lantern on the porch
    "effects": {"smoke_0": {"kind": "hearth", "rate": 0.8}, "glow_0": {"radius": 0.5}},
}


def build(a):
    depot_addons.porter_lodge(a)
