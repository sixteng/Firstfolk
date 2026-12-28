"""Smithy family sheet (batch 11): toolsmith, weaponsmith and armourer side by side, finished, variant 0,
same scale. Four rows: front and turned 60 degrees, by day and by night with their fires lit. Checks that
the three smithies can't be mistaken for one another.

usage:
  python art/tools/smithy_family.py [OUT.jpg [ASSET_ID ...]]
  default OUT = art/reference/extra/smithy-family.jpg (also copied to /mnt/project-files/art/review/)
"""
import sys, os, math, shutil, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy, bmesh
from mathutils import Matrix, Vector
import build, kit
from kit import C, Piece

ROW = ["toolsmith", "weaponsmith", "armourer"]
STEP, ROWGAP = 3.9, 4.3      # world units between buildings and between the two rows


def shot(models, night, path, samples=40):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    mat = build.alive_material() if night else build.sheet_material()
    for i, (bm, socks, effects) in enumerate(models):
        for row, turn in enumerate((0, 60)):
            rot = Matrix.Rotation(math.radians(turn), 4, 'Z')
            at = Vector(((i - (len(models) - 1) / 2) * STEP, -row * ROWGAP, 0))
            ob = build.to_object(bm.copy(), f"m{i}{row}")
            ob.data.materials.append(mat)
            ob.matrix_world = Matrix.Translation(at) @ rot
            for k, (loc, _) in sorted(socks.items()) if night else ():
                if k.startswith("socket_glow_"):
                    ld = bpy.data.lights.new(k, "POINT")
                    ld.energy = 25 * effects.get(k[len("socket_"):], {}).get("radius", 1.0)
                    ld.color, ld.shadow_soft_size = kit.lin("#ff9a40"), .1
                    lo = bpy.data.objects.new(k, ld)
                    lo.location = at + rot @ loc + Vector((0, 0, .12))
                    scene.collection.objects.link(lo)
    g = Piece("ground")
    bmesh.ops.create_grid(g.bm, x_segments=2, y_segments=2, size=20)
    for f in g.bm.faces:
        for l in f.loops:
            l[g.col] = (*C["grass"], 1)
    gob = build.to_object(g.bm, "ground"); gob.data.materials.append(mat); gob.location.z = -.002
    world = bpy.data.worlds.new("W"); scene.world = world; world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (*kit.lin("#3a4a6e" if night else "#bcd6ee"), 1)
    bg.inputs[1].default_value = .7 if night else .85
    sd = bpy.data.lights.new("Sun", "SUN")
    sd.energy, sd.color = (1.4, kit.lin("#a8bce6")) if night else (4.2, kit.lin("#fff0d6"))
    sun = bpy.data.objects.new("Sun", sd); sun.rotation_euler = (math.radians(48), 0, math.radians(-35))
    scene.collection.objects.link(sun)
    cd = bpy.data.cameras.new("cam"); cd.type = 'ORTHO'
    cam = bpy.data.objects.new("cam", cd); scene.collection.objects.link(cam); scene.camera = cam
    el = math.radians(38)
    w, h = STEP * len(models), ROWGAP * math.sin(el) + 3.7
    cam.location = Vector((0, -ROWGAP / 2, .75)) + Vector((0, -math.cos(el) * 60, math.sin(el) * 60))
    cam.rotation_euler = (math.pi / 2 - el, 0, 0)
    scene.render.resolution_x, scene.render.resolution_y = 1500, int(1500 * h / w)
    cd.ortho_scale = max(w, h)
    scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'AgX'; scene.view_settings.look = 'AgX - Punchy'
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def main(out, ids=ROW):
    from PIL import Image
    assets = build.load_assets()
    models = []
    for aid in ids:
        bm, socks = build.build_variant(assets[aid], 0, "summer")
        models.append((build.filtered(bm, 5), socks, assets[aid].get("effects", {})))
    with tempfile.TemporaryDirectory() as d:
        ims = []
        for night in (False, True):
            f = os.path.join(d, f"{int(night)}.png")
            shot(models, night, f)
            ims.append(Image.open(f).convert("RGB"))
        page = Image.new("RGB", (ims[0].width, sum(i.height for i in ims)))
        page.paste(ims[0], (0, 0)); page.paste(ims[1], (0, ims[0].height))
        page.save(out, quality=88)
    if os.path.isdir(build.SHARED_REVIEW):
        shutil.copy(out, os.path.join(build.SHARED_REVIEW, os.path.basename(out)))
    print("wrote", out)


if __name__ == "__main__":
    default = os.path.join(build.ROOT, "art", "reference", "extra", "smithy-family.jpg")
    main(sys.argv[1] if len(sys.argv) > 1 else default, sys.argv[2:] or ROW)
