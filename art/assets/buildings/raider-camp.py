"""Raiders' camp: hide tents, a stake palisade, a fire pit and a rag-and-antler pole. Not the player's.
The fire (and its smoke) shows only while raiders are home.
Shape lives in art/tools/parts/raiders.py.
"""
from parts import raiders

META = {
    "id": "raider-camp",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Raiders' camp",
    "whole": True,        # appears whole at stage 5: nobody builds it, so no stages, site or player colour
    "no_windows": True,
    "effects": {"smoke_0": {"kind": "hearth", "rate": 1.5}, "glow_0": {"radius": 1.4}},
}


def build(a):
    raiders.camp(a)
