"""Warehouse (depot add-on, batch 8): a big closed store raised on staddle stones.
The shape lives in art/tools/parts/depot_addons.py (shared with the porter lodge)."""
from parts import depot_addons

META = {
    "id": "warehouse",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Warehouse",
    "no_windows": True,   # nobody lives or works there: the door lantern is its whole night look
    # life effects: one flickering door lantern, no smoke
    "effects": {"glow_0": {"radius": 0.5}},
}


def build(a):
    depot_addons.warehouse(a)
