"""Find dot: a small flat salt chip on a find tile that has no stake. Shape lives in art/tools/parts/prospecting.py."""
from parts import prospecting as pp

META = {
    "id": "find-dot-salt",
    "kind": "nature",
    "variants": 4,
    "name": "Find (salt)",
}


def build(a):
    pp.find_dot(a, "salt")
