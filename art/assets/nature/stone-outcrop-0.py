"""Quarry stone outcrop, depletion stage 0 of 4 (full). The quarry's stonecutter works these.

Variant k is the same outcrop at every depletion stage. No seasonal meshes: the shader adds snow.
"""
from parts import nature

META = {
    "id": "stone-outcrop-0",
    "kind": "nature",
    "variants": 4,
    "name": "Stone outcrop (full)",
    "depletionStage": 0,
    "depletionStages": 4,
}


def build(a):
    nature.outcrop(a, 0)
