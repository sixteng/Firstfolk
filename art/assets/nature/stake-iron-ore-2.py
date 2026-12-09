"""Claim stake: a medium iron ore find (2 rags). Shape lives in art/tools/parts/prospecting.py."""
from parts import prospecting as pp

META = {
    "id": "stake-iron-ore-2",
    "kind": "nature",
    "variants": 4,
    "name": "Claim stake (iron ore, medium)",
}


def build(a):
    pp.stake(a, "iron-ore", 2)
