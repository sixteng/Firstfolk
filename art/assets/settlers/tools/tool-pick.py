"""Hand tool: pick. Hangs on the settler's `tool` socket (origin = right-hand grip, handle +z, edge -y)."""
import parts.settler_props as P

META = {"id": "tool-pick", "kind": "prop", "variants": 2, "name": "Tool (pick)", "attach": "tool"}


def build(a):
    P.tool(a.p, "pick", a.rng, a.variant)


def reference(meta, results, path):
    P.side_reference(meta, results, path)
