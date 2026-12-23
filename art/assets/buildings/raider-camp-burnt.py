"""The raiders' camp after soldiers burnt it: the same variant's layout, charred, with a last wisp of smoke.
Shape lives in art/tools/parts/raiders.py.
"""
from parts import raiders

META = {
    "id": "raider-camp-burnt",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Burnt raiders' camp",
    "whole": True,        # appears whole at stage 5: nobody builds it, so no stages, site or player colour
    "no_windows": True,
    "effects": {"smoke_0": {"kind": "hearth", "rate": 0.25}},
}


def build(a):
    raiders.burnt(a)
