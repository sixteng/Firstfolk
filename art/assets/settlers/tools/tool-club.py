"""Hand tool: a raider's knotted club with an iron band. Hangs on the settler's `tool` socket (origin = right-hand
grip). The head is on the -z end like the spear's, so it is carried head up and shares the `attack` clip."""
import math
from mathutils import Matrix
import parts.settler_props as P

META = {"id": "tool-club", "kind": "prop", "variants": 2, "name": "Tool (club)", "attach": "tool"}


def build(a):
    P.tool(a.p, "club", a.rng, a.variant)


reference = P.turned_reference(Matrix.Rotation(math.pi, 3, 'X'))
