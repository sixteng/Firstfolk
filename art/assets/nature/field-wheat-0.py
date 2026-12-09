"""Wheat field, growth stage 0: ploughed. One hex, tileable side by side (rows line up)."""
from parts import farmstead as fs

META = {"id": "field-wheat-0", "kind": "nature", "variants": 4, "name": "Wheat field (ploughed)",
        "crop": "wheat", "growthStage": 0}


def build(a):
    fs.wheat_field(a, 0)
