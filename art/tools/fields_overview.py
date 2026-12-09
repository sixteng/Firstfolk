"""Fields overview: a farm with wheat fields tiled on the hex grid around it, every growth stage,
to check that neighbouring fields line up and read at the game camera.

usage:
  python art/tools/fields_overview.py art/reference/extra/field-wheat-overview.jpg [--samples N]

An EXTRA picture on top of build.py's art/reference/<id>.jpg (see ASSET_SPEC "Reference images").
Regenerate it whenever the farm or a field-wheat-* asset changes.
"""
import sys, os, math
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy, bmesh
from mathutils import Vector, Matrix
import kit
from kit import C, Piece
import build


def hex_xy(q, r):
    """Pointy-top axial -> world units (Blender x right, y back). Outer radius 1 unit."""
    return math.sqrt(3) * (q + r / 2), 1.5 * r


def main(argv):
    out = argv[0]
    samples = int(argv[argv.index("--samples") + 1]) if "--samples" in argv else 64
    assets = build.load_assets()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    mat = build.sheet_material()

    def place(aid, v, q, r, progress=5):
        bm, _ = build.build_variant(assets[aid], v, "summer")
        if assets[aid]["kind"] == "building":
            bm = build.filtered(bm, progress)
        ob = build.to_object(bm, f"{aid}_{q}_{r}")
        ob.data.materials.append(mat)
        x, y = hex_xy(q, r)
        ob.location = (x, y, 0)
    # the farm takes its hex and the ring around it is fields; stages sweep round the ring
    place("farm", 0, 0, 0)
    ring = [(1, 0), (1, -1), (0, -1), (-1, 0), (-1, 1), (0, 1)]
    ring2 = [(2, 0), (2, -1), (2, -2), (1, -2), (0, -2), (-1, -1), (-2, 0), (-2, 1), (-2, 2), (-1, 2), (0, 2), (1, 1)]
    stages = ["field-wheat-3", "field-wheat-3", "field-wheat-2", "field-wheat-1", "field-wheat-0", "field-wheat-stubble"]
    for i, (q, r) in enumerate(ring):
        place(stages[i], i % 4, q + 0, r)
    for i, (q, r) in enumerate(ring2):
        place(stages[(i // 2) % len(stages)], (i + 1) % 4, q, r)
    g = Piece("ground")
    bmesh.ops.create_grid(g.bm, x_segments=2, y_segments=2, size=1, matrix=Matrix.Diagonal((12, 12, 1, 1)))
    for f in g.bm.faces:
        for l in f.loops:
            l[g.col] = (*C["grass"], 1)
    gob = build.to_object(g.bm, "ground"); gob.data.materials.append(mat); gob.location = (0, 0, -.002)
    world = bpy.data.worlds.new("W"); scene.world = world; world.use_nodes = True
    bg = world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (*kit.lin("#bcd6ee"), 1); bg.inputs[1].default_value = .85
    sd = bpy.data.lights.new("Sun", "SUN"); sd.energy = 4.2; sd.angle = math.radians(4); sd.color = kit.lin("#fff0d6")
    sun = bpy.data.objects.new("Sun", sd); sun.rotation_euler = (math.radians(48), 0, math.radians(-35))
    scene.collection.objects.link(sun)
    cd = bpy.data.cameras.new("cam"); cd.type = 'ORTHO'; cd.ortho_scale = 9.5
    el = math.radians(45)
    cam = bpy.data.objects.new("cam", cd); scene.collection.objects.link(cam); scene.camera = cam
    cam.location = Vector((0, -.3, .4)) + Vector((0, -math.cos(el) * 60, math.sin(el) * 60))
    cam.rotation_euler = (math.pi / 2 - el, 0, 0)
    scene.render.resolution_x, scene.render.resolution_y = 1800, 1250
    scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'AgX'; scene.view_settings.look = 'AgX - Punchy'
    scene.view_settings.exposure = .15
    scene.render.image_settings.file_format = 'JPEG'; scene.render.image_settings.quality = 88
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    scene.render.filepath = os.path.abspath(out)
    bpy.ops.render.render(write_still=True)
    if os.path.isdir(build.SHARED_REVIEW):
        import shutil
        shutil.copy(out, os.path.join(build.SHARED_REVIEW, os.path.basename(out)))


if __name__ == "__main__":
    main(sys.argv[1:])
