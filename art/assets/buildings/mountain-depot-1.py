"""Mountain depot level 1. The shape lives in art/tools/parts/mountain_depot.py (shared by both levels)."""
from parts import mountain_depot

META = {
    "id": "mountain-depot-1",
    "kind": "building",
    "size": "medium",
    "variants": 6,
    "name": "Mountain depot (level 1)",
    "level": 1,
    # life effects: the porters' hearth smoke, a flickering porch lantern
    "effects": {"smoke_0": {"kind": "hearth", "rate": 0.8}, "glow_0": {"radius": 0.6}},
}


def build(a):
    mountain_depot.build(a, 1)
