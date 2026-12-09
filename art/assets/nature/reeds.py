"""Reeds. Shape lives in art/tools/parts/nature.py."""
from parts import nature

META = {
    "id": "reeds",
    "kind": "nature",
    "variants": 4,
    "seasons": ["summer", "autumn", "winter"],
    "name": "Reeds",
}


def build(a):
    nature.reeds(a)
