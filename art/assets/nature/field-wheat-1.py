"""Wheat field, growth stage 1: green shoots. One hex, tileable side by side (rows line up)."""
from parts import farmstead as fs

META = {"id": "field-wheat-1", "kind": "nature", "variants": 4, "name": "Wheat field (green shoots)",
        "crop": "wheat", "growthStage": 1}


def build(a):
    fs.wheat_field(a, 1)
