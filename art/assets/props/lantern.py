"""Hand lantern for porters at night. Origin = the grip at the top of the bail; the lantern hangs
down -z from it, front -y. The glass is live fire (_FIRE 0.4), so it flickers and glows at night.

Attach (renderer): walking empty-handed, on the settler `tool` socket (right hand). Carrying, both
hands hold the load, so hang it from the left hand under the load: the `carry` socket plus
(+0.15, -0.05, -0.02) kit metres in the settler's frame (+x = the settler's left)."""
from kit import C

META = {"id": "lantern", "kind": "prop", "variants": 2, "name": "Hand lantern", "attach": "tool",
        "effects": {"glow_0": {"radius": 0.45}}}


def build(a):
    p = a.p
    metal = (C["iron"], C["copper_dark"])[a.variant % 2]
    trim = (C["iron_light"], C["copper"])[a.variant % 2]
    s = .07 + .006 * a.rng.random()         # body width
    # bail: one ring post up from the cap to the grip
    p.box((.012, .012, .035), loc=(0, 0, -.0175), colour=trim)
    # pyramid-ish cap, glass body with the flame, base
    p.box((s * .7, s * .7, .03), loc=(0, 0, -.045), colour=metal)
    p.box((s + .012, s + .012, .014), loc=(0, 0, -.064), colour=trim)
    a.fire(0.4).box((s, s, .085), loc=(0, 0, -.114), colour=C["fire"])
    p.box((s + .016, s + .016, .018), loc=(0, 0, -.165), colour=metal)
    a.socket("glow_0", (0, 0, -.12))


def reference(meta, results, path):
    """The lantern is tiny and hangs below its origin: show it 4x, standing on the ground,
    in the day sheet and the night (alive) picture."""
    import os
    import bmesh
    from mathutils import Matrix, Vector
    import build
    big = []
    for v, season, bm, socks, s in results:
        b = bm.copy()
        lo = min(x.co.z for x in b.verts)
        bmesh.ops.translate(b, vec=(0, 0, -lo), verts=b.verts[:])
        bmesh.ops.scale(b, vec=(4, 4, 4), verts=b.verts[:])
        sk = {k: ((loc + Vector((0, 0, -lo))) * 4, yaw) for k, (loc, yaw) in socks.items()}
        big.append((v, season, b, sk, build.stats(b)))
    build.render_sheet(meta, big, os.path.dirname(path))
    build.render_alive(meta, big, os.path.join(os.path.dirname(path), "extra", "lantern-alive.jpg"))
