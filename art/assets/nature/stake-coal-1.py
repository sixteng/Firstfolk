"""Claim stake: a small coal find (1 rag). Shape lives in art/tools/parts/prospecting.py."""
from parts import prospecting as pp

META = {
    "id": "stake-coal-1",
    "kind": "nature",
    "variants": 4,
    "name": "Claim stake (coal, small)",
}


def build(a):
    pp.stake(a, "coal", 1)
