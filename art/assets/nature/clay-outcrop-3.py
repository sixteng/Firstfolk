"""Clay bank (visible clay deposit), depletion stage 3 of 4 (a wet hollow). The clay pit's digger works these.
Shape lives in art/tools/parts/prospecting.py. Variant k is the same bank at every stage."""
from parts import prospecting as pp

META = {
    "id": "clay-outcrop-3",
    "kind": "nature",
    "variants": 4,
    "name": "Clay bank (nearly gone)",
    "depletionStage": 3,
    "depletionStages": 4,
}


def build(a):
    pp.clay_outcrop(a, 3)
