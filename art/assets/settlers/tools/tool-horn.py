"""Hand tool: the watchman's signal horn on a strap. Hangs on the settler's `tool` socket (origin = right-hand
grip at the middle of the horn, bell toward -y and -z: forward and up when the arm hangs)."""
import math
from mathutils import Matrix
import parts.settler_props as P

META = {"id": "tool-horn", "kind": "prop", "variants": 2, "name": "Tool (horn)", "attach": "tool"}


def build(a):
    P.tool(a.p, "horn", a.rng, a.variant)


# upright as it hangs from the hand, seen from the side
reference = P.turned_reference(Matrix.Rotation(-math.pi / 2, 3, 'Z') @ Matrix.Rotation(math.pi, 3, 'Y'))
