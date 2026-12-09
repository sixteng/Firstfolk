"""Tree stump. Shape lives in art/tools/parts/nature.py."""
from parts import nature

META = {
    "id": "stump",
    "kind": "nature",
    "variants": 4,
    "name": "Tree stump",
}


def build(a):
    nature.stump(a)
