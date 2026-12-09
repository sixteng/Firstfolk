"""Claim stake: a large salt find (3 rags). Shape lives in art/tools/parts/prospecting.py."""
from parts import prospecting as pp

META = {
    "id": "stake-salt-3",
    "kind": "nature",
    "variants": 4,
    "name": "Claim stake (salt, large)",
}


def build(a):
    pp.stake(a, "salt", 3)
