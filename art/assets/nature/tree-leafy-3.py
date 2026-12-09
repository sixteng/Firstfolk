"""Broadleaf tree, growth stage 3 (old). Shape lives in art/tools/parts/nature.py.

Variant k is the same tree at every growth stage. When felled, the game swaps in `stump`.
"""
from parts import nature

META = {
    "id": "tree-leafy-3",
    "kind": "nature",
    "variants": 6,
    "seasons": ["summer", "autumn", "winter"],
    "name": "Broadleaf tree (old)",
    "tree": "leafy",
    "growthStage": 3,
    "growthStages": 4,
    "felled": "stump",
}


def build(a):
    nature.tree_leafy(a, 3)
