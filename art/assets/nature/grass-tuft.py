"""Grass tuft. Shape lives in art/tools/parts/nature.py."""
from parts import nature

META = {
    "id": "grass-tuft",
    "kind": "nature",
    "variants": 6,
    "seasons": ["summer", "autumn", "winter"],
    "name": "Grass tuft",
}


def build(a):
    nature.grass_tuft(a)
