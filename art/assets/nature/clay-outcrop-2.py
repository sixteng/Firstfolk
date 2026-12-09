"""Clay bank (visible clay deposit), depletion stage 2 of 4 (half gone). The clay pit's digger works these.
Shape lives in art/tools/parts/prospecting.py. Variant k is the same bank at every stage."""
from parts import prospecting as pp

META = {
    "id": "clay-outcrop-2",
    "kind": "nature",
    "variants": 4,
    "name": "Clay bank (half gone)",
    "depletionStage": 2,
    "depletionStages": 4,
}


def build(a):
    pp.clay_outcrop(a, 2)
