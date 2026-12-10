"""Building extensions (batch 9): the ext_0..ext_3 sockets on every workshop, and the shared parts of
the extension models (ext.storage-shed, ext.porter-station, ext.extra-workplace, ext.better-gear and
the per-building ones).

Sockets: the renderer puts the k-th built extension at socket ext_<k> (any extension on any socket), so
every socket must take the placeholder box of 0.75 x 0.65 x 0.6 world units = 1.5 x 1.3 x 1.2 kit metres.
ext_0 sits left of the building and ext_1 right, a little back; ext_2/ext_3 behind or further out.
All clear of the door path, work spots, goods piles and fire/smoke sockets, in every variant
(art/tools/ext_fit.py finds room; art/tools/ext_sheet.py draws the check sheet). Yaw 0 = the building's
front, so an extension faces the way its building does.
"""
import math
import kit
from kit import C, mix, mul

# kit metres, authoring frame (before a variant's mirror; mirrored variants mirror the sockets too)
EXT_SOCKETS = {
    "bakery": [(-3.6, 0.0), (3.1, 0.6), (-0.8, 2.5), (1.0, 2.8)],
    "brewery": [(-3.4, 0.0), (3.3, 0.0), (-0.2, 2.5), (1.4, 2.6)],
    "butcher": [(-2.8, -0.5), (2.4, -0.1), (-1.9, 2.6), (1.0, 2.8)],
    "charcoal-burner": [(-3.0, -0.2), (2.3, 0.0), (-0.0, 1.9), (1.5, 1.8)],
    "clay-pit": [(-3.0, 0.0), (2.8, 0.0), (-0.7, 2.3), (0.9, 2.3)],
    "coal-mine": [(-2.6, -0.1), (2.6, -0.1), (-1.4, 2.6), (1.1, 2.9)],
    "farm": [(-3.8, 0.0), (3.6, 0.0), (-1.6, 2.5), (1.1, 3.0)],
    "fisher": [(-1.8, 0.0), (2.7, 0.0), (-1.9, 1.8), (1.1, 2.9)],
    "forester": [(-2.7, 0.0), (3.0, 0.0), (-0.7, 2.3), (1.3, 1.6)],
    "iron-mine": [(-2.5, -0.3), (2.7, 0.0), (-1.0, 2.8), (1.4, 2.6)],
    "kiln": [(-3.4, 0.0), (3.1, -0.7), (-0.8, 2.1), (0.8, 2.4)],
    "mill": [(-2.3, 0.8), (3.4, 0.0), (-1.4, 2.7), (0.8, 2.1)],
    "pig-farm": [(-3.6, -0.1), (1.0, 1.4), (-1.6, 3.8), (1.0, 2.7)],
    "prospector": [(-2.5, 0.0), (2.2, 0.0), (-1.3, 2.3), (0.9, 2.1)],
    "quarry": [(-2.6, 0.1), (2.7, 0.0), (-1.1, 3.0), (1.4, 1.9)],
    "salt-works": [(-2.4, 0.1), (2.7, 0.0), (-0.6, 2.0), (1.0, 2.0)],
    "sawmill": [(-3.1, 0.0), (3.4, 0.0), (-0.8, 2.5), (0.8, 2.5)],
    "sheep-farm": [(-3.5, 0.0), (3.0, 0.4), (-1.1, 3.3), (1.1, 3.3)],
    "smelter": [(-3.3, -0.3), (3.8, 0.5), (-0.8, 2.4), (1.1, 2.9)],
    "smokehouse": [(-3.0, 0.0), (2.6, 0.0), (-0.6, 2.1), (1.0, 2.1)],
    "tannery": [(-2.9, 0.0), (2.8, 0.1), (-1.9, 1.8), (0.9, 2.7)],
    "toolsmith": [(-3.6, 0.0), (2.8, 0.0), (-1.0, 2.8), (0.7, 2.3)],
    "weaponsmith": [(-3.3, 0.0), (2.5, 0.0), (-0.6, 2.1), (1.1, 3.0)],
    "weaver": [(-3.0, -0.6), (2.7, 0.1), (-1.4, 2.7), (1.4, 2.1)],
    "well": [(-2.7, 0.5), (2.4, -0.3), (-0.9, 2.4), (1.2, 2.4)],
    "woodcutter": [(-2.4, 0.0), (3.3, 0.0), (-1.5, 2.1), (2.0, 2.1)],
    "woodworker": [(-3.1, 1.1), (2.4, 0.0), (-0.9, 2.7), (0.9, 2.6)],
}


def add_sockets(a, bid):
    for k, (x, y) in enumerate(EXT_SOCKETS[bid]):
        a.socket(f"ext_{k}", (x, y, 0), yaw=0.0)


def with_sockets(build, bid):
    """Wrap a building's build(a) so it also places ext_0..ext_3 (and changes nothing else)."""
    def wrapped(a):
        build(a)
        add_sockets(a, bid)
    wrapped.__doc__ = build.__doc__
    return wrapped
