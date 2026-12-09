"""Depot level 2. The shape lives in art/tools/parts/depot.py (shared by all three levels)."""
from parts import depot

META = {
    "id": "depot-2",
    "kind": "building",
    "size": "large",
    "variants": 6,
    "name": "Depot (level 2)",
    "level": 2,
    # life effects: the porters' hearth smoke, a flickering yard lantern
    "effects": {"smoke_0": {"kind": "hearth", "rate": 0.8}, "glow_0": {"radius": 0.6}},
}


def build(a):
    depot.build(a, 2)
