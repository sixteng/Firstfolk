"""Pine, growth stage 1 (young). Shape lives in art/tools/parts/nature.py.

Variant k is the same tree at every growth stage. When felled, the game swaps in `stump`.
"""
from parts import nature

META = {
    "id": "tree-pine-1",
    "kind": "nature",
    "variants": 6,
    "seasons": ["summer", "autumn", "winter"],
    "name": "Pine (young)",
    "tree": "pine",
    "growthStage": 1,
    "growthStages": 4,
    "felled": "stump",
}


def build(a):
    nature.conifer(a, 1, "pine")
