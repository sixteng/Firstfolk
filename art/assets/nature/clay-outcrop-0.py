"""Clay bank (visible clay deposit), depletion stage 0 of 4 (full). The clay pit's digger works these.
Shape lives in art/tools/parts/prospecting.py. Variant k is the same bank at every stage."""
from parts import prospecting as pp

META = {
    "id": "clay-outcrop-0",
    "kind": "nature",
    "variants": 4,
    "name": "Clay bank",
    "depletionStage": 0,
    "depletionStages": 4,
}


def build(a):
    pp.clay_outcrop(a, 0)
