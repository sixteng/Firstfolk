"""Mountain depot level 0. The shape lives in art/tools/parts/mountain_depot.py (shared by both levels)."""
from parts import mountain_depot

META = {
    "id": "mountain-depot-0",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Mountain depot (level 0)",
    "level": 0,
    # life effects: the porters' hearth smoke, a flickering porch lantern
    "effects": {"smoke_0": {"kind": "hearth", "rate": 0.8}, "glow_0": {"radius": 0.6}},
}


def build(a):
    mountain_depot.build(a, 0)
