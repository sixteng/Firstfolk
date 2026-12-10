"""Extension sheet (batch 9): parent buildings with extension models placed at their ext_<k> sockets,
the way the renderer does it (the k-th built extension at ext_<k>, facing the socket yaw). Variant 0 of
everything, finished. Back row at turn 0, front row turned 120 degrees (extensions turn with the building).

usage:
  python art/tools/ext_scene.py OUT.jpg PARENT=EXT[,EXT...] [PARENT=EXT,...] ...
  EXT is an extension name (storage-shed) or a full model id (woodworker.extra-workplace); a bare name
  picks <parent>.<name> if that model exists, else ext.<name>, as the renderer does.
"""
import sys, os, math
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy, bmesh
from mathutils import Vector, Matrix
import build as B
import kit
from kit import C, Piece


def placed(assets, parent, exts):
    bm, socks = B.build_variant(assets[parent], 0, "summer")
    out = B.filtered(bm, 5)
    for k, e in enumerate(exts):
        mid = e if e in assets else (f"{parent}.{e}" if f"{parent}.{e}" in assets else f"ext.{e}")
        eb, _ = B.build_variant(assets[mid], 0, "summer")
        eb = B.filtered(eb, 5)
        loc, yaw = socks[f"socket_ext_{k}"]
        bmesh.ops.transform(eb, matrix=Matrix.Translation((loc.x, loc.y, 0)) @ Matrix.Rotation(yaw, 4, 'Z'),
                            verts=eb.verts[:])
        me = bpy.data.meshes.new("tmp"); eb.to_mesh(me); out.from_mesh(me)
    return out


def main(argv):
    out_path = argv[0]
    groups = [(g.split("=")[0], g.split("=")[1].split(",")) for g in argv[1:]]
    assets = B.load_assets()
    bms = [placed(assets, p, e) for p, e in groups]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    mat = B.sheet_material()
    step = 4.2
    n = len(bms)
    for row, turn in enumerate((0, 120)):
        for i, bm in enumerate(bms):
            b = bm.copy()
            bmesh.ops.rotate(b, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(turn), 3, 'Z'), verts=b.verts[:])
            ob = B.to_object(b, f"{i}_{turn}"); ob.data.materials.append(mat)
            ob.location = ((i - (n - 1) / 2) * step, (1 - row) * step * .9, 0)
    g = Piece("ground")
    bmesh.ops.create_grid(g.bm, x_segments=2, y_segments=2, size=1, matrix=Matrix.Diagonal((n * step, 3 * step, 1, 1)))
    for f in g.bm.faces:
        for l in f.loops:
            l[g.col] = (*C["grass"], 1)
    gob = B.to_object(g.bm, "ground"); gob.data.materials.append(mat); gob.location = (0, step * .45, -.002)
    world = bpy.data.worlds.new("W"); scene.world = world; world.use_nodes = True
    bg = world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (*kit.lin("#bcd6ee"), 1); bg.inputs[1].default_value = .85
    sd = bpy.data.lights.new("Sun", "SUN"); sd.energy = 4.2; sd.angle = math.radians(4); sd.color = kit.lin("#fff0d6")
    sun = bpy.data.objects.new("Sun", sd); sun.rotation_euler = (math.radians(48), 0, math.radians(-35))
    scene.collection.objects.link(sun)
    cd = bpy.data.cameras.new("cam"); cd.type = 'ORTHO'
    el = math.radians(42)
    cam = bpy.data.objects.new("cam", cd); scene.collection.objects.link(cam); scene.camera = cam
    centre = Vector((0, step * .45, .5))
    cam.location = centre + Vector((0, -math.cos(el) * 60, math.sin(el) * 60))
    cam.rotation_euler = (math.pi / 2 - el, 0, 0)
    W = n * step
    H = 2 * step * .9 * math.sin(el) + step * .55
    cd.ortho_scale = max(W, H)
    scene.render.resolution_x = min(2400, 600 * n); scene.render.resolution_y = int(scene.render.resolution_x * H / W)
    scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 48
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'AgX'; scene.view_settings.look = 'AgX - Punchy'
    scene.view_settings.exposure = .15
    scene.render.image_settings.file_format = 'JPEG'; scene.render.image_settings.quality = 88
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    scene.render.filepath = os.path.abspath(out_path)
    bpy.ops.render.render(write_still=True)
    print("wrote", out_path)


if __name__ == "__main__":
    main(sys.argv[1:])
