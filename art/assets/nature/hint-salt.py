"""Surface hint of hidden salt: a white crust patch. Subtle on purpose. Shape lives in art/tools/parts/prospecting.py."""
from parts import prospecting as pp

META = {
    "id": "hint-salt",
    "kind": "nature",
    "variants": 4,
    "name": "Hint of salt",
}


def build(a):
    pp.hint(a, "salt")
