"""Claim stake: a medium coal find (2 rags). Shape lives in art/tools/parts/prospecting.py."""
from parts import prospecting as pp

META = {
    "id": "stake-coal-2",
    "kind": "nature",
    "variants": 4,
    "name": "Claim stake (coal, medium)",
}


def build(a):
    pp.stake(a, "coal", 2)
