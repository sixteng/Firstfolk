"""Find dot: a small flat coal chip on a find tile that has no stake. Shape lives in art/tools/parts/prospecting.py."""
from parts import prospecting as pp

META = {
    "id": "find-dot-coal",
    "kind": "nature",
    "variants": 4,
    "name": "Find (coal)",
}


def build(a):
    pp.find_dot(a, "coal")
