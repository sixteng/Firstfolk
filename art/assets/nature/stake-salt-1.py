"""Claim stake: a small salt find (1 rag). Shape lives in art/tools/parts/prospecting.py."""
from parts import prospecting as pp

META = {
    "id": "stake-salt-1",
    "kind": "nature",
    "variants": 4,
    "name": "Claim stake (salt, small)",
}


def build(a):
    pp.stake(a, "salt", 1)
