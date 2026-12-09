"""Demo picture for the terrace foundation: a woodcutter on a slope falling to the front, on a
stepped terrace four courses deep (cap + courses, each lower course 4% wider), with the steps down
from its door. Lays the pieces out the way the renderer does (entities.ts stand(), footing.ts
terrace()).

usage:
  python art/tools/foundation_demo.py [OUT.jpg]
  default OUT = art/reference/extra/foundation-demo.jpg (also copied to /mnt/project-files/art/review/)
"""
import sys, os, math, shutil
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy, bmesh
from mathutils import Vector, Matrix
import build, kit
from kit import C, Piece, mix

H = 0.15            # course height, world units
TREAD = 0.13        # step depth, world units
BATTER = 0.04
FOOTPRINT_SHARE = 0.8


def main(out, samples=64):
    assets = build.load_assets()
    bm, socks = build.build_variant(assets["woodcutter"], 0, "summer")
    b = build.filtered(bm, 5); bm.free(); bm = b
    xs = [v.co for v in bm.verts]
    hx = max(-min(c.x for c in xs), max(c.x for c in xs)) * FOOTPRINT_SHARE
    hy = max(-min(c.y for c in xs), max(c.y for c in xs)) * FOOTPRINT_SHARE
    depth = 4 * H - 0.06                    # four courses with the sink
    base = depth
    slope = depth / (2 * hy)                # ground falls to the front (-y)
    ground = lambda y: base - (hy - y) * slope

    def piece(aid, v):
        b, _ = build.build_variant(assets[aid], v, "summer")
        return b
    items = [(bm, Matrix.Translation((0, 0, base)))]
    n = math.ceil((depth + 0.06) / H)
    for k in range(n):
        s = 1 + BATTER * k
        aid, v = ("foundation-cap", 0) if k == 0 else ("foundation-course", (k * 7) % 4)
        M = Matrix.Translation((0, 0, base - (k + 1) * H)) @ Matrix.Diagonal((2 * hx * s, 2 * hy * s, 1, 1))
        items.append((piece(aid, v), M))
    door = socks["socket_door"][0]
    for k in range(12):
        y0 = -(hy * (1 + BATTER)) - k * TREAD
        top = base - (k + 1) * H
        g = ground(y0 - TREAD / 2)
        if top <= g + H * 0.3:
            break
        z = top - H
        while z + H > g - 0.06:
            items.append((piece("foundation-steps", k % 2), Matrix.Translation((door.x, y0, z))))
            z -= H
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    mat = build.sheet_material()
    for i, (b, M) in enumerate(items):
        ob = build.to_object(b, f"p{i}")
        ob.data.materials.append(mat)
        ob.matrix_world = M
    g = Piece("ground")
    bmesh.ops.create_grid(g.bm, x_segments=2, y_segments=2, size=1, matrix=Matrix.Diagonal((6, 6, 1, 1)))
    for v in g.bm.verts:
        v.co.z = ground(v.co.y)
    for f in g.bm.faces:
        for l in f.loops:
            l[g.col] = (*mix(C["grass"], C["dirt"], .15), 1)
    gob = build.to_object(g.bm, "ground"); gob.data.materials.append(mat)
    world = bpy.data.worlds.new("W"); scene.world = world; world.use_nodes = True
    bg = world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (*kit.lin("#bcd6ee"), 1); bg.inputs[1].default_value = .85
    sd = bpy.data.lights.new("Sun", "SUN"); sd.energy = 4.2; sd.angle = math.radians(4); sd.color = kit.lin("#fff0d6")
    sun = bpy.data.objects.new("Sun", sd); sun.rotation_euler = (math.radians(48), 0, math.radians(-35))
    scene.collection.objects.link(sun)
    cd = bpy.data.cameras.new("cam"); cd.type = 'ORTHO'
    el, az = math.radians(40), math.radians(-28)
    cam = bpy.data.objects.new("cam", cd); scene.collection.objects.link(cam); scene.camera = cam
    centre = Vector((0, -0.3, 0.6))
    d = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
    cam.location = centre + d * 60
    cam.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    vis_w, vis_h = 3.8, 3.0
    scene.render.resolution_x, scene.render.resolution_y = 1600, int(1600 * vis_h / vis_w)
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
    main(sys.argv[1] if len(sys.argv) > 1 else os.path.join(build.ROOT, "art", "reference", "extra", "foundation-demo.jpg"))
