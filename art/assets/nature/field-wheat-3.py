"""Wheat field, growth stage 3: golden ripe. One hex, tileable side by side (rows line up)."""
from parts import farmstead as fs

META = {"id": "field-wheat-3", "kind": "nature", "variants": 4, "name": "Wheat field (golden ripe)",
        "crop": "wheat", "growthStage": 3}


def build(a):
    fs.wheat_field(a, 3)
