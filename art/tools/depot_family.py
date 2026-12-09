"""Depot family sheet (batch 8): depot-0, depot-2, warehouse, porter lodge and house-0 in a row, finished,
variant 0, same scale and light, from about the game camera. Checks that the depot add-ons read apart from
the depots and the houses at a glance.

usage:
  python art/tools/depot_family.py [OUT.jpg]
  default OUT = art/reference/extra/depot-family.jpg (also copied to /mnt/project-files/art/review/)
"""
import sys, os, math, shutil
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy, bmesh
from mathutils import Vector, Matrix
import build, kit
from kit import C, Piece, mix

ROW = [("depot-0", -5.3), ("depot-2", -2.55), ("warehouse", .3), ("porter-lodge", 2.95), ("house-0", 5.45)]


def layout():
    """(asset id, variant, x, y) in world units; +y away from the camera."""
    return [(aid, 0, x, 0.0) for aid, x in ROW]


def main(out, samples=64):
    assets = build.load_assets()
    items = []
    for aid, v, x, y in layout():
        bm, _ = build.build_variant(assets[aid], v, "summer")
        if assets[aid]["kind"] == "building":
            b = build.filtered(bm, 5); bm.free(); bm = b
        items.append((aid, bm, x, y))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    mat = build.sheet_material()
    for i, (aid, bm, x, y) in enumerate(items):
        ob = build.to_object(bm, f"{aid}_{i}")
        ob.data.materials.append(mat)
        ob.location = (x, y, 0)
    W, D = 14.0, 6.0
    g = Piece("ground")
    bmesh.ops.create_grid(g.bm, x_segments=2, y_segments=2, size=1, matrix=Matrix.Diagonal((W, D, 1, 1)))
    ground = mix(C["grass"], C["dirt"], .15)
    for f in g.bm.faces:
        for l in f.loops:
            l[g.col] = (*ground, 1)
    gob = build.to_object(g.bm, "ground"); gob.data.materials.append(mat)
    gob.location = (0, .4, -0.002)
    world = bpy.data.worlds.new("W"); scene.world = world; world.use_nodes = True
    bg = world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (*kit.lin("#bcd6ee"), 1); bg.inputs[1].default_value = .85
    sd = bpy.data.lights.new("Sun", "SUN"); sd.energy = 4.2; sd.angle = math.radians(4); sd.color = kit.lin("#fff0d6")
    sun = bpy.data.objects.new("Sun", sd); sun.rotation_euler = (math.radians(48), 0, math.radians(-35))
    scene.collection.objects.link(sun)
    cd = bpy.data.cameras.new("cam"); cd.type = 'ORTHO'
    el = math.radians(45)                               # about the game camera
    cam = bpy.data.objects.new("cam", cd); scene.collection.objects.link(cam); scene.camera = cam
    centre = Vector((0, .35, .7))
    cam.location = centre + Vector((0, -math.cos(el) * 60, math.sin(el) * 60))
    cam.rotation_euler = (math.pi / 2 - el, 0, 0)
    vis_w, vis_h = 13.2, 4.2
    scene.render.resolution_x, scene.render.resolution_y = 2000, int(2000 * vis_h / vis_w)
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
    main(sys.argv[1] if len(sys.argv) > 1 else os.path.join(build.ROOT, "art", "reference", "extra", "depot-family.jpg"))
