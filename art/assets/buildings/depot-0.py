"""Depot level 0. The shape lives in art/tools/parts/depot.py (shared by all three levels)."""
from parts import depot

META = {
    "id": "depot-0",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Depot (level 0)",
    "level": 0,
}


def build(a):
    depot.build(a, 0)
