"""Depot level 1. The shape lives in art/tools/parts/depot.py (shared by all three levels)."""
from parts import depot

META = {
    "id": "depot-1",
    "kind": "building",
    "size": "medium",
    "variants": 6,
    "name": "Depot (level 1)",
    "level": 1,
}


def build(a):
    depot.build(a, 1)
