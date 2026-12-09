"""Quarry stone outcrop, depletion stage 1 of 4 (worked). The quarry's stonecutter works these.

Variant k is the same outcrop at every depletion stage. No seasonal meshes: the shader adds snow.
"""
from parts import nature

META = {
    "id": "stone-outcrop-1",
    "kind": "nature",
    "variants": 4,
    "name": "Stone outcrop (worked)",
    "depletionStage": 1,
    "depletionStages": 4,
}


def build(a):
    nature.outcrop(a, 1)
