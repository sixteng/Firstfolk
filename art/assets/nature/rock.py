"""Rock. Shape lives in art/tools/parts/nature.py."""
from parts import nature

META = {
    "id": "rock",
    "kind": "nature",
    "variants": 6,
    "name": "Rock",
}


def build(a):
    nature.rock(a)
