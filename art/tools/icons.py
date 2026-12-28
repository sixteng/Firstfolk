"""Render UI icons: a picture of every placeable building and every good, for the build menu and panels.

usage:
  python art/tools/icons.py [ICON_ID ...] [--force] [--check]

  ICON_ID   icons to render (default: all in ICONS below)
  --force   re-render even when the meshes are unchanged
  --check   render nothing; exit 1 if any icon is missing or out of date

Icons are built from the same asset sources as the models (art/assets), so they always match the game's art.
Output: mods/base/art/icons/<id>.png (transparent, square) and icons/index.json (the mesh hash each shows).
Reference sheets: art/reference/ui/icons-buildings.png and icons-goods.png, every icon on one page
(copied to /mnt/project-files/art/review/ when that folder exists).

An icon is one or more asset meshes placed side by side. Buildings that have no model yet use a
stand-in composite marked PLACEHOLDER below; replace the entry once the real asset exists.
"""
import sys, os, json, math, hashlib, shutil
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy, bmesh
from mathutils import Vector, Matrix
import kit
import build
from build import ROOT, load_assets, build_variant, filtered, sheet_material, to_object

OUT = os.path.join(ROOT, "mods", "base", "art", "icons")
REF = os.path.join(ROOT, "art", "reference", "ui")
SHARED_REVIEW = "/mnt/project-files/art/review"
SIZE = {"building": 192, "good": 96}

# icon id -> (kind, [(asset id, variant, dx, dy, scale)]); dx/dy in world units, +y is away from the camera.
B, G = "building", "good"
ICONS = {
    "headquarters": (B, [("depot-2", 0, 0, 0, 1)]),
    "house": (B, [("house-0", 0, 0, 0, 1)]),
    "depot": (B, [("depot-0", 0, 0, 0, 1)]),
    "mountain-depot": (B, [("mountain-depot-0", 0, 0, 0, 1)]),
    "warehouse": (B, [("warehouse", 0, 0, 0, 1)]),
    "porter-lodge": (B, [("porter-lodge", 0, 0, 0, 1)]),
    # the shack with an iron claim stake in front, so it reads as "finds" and not as a hut
    "prospector": (B, [("prospector", 0, 0, 0, 1), ("stake-iron-ore-3", 1, 0.05, -0.95, 2.0)]),
    # PLACEHOLDER: the woodcutter's hut with young trees, until a forester model exists.
    "forester": (B, [("woodcutter", 1, 0, 0, 1), ("tree-pine-1", 0, 1.05, -0.15, 0.9),
                     ("tree-leafy-0", 1, -1.0, -0.35, 0.9)]),
    # PLACEHOLDER: a hut with planks and offcuts out front, until a woodworker model exists.
    "woodworker": (B, [("woodcutter", 2, 0, 0, 1), ("planks", 0, 0.75, -0.75, 1.6),
                       ("offcuts", 0, -0.7, -0.8, 1.6)]),
    # PLACEHOLDER: a crate of tools beside a heap of offcuts, until a wooden tools model exists.
    "wooden-tools": (G, [("offcuts", 0, -0.12, 0.05, 1), ("tools", 0, 0.1, -0.05, 1)]),
}
SAME_ID = {
    B: ["bakery", "brewery", "butcher", "charcoal-burner", "clay-pit", "coal-mine", "farm", "fisher",
        "iron-mine", "kiln", "mill", "pig-farm", "quarry", "salt-works", "sawmill", "sheep-farm", "smelter",
        "smokehouse", "tannery", "toolsmith", "trade-house", "weaponsmith", "weaver", "well", "woodcutter",
        "charter", "guard-tower", "watchtower", "barracks", "raider-camp", "builders-hut",
        "armourer"],
    G: ["armour", "beer", "bread", "bricks", "charcoal", "clay", "cloth", "coal", "firewood", "fish", "flour", "hides",
        "iron", "iron-ore", "leather", "logs", "meat", "offcuts", "pigs", "planks", "preserved-food", "salt",
        "stone", "tools", "water", "weapons", "wheat", "wool"],
}
for kind, ids in SAME_ID.items():
    for i in ids:
        ICONS.setdefault(i, (kind, [(i, 0, 0, 0, 1)]))

ELEVATION = math.radians(34)
YAW = math.radians(-24)      # turn the models so their fronts face a little to the left


def meshes(assets, parts):
    out = []
    for aid, v, dx, dy, s in parts:
        meta = assets[aid]
        season = "summer" if meta.get("seasons") else "summer"
        bm, _ = build_variant(meta, v, season)
        if meta["kind"] == "building":
            bm = filtered(bm, 5)
        m = Matrix.Translation((dx, dy, 0)) @ Matrix.Diagonal((s, s, s, 1))
        bmesh.ops.transform(bm, matrix=m, verts=bm.verts[:])
        out.append(bm)
    return out


def icon_hash(parts, bms):
    """Order-independent and rounding-tolerant: sorted per-loop rows at 3 decimals (like build.py's
    mesh_hash), so the same models always give the same hash."""
    h = hashlib.sha1(json.dumps([list(p) for p in parts]).encode())
    h.update(f"{ELEVATION:.4f}{YAW:.4f}".encode())
    r = lambda x: f"{x + 0.0:.3f}".replace("-0.000", "0.000")
    for bm in bms:
        col = bm.loops.layers.float_color.get("Col") or bm.loops.layers.color.get("Col")
        rows = sorted(",".join([r(l.vert.co.x), r(l.vert.co.y), r(l.vert.co.z)] +
                               ([f"{l[col][0]:.2f}", f"{l[col][1]:.2f}", f"{l[col][2]:.2f}"] if col else []))
                      for f in bm.faces for l in f.loops)
        h.update(";".join(rows).encode())
    return h.hexdigest()[:16]


