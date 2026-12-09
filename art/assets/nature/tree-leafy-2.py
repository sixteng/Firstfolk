"""Broadleaf tree, growth stage 2 (mature). Shape lives in art/tools/parts/nature.py.

Variant k is the same tree at every growth stage. When felled, the game swaps in `stump`.
"""
from parts import nature

META = {
    "id": "tree-leafy-2",
    "kind": "nature",
    "variants": 6,
    "seasons": ["summer", "autumn", "winter"],
    "name": "Broadleaf tree (mature)",
    "tree": "leafy",
    "growthStage": 2,
    "growthStages": 4,
    "felled": "stump",
}


def build(a):
    nature.tree_leafy(a, 2)
