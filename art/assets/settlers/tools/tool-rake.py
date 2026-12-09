"""Hand tool: rake. Hangs on the settler's `tool` socket (origin = right-hand grip, handle +z, edge -y)."""
import parts.settler_props as P

META = {"id": "tool-rake", "kind": "prop", "variants": 2, "name": "Tool (rake)", "attach": "tool"}


def build(a):
    P.tool(a.p, "rake", a.rng, a.variant)



def reference(meta, results, path):
    P.front_reference(meta, results, path)
