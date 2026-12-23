"""Hand tool: spear, 1.4 x a settler's height. Hangs on the settler's `tool` socket (origin = right-hand grip).
The head is on the -z end, so at rest the settler carries it head up."""
import math
from mathutils import Matrix
import parts.settler_props as P

META = {"id": "tool-spear", "kind": "prop", "variants": 2, "name": "Tool (spear)", "attach": "tool"}


def build(a):
    P.tool(a.p, "spear", a.rng, a.variant)


reference = P.turned_reference(Matrix.Rotation(math.pi, 3, 'X'))
