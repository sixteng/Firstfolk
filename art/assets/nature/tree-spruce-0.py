"""Spruce (north), growth stage 0 (sapling). Shape lives in art/tools/parts/nature.py.

Variant k is the same tree at every growth stage. When felled, the game swaps in `stump`.
"""
from parts import nature

META = {
    "id": "tree-spruce-0",
    "kind": "nature",
    "variants": 6,
    "seasons": ["summer", "autumn", "winter"],
    "name": "Spruce (north) (sapling)",
    "tree": "spruce",
    "growthStage": 0,
    "growthStages": 4,
    "felled": "stump",
}


def build(a):
    nature.conifer(a, 0, "spruce")
