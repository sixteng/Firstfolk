"""Spruce (north), growth stage 3 (old). Shape lives in art/tools/parts/nature.py.

Variant k is the same tree at every growth stage. When felled, the game swaps in `stump`.
"""
from parts import nature

META = {
    "id": "tree-spruce-3",
    "kind": "nature",
    "variants": 6,
    "seasons": ["summer", "autumn", "winter"],
    "name": "Spruce (north) (old)",
    "tree": "spruce",
    "growthStage": 3,
    "growthStages": 4,
    "felled": "stump",
}


def build(a):
    nature.conifer(a, 3, "spruce")
