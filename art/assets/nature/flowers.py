"""Wild flowers. Shape lives in art/tools/parts/nature.py."""
from parts import nature

META = {
    "id": "flowers",
    "kind": "nature",
    "variants": 6,
    "seasons": ["summer", "autumn", "winter"],
    "name": "Wild flowers",
}


def build(a):
    nature.flowers(a)
