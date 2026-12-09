"""Hand tool: spade. Hangs on the settler's `tool` socket (origin = right-hand grip, handle +z, edge -y)."""
import parts.settler_props as P

META = {"id": "tool-spade", "kind": "prop", "variants": 2, "name": "Tool (spade)", "attach": "tool"}


def build(a):
    P.tool(a.p, "spade", a.rng, a.variant)



def reference(meta, results, path):
    P.front_reference(meta, results, path)
