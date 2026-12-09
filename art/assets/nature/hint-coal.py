"""Surface hint of hidden coal: dark seams in a rock. Subtle on purpose. Shape lives in art/tools/parts/prospecting.py."""
from parts import prospecting as pp

META = {
    "id": "hint-coal",
    "kind": "nature",
    "variants": 4,
    "name": "Hint of coal",
}


def build(a):
    pp.hint(a, "coal")
