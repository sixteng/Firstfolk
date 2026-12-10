"""Prospector's shack: 2 planks + 1 stone, so cheap and temporary. Shape lives in
art/tools/parts/prospecting.py.

Silhouette: a rough timber lean-to with a canvas (or plank) roof at a mountain foot; the job props
are a sorting tray of rock samples on trestles, a pick rack and a little pile of broken rock.
No adit, rails, spoil heap or headframe (mines), no cutting yard or hoist (quarry).
Life: a hanging lantern by the door (glow_0) and a small brazier or camp fire in the yard (glow_1,
thin hearth smoke_0).
"""
from parts import prospecting as pp

META = {
    "id": "prospector",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Prospector's shack",
    "no_stock": True,
    "effects": {"smoke_0": {"kind": "hearth", "rate": 0.6}, "glow_0": {"radius": 0.5}, "glow_1": {"radius": 0.8}},
}


def build(a):
    pp.shack(a)


# batch 9: extension sockets ext_0..ext_3 (art/tools/parts/extensions.py)
from parts import extensions as _ext  # noqa: E402
build = _ext.with_sockets(build, META["id"])
