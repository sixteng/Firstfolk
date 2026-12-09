"""Surface hint of hidden iron ore: a few rust-stained rocks. Subtle on purpose. Shape lives in art/tools/parts/prospecting.py."""
from parts import prospecting as pp

META = {
    "id": "hint-iron-ore",
    "kind": "nature",
    "variants": 4,
    "name": "Hint of iron ore",
}


def build(a):
    pp.hint(a, "iron-ore")
