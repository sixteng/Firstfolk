"""Hand tool: scythe. Hangs on the settler's `tool` socket (origin = right-hand grip, handle +z, edge -y)."""
import parts.settler_props as P

META = {"id": "tool-scythe", "kind": "prop", "variants": 2, "name": "Tool (scythe)", "attach": "tool"}


def build(a):
    P.tool(a.p, "scythe", a.rng, a.variant)


def reference(meta, results, path):
    P.side_reference(meta, results, path)
