"""Claim stake: a large iron ore find (3 rags). Shape lives in art/tools/parts/prospecting.py."""
from parts import prospecting as pp

META = {
    "id": "stake-iron-ore-3",
    "kind": "nature",
    "variants": 4,
    "name": "Claim stake (iron ore, large)",
}


def build(a):
    pp.stake(a, "iron-ore", 3)
