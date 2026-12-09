"""Wheat field after harvest: stubble rows on pale soil. One hex, tileable side by side."""
from parts import farmstead as fs

META = {"id": "field-wheat-stubble", "kind": "nature", "variants": 4, "name": "Wheat field (stubble)",
        "crop": "wheat", "growthStage": "stubble"}


def build(a):
    fs.wheat_field(a, "stubble")
