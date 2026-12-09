"""Spruce (north), growth stage 1 (young). Shape lives in art/tools/parts/nature.py.

Variant k is the same tree at every growth stage. When felled, the game swaps in `stump`.
"""
from parts import nature

META = {
    "id": "tree-spruce-1",
    "kind": "nature",
    "variants": 6,
    "seasons": ["summer", "autumn", "winter"],
    "name": "Spruce (north) (young)",
    "tree": "spruce",
    "growthStage": 1,
    "growthStages": 4,
    "felled": "stump",
}


def build(a):
    nature.conifer(a, 1, "spruce")
