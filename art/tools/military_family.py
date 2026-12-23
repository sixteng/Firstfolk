"""Military family sheet (batch 10): guard tower, watchtower, barracks, porter lodge and house in a row,
finished, variant 0, same scale and light; second row the same buildings turned 60 degrees. Checks that the
soldiers' buildings read as one family, the watchtower clearly outranks the guard tower, and the barracks
is neither the lodge nor a house. An asset that isn't on this branch yet is left out with a warning.

usage:
  python art/tools/military_family.py [OUT.jpg [ASSET_ID ...]]     (other ids: the same sheet for those)
  e.g. ... art/reference/extra/barracks-vs-charter.jpg barracks charter
  default OUT = art/reference/extra/military-family.jpg (also copied to /mnt/project-files/art/review/)
"""
import sys, os, math, shutil
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy, bmesh
from mathutils import Matrix
import build

ROW = ["guard-tower", "watchtower", "barracks", "porter-lodge", "house-0"]


def main(out, row=ROW):
    assets = build.load_assets()
    ids = [i for i in row if i in assets]
    for i in row:
        if i not in assets:
            print(f"   WARNING: no {i} on this branch, left out of the sheet")
    rows = []
    for turn in (0, 60):
        for aid in ids:
            bm, _ = build.build_variant(assets[aid], 0, "summer")
            b = build.filtered(bm, 5)
            mv = b.verts.layers.float.get("_MOVE")
            wind = {int(k[4:]) + 1 for k, e in assets[aid].get("effects", {}).items() if e.get("motion") == "windward"}
            verts = [v for v in b.verts if int(round(v[mv])) not in wind]     # flags keep facing the wind
            bmesh.ops.rotate(b, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(turn), 3, 'Z'), verts=verts)
            rows.append((b, turn, aid))
    # render_sheet lays out one row: join each building with its turned copy, which stands in front of it
    span = 3.5
    results = []
    for k, aid in enumerate(ids):
        front = next(b for b, t, a in rows if t == 60 and a == aid)
        back = next(b for b, t, a in rows if t == 0 and a == aid)
        bmesh.ops.translate(back, vec=(0, 4.6, 0), verts=back.verts[:])
        bmesh.ops.translate(front, vec=(0, -.6, 0), verts=front.verts[:])
        me = bpy.data.meshes.new("tmp")
        back.to_mesh(me)
        front.from_mesh(me)
        results.append((k, None, front, {}, build.stats(front)))
    # the grid step comes from the widest extent, so lay the sheet out with a fixed span
    for r in results:
        r[4]["lo"].x, r[4]["hi"].x, r[4]["lo"].y, r[4]["hi"].y = -span / 2, span / 2, -span / 2, span / 2
        r[4]["hi"].z = 8
    d = os.path.dirname(os.path.abspath(out))
    stem = os.path.splitext(os.path.basename(out))[0]
    build.render_sheet({"id": stem, "kind": "family"}, results, d)
    if os.path.isdir(build.SHARED_REVIEW):
        shutil.copy(out, os.path.join(build.SHARED_REVIEW, os.path.basename(out)))
    print("wrote", out)


if __name__ == "__main__":
    default = os.path.join(build.ROOT, "art", "reference", "extra", "military-family.jpg")
    main(sys.argv[1] if len(sys.argv) > 1 else default, sys.argv[2:] or ROW)
