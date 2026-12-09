"""Quarry stone outcrop, depletion stage 3 of 4 (rubble). The quarry's stonecutter works these.

Variant k is the same outcrop at every depletion stage. No seasonal meshes: the shader adds snow.
"""
from parts import nature

META = {
    "id": "stone-outcrop-3",
    "kind": "nature",
    "variants": 4,
    "name": "Stone outcrop (rubble)",
    "depletionStage": 3,
    "depletionStages": 4,
}


def build(a):
    nature.outcrop(a, 3)
