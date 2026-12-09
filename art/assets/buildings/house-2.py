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
}


def build(a):
    house.build(a, 2)
