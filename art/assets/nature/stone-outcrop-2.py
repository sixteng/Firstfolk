"""Quarry stone outcrop, depletion stage 2 of 4 (half gone). The quarry's stonecutter works these.

Variant k is the same outcrop at every depletion stage. No seasonal meshes: the shader adds snow.
"""
from parts import nature

META = {
    "id": "stone-outcrop-2",
    "kind": "nature",
    "variants": 4,
    "name": "Stone outcrop (half gone)",
    "depletionStage": 2,
    "depletionStages": 4,
}


def build(a):
    nature.outcrop(a, 2)
