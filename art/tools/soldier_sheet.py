"""Soldier and guard review sheet: the baked clips with hat, tool and shield placed by vat.json's sockets.

usage: python art/tools/soldier_sheet.py
Writes art/reference/extra/soldier-posed.jpg: front, right side and back rows of a soldier standing guard,
marching and idle, the tower guard, and a porter and a woodcutter for scale. Bodies, hats, tools and shields
all come from the files the game loads, so this also checks the bake (the `back` socket included).
"""
import sys, os, json, math
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Quaternion, Vector
import build

ART = os.path.join(build.ROOT, "mods", "base", "art")
FIGURES = [  # job, settler variant, clip, position in the clip
    ("soldier", 0, "stand-guard", 0.0), ("soldier", 1, "stand-guard", .4), ("soldier", 2, "march", 0.0),
    ("soldier", 3, "march", .4), ("soldier", 4, "idle", 0.0), ("guard", 5, "stand-guard", .4),
    ("guard", 0, "walk", .25), ("porter", 1, "idle", 0.0), ("woodcutter", 2, "idle", 0.0),
]
VIEWS = (("front", 0), ("side", 90), ("back", 180))


def load(rel):
    """A model as a bmesh (Blender axes, world units), vertices in glTF order."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(ART, rel))
    bm = bmesh.new()
    for ob in bpy.context.scene.objects:
        if ob.type == "MESH":
            ob.data.color_attributes[0].name = "Col"
            ob.data.transform(ob.matrix_world)
            bm.from_mesh(ob.data)
    return bm


def main():
    vat = json.load(open(os.path.join(ART, "models", "settler", "vat.json")))
    jobs = json.load(open(os.path.join(build.ROOT, "mods", "base", "assets.json")))["jobs"]
    clips = {c["name"]: c for c in vat["clips"]}
    to_bl = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))     # glTF (y up) -> Blender (z up)
    figures = []
    for job, v, clip, t in FIGURES:
        var, c = vat["variants"][v], clips[clip]
        row = c["firstRow"] + int(t * c["frames"])
        n = var["vertexCount"]
        pos = np.fromfile(os.path.join(ART, var["pos"]), "<f2").reshape(-1, n, 4)[row].astype(float)
        bm = load(f"models/settler/v{v}.glb")
        for x, q in zip(bm.verts, pos):
            x.co = to_bl @ Vector(q[:3])
        for part in ("hat", "tool", "back"):
            prop = jobs[job].get(part)
            if not prop:
                continue
            px, py, pz, qx, qy, qz, qw = var["sockets"][part][row]
            R = to_bl @ Quaternion((qw, qx, qy, qz)).to_matrix() @ to_bl.transposed()
            b = load(f"models/{prop}/v{v % 2}.glb")
            b.transform(Matrix.Translation(to_bl @ Vector((px, py, pz))) @ R.to_4x4())
            me = bpy.data.meshes.new("prop"); b.to_mesh(me); bm.from_mesh(me)
        figures.append(bm)
    out = os.path.join(build.ROOT, "art", "reference", "extra")
    files = []
    for name, ang in VIEWS:
        res = []
        for i, bm in enumerate(figures):
            b = bm.copy()
            b.transform(Matrix.Rotation(math.radians(ang), 4, "Z"))
            res.append((i, None, b, {}, {"lo": Vector((-.19, -.19, 0)), "hi": Vector((.19, .19, .75))}))
        files.append(build.render_sheet({"id": f"_soldier-{name}", "kind": "settler"}, res, out, samples=32))
    from PIL import Image
    ims = [Image.open(f) for f in files]
    sheet = Image.new("RGB", (ims[0].width, sum(i.height for i in ims)))
    y = 0
    for i in ims:
        sheet.paste(i, (0, y)); y += i.height
    path = os.path.join(out, "soldier-posed.jpg")
    sheet.save(path, quality=88)
    for f in files:
        os.remove(f)
    print("sheet:", path)


if __name__ == "__main__":
    main()
