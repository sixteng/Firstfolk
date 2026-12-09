"""Find dot: a small flat iron ore chip on a find tile that has no stake. Shape lives in art/tools/parts/prospecting.py."""
from parts import prospecting as pp

META = {
    "id": "find-dot-iron-ore",
    "kind": "nature",
    "variants": 4,
    "name": "Find (iron ore)",
}


def build(a):
    pp.find_dot(a, "iron-ore")
