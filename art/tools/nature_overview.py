"""Overview sheet for staged nature assets: one row per id (growth or depletion stage), one column per variant.

usage:
  python art/tools/nature_overview.py OUT.jpg SEASON ID [ID ...]
  e.g. python art/tools/nature_overview.py art/review/tree-leafy.jpg summer tree-leafy-0 tree-leafy-1 tree-leafy-2 tree-leafy-3

Rows go back to front in the order given (first id at the back). Same lighting as build.py's review sheets.
"""
import sys, os, math
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy, bmesh
from mathutils import Vector, Matrix
import build, kit
from kit import C, Piece


def main(out, season, ids, samples=48):
    assets = build.load_assets()
    rows = []
    for aid in ids:
        meta = assets[aid]
        s = season if meta.get("seasons") else "summer"
        rows.append([build.build_variant(meta, v, s)[0] for v in range(meta.get("variants", 1))])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    mat = build.sheet_material()
    st = [build.stats(b) for row in rows for b in row]
    span = max(max(s["hi"].x - s["lo"].x, s["hi"].y - s["lo"].y) for s in st)
    tall = max(s["hi"].z for s in st)
    gap, rgap = span * 1.1, max(span * 1.1, tall * .8)
    ncol = max(len(r) for r in rows)
    for ri, row in enumerate(rows):
        for ci, b in enumerate(row):
            ob = build.to_object(b, f"r{ri}c{ci}")
            ob.data.materials.append(mat)
            ob.location = ((ci - (ncol - 1) / 2) * gap, (len(rows) - 1 - ri) * rgap, 0)
    depth = (len(rows) - 1) * rgap
    g = Piece("ground")
    bmesh.ops.create_grid(g.bm, x_segments=2, y_segments=2, size=1,
                          matrix=Matrix.Diagonal((ncol * gap, depth + 4 * span, 1, 1)))
    ground = C["snow_shadow"] if season == "winter" else C["grass"]
    for f in g.bm.faces:
        for l in f.loops:
            l[g.col] = (*ground, 1)
    gob = build.to_object(g.bm, "ground"); gob.data.materials.append(mat)
    gob.location = (0, depth / 2, -0.002)
    world = bpy.data.worlds.new("W"); scene.world = world; world.use_nodes = True
    bg = world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (*kit.lin("#bcd6ee"), 1); bg.inputs[1].default_value = .85
    sd = bpy.data.lights.new("Sun", "SUN"); sd.energy = 4.2; sd.angle = math.radians(4); sd.color = kit.lin("#fff0d6")
    sun = bpy.data.objects.new("Sun", sd); sun.rotation_euler = (math.radians(48), 0, math.radians(-35))
    scene.collection.objects.link(sun)
    cd = bpy.data.cameras.new("cam"); cd.type = 'ORTHO'
    el = math.radians(42)
    cam = bpy.data.objects.new("cam", cd); scene.collection.objects.link(cam); scene.camera = cam
    vis_h = (depth + span) * math.sin(el) + tall * math.cos(el) + span * .3
    vis_w = ncol * gap
    cam.location = Vector((0, depth / 2, tall * .45)) + Vector((0, -math.cos(el) * 60, math.sin(el) * 60))
    cam.rotation_euler = (math.pi / 2 - el, 0, 0)
    rx = min(2400, 340 * ncol)
    scene.render.resolution_x, scene.render.resolution_y = rx, int(rx * vis_h / vis_w)
    cd.ortho_scale = max(vis_w, vis_h)
    scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'AgX'; scene.view_settings.look = 'AgX - Punchy'
    scene.view_settings.exposure = .15
    scene.render.image_settings.file_format = 'JPEG'; scene.render.image_settings.quality = 88
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    scene.render.filepath = os.path.abspath(out)
    bpy.ops.render.render(write_still=True)
    print("wrote", out)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3:])
