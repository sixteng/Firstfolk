"""House level 0 (capacity 6). The shape lives in art/tools/parts/house.py (shared by all three
levels so an upgrade reads as the same home growing)."""
from parts import house

META = {
    "id": "house-0",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "House (level 0)",
    "level": 0,
    # life effects: hearth smoke while someone is home
    "effects": {"smoke_0": {"kind": "hearth", "rate": 0.7}},
}


def build(a):
    house.build(a, 0)
