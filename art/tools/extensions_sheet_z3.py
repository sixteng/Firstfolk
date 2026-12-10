"""Extensions sheet for batch 9 worker Z3: mill, sawmill, tannery and weaver (variant 0, finished), each
with its "extra-workplace" extension at ext_0 and its "better-gear" extension at ext_1, from about the
game camera.

Until the buildings have ext_<k> sockets (worker Z1), the extensions stand where the renderer's
fallback puts them (drawExtensions in packages/renderer/src/three/entities.ts): the k-th one at
x = side * (hx + 0.55), a little back by hz * 0.35 (+ 0.9 per pair), side = +1 for even k, with
hx/hz = 0.8 * the parent model's half size (capped at 1.6). If the parent has ext_<k>, that is used.

usage:
  python art/tools/extensions_sheet_z3.py [OUT.jpg]
  default OUT = art/reference/extra/extensions-z3.jpg (also copied to /mnt/project-files/art/review/)
"""
import sys, os, math, shutil
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy, bmesh
from mathutils import Vector, Matrix
import build, kit
from kit import C, Piece, mix

PARENTS = ["mill", "sawmill", "tannery", "weaver"]
EXTS = ["extra-workplace", "better-gear"]          # build order: ext_0, ext_1
GRID = {"mill": (-3.5, 2.4), "sawmill": (3.4, 2.4), "tannery": (-3.4, -1.1), "weaver": (3.4, -1.1)}
FOOTPRINT_SHARE, MAX_FOOTPRINT = 0.8, 1.6


def ext_spot(bm, socks, k):
    """(x, y, yaw) in world units, Blender axes (+y = back), of the k-th extension."""
    name = f"socket_ext_{k}"
    if name in socks:
        loc, yaw = socks[name]
        return loc.x, loc.y, yaw
    xs = [v.co.x for v in bm.verts]
    ys = [v.co.y for v in bm.verts]
    hx = min(max(-min(xs), max(xs)) * FOOTPRINT_SHARE, MAX_FOOTPRINT)
    hz = min(max(-min(ys), max(ys)) * FOOTPRINT_SHARE, MAX_FOOTPRINT)
    side = 1 if k % 2 == 0 else -1
    return side * (hx + .55), hz * .35 + (k // 2) * .9, 0.0


def main(out, samples=64):
    assets = build.load_assets()
    items = []
    for pid in PARENTS:
        bm, socks = build.build_variant(assets[pid], 0, "summer")
        b = build.filtered(bm, 5); bm.free(); bm = b
        ox, oy = GRID[pid]
        spots = [ext_spot(bm, socks, k) for k in range(len(EXTS))]
        items.append((pid, bm, ox, oy, 0.0))
        for k, eid in enumerate(EXTS):
            aid = f"{pid}.{eid}"
            ebm, _ = build.build_variant(assets[aid], 0, "summer")
            e = build.filtered(ebm, 5); ebm.free()
            x, y, yaw = spots[k]
            items.append((aid, e, ox + x, oy + y, yaw))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    mat = build.sheet_material()
    for i, (aid, bm, x, y, yaw) in enumerate(items):
        ob = build.to_object(bm, f"{aid}_{i}")
        ob.data.materials.append(mat)
        ob.location = (x, y, 0)
        ob.rotation_euler = (0, 0, yaw)
    W, D = 22.0, 12.0
    g = Piece("ground")
    bmesh.ops.create_grid(g.bm, x_segments=2, y_segments=2, size=1, matrix=Matrix.Diagonal((W, D, 1, 1)))
    ground = mix(C["grass"], C["dirt"], .15)
    for f in g.bm.faces:
        for l in f.loops:
            l[g.col] = (*ground, 1)
    gob = build.to_object(g.bm, "ground"); gob.data.materials.append(mat)
    gob.location = (0, 1.0, -0.002)
    world = bpy.data.worlds.new("W"); scene.world = world; world.use_nodes = True
    bg = world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (*kit.lin("#bcd6ee"), 1); bg.inputs[1].default_value = .85
    sd = bpy.data.lights.new("Sun", "SUN"); sd.energy = 4.2; sd.angle = math.radians(4); sd.color = kit.lin("#fff0d6")
    sun = bpy.data.objects.new("Sun", sd); sun.rotation_euler = (math.radians(48), 0, math.radians(-35))
    scene.collection.objects.link(sun)
    cd = bpy.data.cameras.new("cam"); cd.type = 'ORTHO'
    el = math.radians(45)                               # about the game camera
    cam = bpy.data.objects.new("cam", cd); scene.collection.objects.link(cam); scene.camera = cam
    centre = Vector((0, 1.1, .8))
    cam.location = centre + Vector((0, -math.cos(el) * 60, math.sin(el) * 60))
    cam.rotation_euler = (math.pi / 2 - el, 0, 0)
    vis_w, vis_h = 13.2, 6.4
    scene.render.resolution_x, scene.render.resolution_y = 2200, int(2200 * vis_h / vis_w)
    cd.ortho_scale = vis_w
    scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'AgX'; scene.view_settings.look = 'AgX - Punchy'
    scene.view_settings.exposure = .15
    scene.render.image_settings.file_format = 'JPEG'; scene.render.image_settings.quality = 88
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    scene.render.filepath = os.path.abspath(out)
    bpy.ops.render.render(write_still=True)
    if os.path.isdir(build.SHARED_REVIEW):
        shutil.copy(out, os.path.join(build.SHARED_REVIEW, os.path.basename(out)))
    print("wrote", out)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else os.path.join(build.ROOT, "art", "reference", "extra", "extensions-z3.jpg"))
