"""Bake vertex animation textures (VAT) for the settler.

usage:
  python art/tools/vat.py [--out DIR] [--sheet DIR | --no-sheet]

`build.py settler` runs this automatically after it exports the settler (settler.after_export).
Run it by hand only after changing poses or clips without changing the rest mesh. The bake reads each exported variant (models/settler/v<k>.glb), maps
its vertices back to the procedural body through the `_VID` attribute, then redraws the body once per
frame (parts/settler.py: same parts, same order, so the same topology) and writes, per variant:

  models/settler/v<k>_vat_pos.bin   object-space positions  } raw little-endian RGBA16F (half floats),
  models/settler/v<k>_vat_nrm.bin   object-space normals    } width = glTF vertex count, one row per frame,
                                                              row-major; pos A = 1, nrm A = 0
  models/settler/vat.json           clips, and per variant per row the `tool`, `carry`, `hat`, `back` sockets
                                    as [px, py, pz, qx, qy, qz, qw] in glTF axes and world units

Vertex i of the texture is vertex i of the glTF POSITION accessor. --sheet renders a strip of frames
per clip (from the baked data, so it also checks the bake) into DIR/settler-vat.jpg
(default art/reference/extra/, also copied to /mnt/project-files/art/review/).
"""
import sys, os, json, struct, math
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy  # noqa: F401  (loads mathutils)
import numpy as np
from mathutils import Vector, Matrix
import build
import parts.settler as S

CLIPS = [  # name, pose fn of t in [0,1), frames, fps, loop, world units travelled per loop (0 = in place)
    ("idle",        S.pose_idle,       24, 12, True, 0.0),
    ("walk",        S.pose_walk,       16, 16, True, 4 * .13 * build.SCALE),
    ("walk-carry",  S.pose_walk_carry, 16, 16, True, 4 * .11 * build.SCALE),
    ("work",        S.pose_chop,       20, 16, True, 0.0),
    ("work-hammer", S.pose_hammer,     14, 16, True, 0.0),
    ("work-prospect", S.pose_prospect, 16, 12, True, 0.0),
    ("work-dig",    S.pose_dig,        20, 12, True, 0.0),
    ("work-stir",   S.pose_stir,       12, 8,  True, 0.0),
    ("work-knead",  S.pose_knead,      10, 8,  True, 0.0),
    ("work-carry-sack", S.pose_carry_sack, 24, 10, True, 0.0),
    ("work-tend",   S.pose_tend,       20, 8,  True, 0.0),
    ("work-mow",    S.pose_mow,        14, 10, True, 0.0),
    ("work-saw",    S.pose_saw,        10, 10, True, 0.0),
    ("stand-guard", S.pose_stand_guard, 24, 6, True, 0.0),
    ("march",       S.pose_march,      16, 16, True, 4 * .13 * build.SCALE),
    ("attack",      S.pose_attack,     20, 20, True, 0.0),
    ("hit",         S.pose_hit,        8,  20, False, 0.0),
    ("fall",        S.pose_fall,       20, 20, False, 0.0),
]


def clip_time(k, frames, loop):
    """Pose time of frame k. A loop's last frame leads back into its first; a clip played once ends on its end pose."""
    return k / frames if loop else k / (frames - 1)

P = Matrix(((1, 0, 0), (0, 0, 1), (0, -1, 0)))   # Blender (z up) -> glTF (y up)


