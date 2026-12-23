"""Reference sheet for the guard tower (batch 10, worker G): is there room for the guards, do they show from
above at every turn, and does the tower clear the trees?

usage: python art/tools/guard_tower_sheet.py art/reference/extra/guard-tower-manned.jpg

The tower (variant 0) turned 0, 60, 180 and 240 degrees with a stand-in settler at each guard_<n> socket and
one on the doorstep, then the tallest spruce, a pine and the woodcutter's hut at the same scale.
"""
import sys, os, math, shutil
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy  # noqa: F401  (must load before bmesh)
import bmesh
from mathutils import Matrix
import build
import kit
from civic_overview import add, finished, result


def main(out):
    metas = build.load_assets()
    p = kit.Piece("guard")
    kit.settler(p, pose="stand")
    man = p.finish()
    tower, socks = finished(metas, "guard-tower")
    for k in ("socket_guard_0", "socket_guard_1", "socket_door"):
        loc, yaw = socks[k]
        add(tower, man, Matrix.Translation(loc) @ Matrix.Rotation(yaw, 4, "Z") @ Matrix.Scale(build.SCALE, 4))
    res = []
    for deg in (0, 60, 180, 240):
        bm = tower.copy()
        bmesh.ops.transform(bm, matrix=Matrix.Rotation(math.radians(deg), 4, "Z"), verts=bm.verts[:])
        res.append(result(len(res), bm))
    for aid in ("tree-spruce-3", "tree-pine-3"):
        res.append(result(len(res), build.build_variant(metas[aid], 0, "summer")[0]))
    res.append(result(len(res), finished(metas, "woodcutter")[0]))
    tmp_dir = os.path.join(os.path.dirname(out) or ".", ".tmp_guard")
    tmp = build.render_sheet({"id": "guard-tower-manned", "kind": "prop"}, res, tmp_dir)
    shutil.move(tmp, out)
    shutil.rmtree(tmp_dir, ignore_errors=True)
    if os.path.isdir(build.SHARED_REVIEW):
        shutil.copy(out, os.path.join(build.SHARED_REVIEW, os.path.basename(out)))
    print("wrote", out)


if __name__ == "__main__":
    main(sys.argv[1])
