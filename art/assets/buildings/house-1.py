"""House level 1 (capacity 10). The shape lives in art/tools/parts/house.py (shared by all three
levels so an upgrade reads as the same home growing)."""
from parts import house

META = {
    "id": "house-1",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "House (level 1)",
    "level": 1,
    # life effects: hearth smoke while someone is home, a flickering door lantern
    "effects": {"smoke_0": {"kind": "hearth", "rate": 0.8}, "glow_0": {"radius": 0.5}},
}


def build(a):
    house.build(a, 1)
