"""Round wooden shield with an iron boss and a player-colour face, slung on the soldier's back
(origin = the middle of its inner side, painted face toward +y, away from the wearer)."""
import math
from mathutils import Matrix
import parts.settler_props as P

META = {"id": "shield-round", "kind": "prop", "variants": 2, "name": "Shield (round)", "attach": "back"}


def build(a):
    P.shield(a.p, "round", a.rng, a.variant)


reference = P.turned_reference(Matrix.Rotation(math.pi, 3, 'Z'))
