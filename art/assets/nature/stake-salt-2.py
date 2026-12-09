"""Claim stake: a medium salt find (2 rags). Shape lives in art/tools/parts/prospecting.py."""
from parts import prospecting as pp

META = {
    "id": "stake-salt-2",
    "kind": "nature",
    "variants": 4,
    "name": "Claim stake (salt, medium)",
}


def build(a):
    pp.stake(a, "salt", 2)
