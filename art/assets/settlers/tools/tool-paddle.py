"""Hand tool: paddle. Hangs on the settler's `tool` socket (origin = right-hand grip, handle +z, edge -y)."""
import parts.settler_props as P

META = {"id": "tool-paddle", "kind": "prop", "variants": 2, "name": "Tool (paddle)", "attach": "tool"}


def build(a):
    P.tool(a.p, "paddle", a.rng, a.variant)

