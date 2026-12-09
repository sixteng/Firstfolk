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
}


def build(a):
    house.build(a, 1)
