"""Wheat field, growth stage 2: tall green. One hex, tileable side by side (rows line up)."""
from parts import farmstead as fs

META = {"id": "field-wheat-2", "kind": "nature", "variants": 4, "name": "Wheat field (tall green)",
        "crop": "wheat", "growthStage": 2}


def build(a):
    fs.wheat_field(a, 2)
