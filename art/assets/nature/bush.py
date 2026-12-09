"""Bush. Shape lives in art/tools/parts/nature.py."""
from parts import nature

META = {
    "id": "bush",
    "kind": "nature",
    "variants": 6,
    "seasons": ["summer", "autumn", "winter"],
    "name": "Bush",
}


def build(a):
    nature.bush(a)
