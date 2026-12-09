"""Claim stake: a large coal find (3 rags). Shape lives in art/tools/parts/prospecting.py."""
from parts import prospecting as pp

META = {
    "id": "stake-coal-3",
    "kind": "nature",
    "variants": 4,
    "name": "Claim stake (coal, large)",
}


def build(a):
    pp.stake(a, "coal", 3)
