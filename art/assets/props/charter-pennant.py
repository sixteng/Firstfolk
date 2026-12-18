"""Charter pennant: one is planted in a stone holder in front of the Charter for every finished charter
tier (sockets tier_0..tier_2 on the charter), so the map shows how far each player's charter is.

A slim pole about 1 kit metre tall (0.5 world units) with a player-colour pennant near the top. The
pennant faces the wind like a mill cap: _MOVE 1 about hub_0 on the pole axis (the origin), effects
hub_0 = windward. Origin = the foot of the pole, on the ground; it stands on the holder's top.
Variant 0: plain pennant, variant 1: swallowtail."""
from parts import civic as cv

META = {"id": "charter-pennant", "kind": "prop", "variants": 2, "name": "Charter pennant",
        "attach": "tier", "effects": {"hub_0": {"motion": "windward", "sway": 0.28}}}


def build(a):
    cv.pennant_prop(a, swallow=a.variant % 2 == 1)
