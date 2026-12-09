"""Searched, nothing found: a very quiet grey mark (chalk cross on a flat stone, or three pebbles).
Shape lives in art/tools/parts/prospecting.py."""
from parts import prospecting as pp

META = {
    "id": "searched-dot",
    "kind": "nature",
    "variants": 4,
    "name": "Searched (nothing found)",
}


def build(a):
    pp.searched_dot(a)