def read_glb(path):
    data = open(path, "rb").read()
    jl = struct.unpack_from("<I", data, 12)[0]
    js = json.loads(data[20:20 + jl])
    bin_ = data[20 + jl + 8:]
    prims = [pr for m in js["meshes"] for pr in m["primitives"]]
    assert len(prims) == 1, f"{path}: expected one primitive, got {len(prims)}"
    att = prims[0]["attributes"]

    def acc(name):
        a = js["accessors"][att[name]]
        bv = js["bufferViews"][a["bufferView"]]
        n = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}[a["type"]]
        assert a["componentType"] == 5126
        off = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
        stride = bv.get("byteStride", 4 * n)
        arr = np.frombuffer(bin_, dtype="<f4", count=(a["count"] - 1) * stride // 4 + n, offset=off)
        return arr.reshape(-1)[np.arange(a["count"])[:, None] * (stride // 4) + np.arange(n)]
    return acc("POSITION"), acc("NORMAL"), acc("_VID")[:, 0].round().astype(int)


def frame_mesh(meta, v, pose):
    ctx = build.Ctx(meta, v, "summer")
    socks = meta["_mod"].build(ctx, pose=pose)
    bm = ctx.p.finish()
    bm.normal_update()
    bm.verts.ensure_lookup_table(); bm.faces.ensure_lookup_table()
    return bm, socks


def to_gl(co):
    return (co.x * build.SCALE, co.z * build.SCALE, -co.y * build.SCALE)


def sock_gl(pos, rot):
    q = (P @ rot @ P.transposed()).to_quaternion()
    return [round(x, 4) for x in (*to_gl(pos), q.x, q.y, q.z, q.w)]


def bake(meta, v, out):
    base = os.path.join(out, "models", "settler", f"v{v}")
    gpos, gnrm, vid = read_glb(base + ".glb")
    n = len(vid)
    rest, _ = frame_mesh(meta, v, S.pose_idle(0))
    restco = np.array([to_gl(rest.verts[i].co) for i in vid])
    err = float(np.abs(restco - gpos).max())
    assert err < 1e-3, f"v{v}: rest pose does not match the exported glb (max error {err})"
    # which normal each glTF vertex uses: the smooth vertex normal or one face's flat normal
    pick = []
    for g in range(n):
        bv = rest.verts[vid[g]]
        want = Vector((gnrm[g][0], -gnrm[g][2], gnrm[g][1]))
        cands = [(-1, bv.normal)] + [(f.index, f.normal) for f in bv.link_faces]
        pick.append(max(cands, key=lambda c: c[1].dot(want))[0])
    rows_p, rows_n, socks = [], [], {"tool": [], "carry": [], "hat": [], "back": []}
    clips, row = [], 0
    for name, fn, frames, fps, loop, travel in CLIPS:
        clips.append({"name": name, "firstRow": row, "frames": frames, "fps": fps, "loop": loop,
                      **({"unitsPerLoop": round(travel, 4)} if travel else {})})
        for k in range(frames):
            bm, sk = frame_mesh(meta, v, fn(clip_time(k, frames, loop)))
            assert len(bm.verts) == len(rest.verts), f"{name} frame {k}: topology changed"
            rp = np.ones((n, 4), "<f4"); rn = np.zeros((n, 4), "<f4")
            for g in range(n):
                bv = bm.verts[vid[g]]
                rp[g, :3] = to_gl(bv.co)
                nm = bv.normal if pick[g] < 0 else bm.faces[pick[g]].normal
                rn[g, :3] = (nm.x, nm.z, -nm.y)
            rows_p.append(rp); rows_n.append(rn)
            for s in socks:
                socks[s].append(sock_gl(*sk[s]))
            row += 1
    pos = np.stack(rows_p).astype("<f2"); nrm = np.stack(rows_n).astype("<f2")
    pos.tofile(base + "_vat_pos.bin"); nrm.tofile(base + "_vat_nrm.bin")
    rel = f"models/settler/v{v}"
    return clips, {"variant": v, "vertexCount": n, "rows": row, "pos": rel + "_vat_pos.bin",
                   "nrm": rel + "_vat_nrm.bin", "sockets": socks}


def sheet(meta, out, sheet_dir):
    """Render frames rebuilt from the baked .bin of variant 0 onto the glb's triangles."""
    import bpy
    js = json.load(open(os.path.join(out, "models", "settler", "vat.json")))
    var = js["variants"][0]
    n = var["vertexCount"]
    pos = np.fromfile(os.path.join(out, var["pos"]), "<f2").reshape(-1, n, 4).astype(float)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(out, "models", "settler", "v0.glb"))
    ob = [o for o in bpy.context.scene.objects if o.type == "MESH"][0]
    ob.data.color_attributes[0].name = "Col"   # the importer calls it Color; the sheet material reads Col
    import bmesh
    bm0 = bmesh.new(); bm0.from_mesh(ob.data)
    # glTF importer keeps vertex order for a single primitive; check it
    imp = np.array([v.co[:] for v in bm0.verts])
    wantr = np.stack([pos[0][:, 0], -pos[0][:, 2], pos[0][:, 1]], 1)
    assert imp.shape[0] == n and np.abs(imp - wantr).max() < 2e-3, "importer reordered vertices"
    m = dict(meta); m["kind"] = "settler"
    tmp = os.path.join(sheet_dir, "_vat_tmp")
    files = []
    for c in js["clips"]:
        results = []
        shown = range(0, c["frames"], max(1, c["frames"] // 6))[:6] if c["loop"] else \
            [round(i * (c["frames"] - 1) / 5) for i in range(6)]      # a clip played once: up to its end pose
        for k in shown:
            b = bm0.copy()
            b.verts.ensure_lookup_table()
            fr = pos[c["firstRow"] + k]
            for i, v in enumerate(b.verts):
                v.co = Vector((fr[i, 0], -fr[i, 2], fr[i, 1]))
            results.append((k, None, b, {}, _st(b)))
        m["id"] = c["name"]
        files.append(build.render_sheet(m, results, tmp, samples=32))
    # stack the clip strips into one sheet (rows: clips, columns: frames)
    imgs = [bpy.data.images.load(f) for f in files]
    w = max(i.size[0] for i in imgs)
    px = []
    for im in reversed(imgs):   # Blender images start at the bottom row
        a = np.empty(im.size[0] * im.size[1] * 4, "f4"); im.pixels.foreach_get(a)
        a = a.reshape(im.size[1], im.size[0], 4)
        pad = np.ones((a.shape[0], w, 4), "f4"); pad[:, :a.shape[1]] = a
        px.append(pad)
    full = np.concatenate(px, 0)
    out_img = bpy.data.images.new("vat", w, full.shape[0])
    out_img.pixels.foreach_set(full.reshape(-1))
    out_img.filepath_raw = os.path.join(sheet_dir, "settler-vat.jpg"); out_img.file_format = "JPEG"
    out_img.save()
    for f in files:
        os.remove(f)
    os.rmdir(tmp)
    print("   sheet:", out_img.filepath_raw)
    shared = "/mnt/project-files/art/review"
    if os.path.isdir(shared):
        import shutil
        shutil.copy(out_img.filepath_raw, os.path.join(shared, "settler-vat.jpg"))


def _st(b):
    xs = [v.co for v in b.verts]
    return {"lo": Vector((min(c.x for c in xs), min(c.y for c in xs), min(c.z for c in xs))),
            "hi": Vector((max(c.x for c in xs), max(c.y for c in xs), max(c.z for c in xs)))}


def run(meta, out, sheet_dir=None):
    """Bake every settler variant from the exported glbs in out; render the check sheet into sheet_dir."""
    js = {"version": 1, "asset": "settler",
          "format": {"type": "RGBA16F", "endian": "little", "layout": "row = frame, column = glTF vertex index",
                     "pos": "object-space position, glTF axes, world units; A = 1",
                     "nrm": "object-space normal; A = 0"},
          "sockets": "per variant, per row: [px, py, pz, qx, qy, qz, qw], glTF axes, world units. "
                     "tool = right-hand grip (attach tool-* props as they are: handle +y, edge +z); "
                     "carry = bottom centre of a good held in both hands; hat = where hat-* props sit; "
                     "back = between the shoulder blades, for a slung shield (its painted face backwards)",
          "clips": None, "variants": []}
    for v in range(meta["variants"]):
        clips, var = bake(meta, v, out)
        js["clips"] = clips
        js["variants"].append(var)
        print(f"   vat v{v}: {var['vertexCount']} verts x {var['rows']} rows")
    with open(os.path.join(out, "models", "settler", "vat.json"), "w") as f:
        json.dump(js, f, separators=(",", ":"))
    if sheet_dir:
        sheet(meta, out, sheet_dir)


def main(argv):
    out = os.path.join(build.ROOT, argv[argv.index("--out") + 1] if "--out" in argv else os.path.join("mods", "base", "art"))
    sheet_dir = None if "--no-sheet" in argv else os.path.join(
        build.ROOT, argv[argv.index("--sheet") + 1] if "--sheet" in argv else os.path.join("art", "reference", "extra"))
    run(build.load_assets()["settler"], out, sheet_dir)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
