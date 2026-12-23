"""Raider's hide cloak with a fur collar, on the settler's `back` socket (origin = between the shoulder blades,
+y away from the wearer)."""
import math
from mathutils import Matrix
import parts.settler_props as P

META = {"id": "cloak-hide", "kind": "prop", "variants": 2, "name": "Cloak (hide)", "attach": "back"}


def build(a):
    P.cloak(a.p, a.rng, a.variant)


reference = P.turned_reference(Matrix.Rotation(math.pi, 3, 'Z'))
