"""House level 2 (capacity 16). The shape lives in art/tools/parts/house.py (shared by all three
levels so an upgrade reads as the same home growing)."""
from parts import house

META = {
    "id": "house-2",
    "kind": "building",
    "size": "medium",
    "variants": 6,
    "name": "House (level 2)",
    "level": 2,
    # life effects: hearth smoke while someone is home, a flickering door lantern
    "effects": {"smoke_0": {"kind": "hearth", "rate": 0.9}, "glow_0": {"radius": 0.5}},
}


def build(a):
    house.build(a, 2)
