"""Hand tool: saw. Hangs on the settler's `tool` socket (origin = right-hand grip, handle +z, edge -y)."""
import parts.settler_props as P

META = {"id": "tool-saw", "kind": "prop", "variants": 2, "name": "Tool (saw)", "attach": "tool"}


def build(a):
    P.tool(a.p, "saw", a.rng, a.variant)


def reference(meta, results, path):
    P.side_reference(meta, results, path)
