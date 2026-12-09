"""Hand tool: hammer. Hangs on the settler's `tool` socket (origin = right-hand grip, handle +z, edge -y)."""
import parts.settler_props as P

META = {"id": "tool-hammer", "kind": "prop", "variants": 2, "name": "Tool (hammer)", "attach": "tool"}


def build(a):
    P.tool(a.p, "hammer", a.rng, a.variant)


def reference(meta, results, path):
    P.side_reference(meta, results, path)
