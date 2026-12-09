"""Claim stake: a small iron ore find (1 rag). Shape lives in art/tools/parts/prospecting.py."""
from parts import prospecting as pp

META = {
    "id": "stake-iron-ore-1",
    "kind": "nature",
    "variants": 4,
    "name": "Claim stake (iron ore, small)",
}


def build(a):
    pp.stake(a, "iron-ore", 1)
