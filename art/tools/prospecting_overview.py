"""Overview picture for prospecting: every claim stake, the searched dot and the hints side by side,
next to a settler (pick in hand), the prospector's shack and an iron mine for scale, on mountain-grey
ground (where they sit in the game). Front row: the 9 stakes (coal, iron ore, salt; small to large), with two find dots of each kind
behind them.
Middle row: searched dot (two looks), the three hints, a standing settler and a prospector at work. Back: shack and mine.

usage:
  python art/tools/prospecting_overview.py [OUT.jpg]
  default OUT = art/reference/extra/prospecting-overview.jpg (also copied to /mnt/project-files/art/review/)
"""
import sys, os, math, shutil
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy, bmesh
from mathutils import Vector, Matrix
import build, kit
from kit import C, Piece, mix

STAKES = [f"stake-{g}-{n}" for g in ("coal", "iron-ore", "salt") for n in (1, 2, 3)]


def layout():
    """(asset id, variant, x, y) in world units; +y away from the camera."""
    out = []
    for i, aid in enumerate(STAKES):
        out.append((aid, i % 4, (i - 4) * .42 + (i // 3 - 1) * .2, 0.0))
    for i, g in enumerate(("coal", "iron-ore", "salt")):    # find dots in front of their stakes
        for k in range(2):
            out.append((f"find-dot-{g}", k, (i * 3 + 1 - 4) * .42 + (i - 1) * .2 + (k - .5) * .35, .45))
    mid = [("searched-dot", 0), ("searched-dot", 1), ("hint-iron-ore", 0), ("hint-coal", 0), ("hint-salt", 0),
           ("settler-pose", 8), ("settler-pose", 10)]
    for i, (aid, v) in enumerate(mid):
        out.append((aid, v, (i - 3) * .65, 1.0))
    out.append(("prospector", 0, -1.3, 2.9))
    out.append(("iron-mine", 0, 1.6, 3.1))
    return out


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
    W, D = 5.4, 5.0
    g = Piece("ground")
    bmesh.ops.create_grid(g.bm, x_segments=2, y_segments=2, size=1, matrix=Matrix.Diagonal((W, D, 1, 1)))
    ground = mix(C["stone_dark"], C["dirt"], .3)      # a mountain tile
    for f in g.bm.faces:
        for l in f.loops:
            l[g.col] = (*ground, 1)
    gob = build.to_object(g.bm, "ground"); gob.data.materials.append(mat)
    gob.location = (0, 1.6, -0.002)
    world = bpy.data.worlds.new("W"); scene.world = world; world.use_nodes = True
    bg = world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (*kit.lin("#bcd6ee"), 1); bg.inputs[1].default_value = .85
    sd = bpy.data.lights.new("Sun", "SUN"); sd.energy = 4.2; sd.angle = math.radians(4); sd.color = kit.lin("#fff0d6")
    sun = bpy.data.objects.new("Sun", sd); sun.rotation_euler = (math.radians(48), 0, math.radians(-35))
    scene.collection.objects.link(sun)
    cd = bpy.data.cameras.new("cam"); cd.type = 'ORTHO'
    el = math.radians(45)                               # about the game camera
    cam = bpy.data.objects.new("cam", cd); scene.collection.objects.link(cam); scene.camera = cam
    centre = Vector((0, 1.55, .3))
    cam.location = centre + Vector((0, -math.cos(el) * 60, math.sin(el) * 60))
    cam.rotation_euler = (math.pi / 2 - el, 0, 0)
    vis_w, vis_h = 4.6, 3.3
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
    main(sys.argv[1] if len(sys.argv) > 1 else os.path.join(build.ROOT, "art", "reference", "extra", "prospecting-overview.jpg"))