def render(icon_id, kind, bms, path, samples=40):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    mat = sheet_material()
    rot = Matrix.Rotation(YAW, 4, 'Z')
    pts = []
    for i, bm in enumerate(bms):
        ob = to_object(bm, f"{icon_id}_{i}")
        ob.data.materials.append(mat)
        ob.matrix_world = rot
        pts += [rot @ v.co for v in bm.verts]
    world = bpy.data.worlds.new("W"); scene.world = world; world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (*kit.lin("#bcd6ee"), 1); bg.inputs[1].default_value = .9
    sd = bpy.data.lights.new("Sun", "SUN"); sd.energy = 4.0; sd.angle = math.radians(6); sd.color = kit.lin("#fff0d6")
    sun = bpy.data.objects.new("Sun", sd); sun.rotation_euler = (math.radians(46), 0, math.radians(-38))
    scene.collection.objects.link(sun)
    cd = bpy.data.cameras.new("cam"); cd.type = 'ORTHO'
    cam = bpy.data.objects.new("cam", cd); scene.collection.objects.link(cam); scene.camera = cam
    cam.rotation_euler = (math.pi / 2 - ELEVATION, 0, 0)
    # frame the models: their extent along the camera's right and up axes
    right = Vector((1, 0, 0))
    up = Vector((0, math.sin(ELEVATION), math.cos(ELEVATION)))
    xs = [p.dot(right) for p in pts]; ys = [p.dot(up) for p in pts]
    w, h = max(xs) - min(xs), max(ys) - min(ys)
    cx, cy = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
    fwd = Vector((0, math.cos(ELEVATION), -math.sin(ELEVATION)))   # camera looks along this
    cam.location = right * cx + up * cy - fwd * 50
    cd.ortho_scale = max(w, h) * 1.1
    res = SIZE[kind]
    scene.render.resolution_x = scene.render.resolution_y = res * 2     # render at 2x, browsers scale down
    scene.render.film_transparent = True
    scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'AgX'; scene.view_settings.look = 'AgX - Punchy'
    scene.view_settings.exposure = .2
    scene.render.image_settings.file_format = 'PNG'; scene.render.image_settings.color_mode = 'RGBA'
    scene.render.image_settings.compression = 90
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    # scale down to the final size (sharper than rendering small)
    img = bpy.data.images.load(path)
    img.scale(res, res)
    img.filepath_raw = path; img.file_format = 'PNG'
    img.save()


def sheet(kind, ids, path):
    """All icons of a kind on one labelled page: the reference picture for the set."""
    from PIL import Image, ImageDraw
    res = SIZE[kind]
    cols = 8 if kind == B else 10
    cell_w, cell_h = res + 24, res + 30
    rows = (len(ids) + cols - 1) // cols
    page = Image.new("RGB", (cols * cell_w, rows * cell_h), "#efe3c8")
    d = ImageDraw.Draw(page)
    for i, iid in enumerate(ids):
        x, y = (i % cols) * cell_w, (i // cols) * cell_h
        im = Image.open(os.path.join(OUT, f"{iid}.png")).convert("RGBA")
        page.paste(im, (x + 12, y + 6), im)
        d.text((x + cell_w / 2, y + res + 14), iid, fill="#3b2a1a", anchor="mm")
    page.save(path)


def main(argv):
    ids = [a for a in argv if not a.startswith("--")] or sorted(ICONS)
    os.makedirs(OUT, exist_ok=True); os.makedirs(REF, exist_ok=True)
    idx_path = os.path.join(OUT, "index.json")
    index = json.load(open(idx_path)) if os.path.exists(idx_path) else {}
    assets = load_assets()
    stale = []
    for iid in ids:
        kind, parts = ICONS[iid]
        bms = meshes(assets, parts)
        h = icon_hash(parts, bms)
        path = os.path.join(OUT, f"{iid}.png")
        if index.get(iid, {}).get("hash") == h and os.path.exists(path) and "--force" not in argv:
            continue
        if "--check" in argv:
            stale.append(iid); continue
        render(iid, kind, bms, path)
        index[iid] = {"kind": kind, "hash": h, "placeholder": iid in ("forester", "woodworker", "wooden-tools")}
        print(f"   icon: {os.path.relpath(path, ROOT)}")
    if "--check" in argv:
        for s in stale:
            print(f"   FAIL: icon {s} is missing or out of date")
        return 1 if stale else 0
    index = dict(sorted(index.items()))
    with open(idx_path, "w") as f:
        json.dump(index, f, indent=1)
        f.write("\n")
    for kind, name in ((B, "icons-buildings.png"), (G, "icons-goods.png")):
        sheet(kind, [i for i in sorted(index) if index[i]["kind"] == kind], os.path.join(REF, name))
        if os.path.isdir(SHARED_REVIEW):
            shutil.copy(os.path.join(REF, name), os.path.join(SHARED_REVIEW, name))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
