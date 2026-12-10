"""Extra reference sheets for the Charter (batch 8, worker Y).

usage:
  python art/tools/civic_overview.py tiers  art/reference/extra/charter-tiers.jpg
  python art/tools/civic_overview.py family art/reference/extra/civic-family.jpg

tiers:  the charter (variant 0, finished) four times, with 0, 1, 2 and 3 charter pennants planted at its
        tier_0..tier_2 sockets, the way the renderer is meant to show finished charter tiers.
family: hq, charter, trade-house, house-1 and depot-1 (variant 0, finished) in a row at the same scale.
"""
import sys, os, shutil
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy, bmesh
from mathutils import Matrix
import build


def add(dst, src, M=None):
    """Append bmesh src into dst (all layers carried over by name), optionally transformed."""
    import bpy
    me = bpy.data.meshes.new("tmp")
    s = src.copy()
    if M is not None:
        bmesh.ops.transform(s, matrix=M, verts=s.verts[:])
    s.to_mesh(me)
    dst.from_mesh(me)
    bpy.data.meshes.remove(me)


def finished(metas, aid, v=0):
    bm, socks = build.build_variant(metas[aid], v, None)
    return build.filtered(bm, 5), socks


def result(v, bm):
    return (v, None, bm, {}, build.stats(bm))


def main(argv):
    what, out = argv[0], argv[1]
    metas = build.load_assets()
    if what == "tiers":
        base, socks = finished(metas, "charter")
        pen = [build.build_variant(metas["charter-pennant"], k % 2, None)[0] for k in range(3)]
        res = []
        for n in range(4):
            bm = base.copy()
            for k in range(n):
                loc, yaw = socks[f"socket_tier_{k}"]
                add(bm, pen[k], Matrix.Translation(loc) @ Matrix.Rotation(yaw, 4, "Z"))
            res.append(result(n, bm))
    else:
        res = [result(i, finished(metas, aid)[0]) for i, aid in
               enumerate(["hq", "charter", "trade-house", "house-1", "depot-1"])]
    meta = {"id": os.path.splitext(os.path.basename(out))[0], "kind": "prop"}
    tmp = build.render_sheet(meta, res, os.path.join(os.path.dirname(out) or ".", ".tmp_civic"))
    shutil.move(tmp, out)
    shutil.rmtree(os.path.join(os.path.dirname(out) or ".", ".tmp_civic"), ignore_errors=True)
    review = "/mnt/project-files/art/review"
    if os.path.isdir(review):
        shutil.copy(out, os.path.join(review, os.path.basename(out)))
    print("wrote", out)


if __name__ == "__main__":
    main(sys.argv[1:])
