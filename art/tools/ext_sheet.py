"""Check sheet for the extension sockets (batch 9): every workshop from straight above, one tile each,
with the placeholder box (0.75 x 0.65 world units) drawn at ext_0 (red), ext_1 (blue), ext_2 (yellow)
and ext_3 (violet), the seven hexes of the building's yard, and markers on the other sockets
(door/entry white, work green, goods piles brown, fire/smoke orange).

usage:
  python art/tools/ext_sheet.py [--variant N] [--out PATH] [ID ...]
default out: art/reference/extra/ext-sockets.jpg (variant 0)
"""
import sys, os, math, json
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy, bmesh
from mathutils import Vector, Matrix
import build as B
import kit
from kit import C, Piece

EXT_COL = ["#e8403a", "#3a7be8", "#f2d12e", "#a04ee8"]
BOX = (.75, .65, .6)


def mat(name, hexcol, alpha=1.0, emit=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*kit.lin(hexcol), 1)
    b.inputs["Alpha"].default_value = alpha
    if emit:
        b.inputs["Emission Color"].default_value = (*kit.lin(hexcol), 1)
        b.inputs["Emission Strength"].default_value = emit
    return m


def hex_ring(cx, cy, r=1.0, w=.025):
    """Outline of a pointy-top hex (world units, Blender frame) as a thin mesh ring."""
    bm = bmesh.new()
    pts = [(cx + r * math.cos(math.radians(30 + 60 * k)), cy + r * math.sin(math.radians(30 + 60 * k))) for k in range(6)]
    for k in range(6):
        (x0, y0), (x1, y1) = pts[k], pts[(k + 1) % 6]
        L = math.hypot(x1 - x0, y1 - y0)
        res = bmesh.ops.create_cube(bm, size=1)
        bmesh.ops.transform(bm, verts=res["verts"], matrix=Matrix.Translation(((x0 + x1) / 2, (y0 + y1) / 2, .004))
                            @ Matrix.Rotation(math.atan2(y1 - y0, x1 - x0), 4, 'Z') @ Matrix.Diagonal((L, w, .004, 1)))
    return bm


def main(argv):
    variant = int(argv[argv.index("--variant") + 1]) if "--variant" in argv else 0
    out = argv[argv.index("--out") + 1] if "--out" in argv else os.path.join(B.REF_DIR, "extra", "ext-sockets.jpg")
    skip = {argv[argv.index(o) + 1] for o in ("--variant", "--out") if o in argv}
    ids = [a for a in argv if not a.startswith("--") and a not in skip]
    if not ids:
        ids = [b["id"] for b in json.load(open(os.path.join(B.ROOT, "mods", "base", "production.json")))["buildings"]]
    assets = B.load_assets()
    built = []
    for aid in ids:
        meta = assets[aid]
        bm, socks = B.build_variant(meta, min(variant, meta.get("variants", 1) - 1), "summer")
        built.append((aid, B.filtered(bm, 5), socks))

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    pal = B.sheet_material()
    ext_m = [mat(f"ext{k}", c, .55) for k, c in enumerate(EXT_COL)]
    hexm = mat("hex", "#2f3b2a")
    mk = {"door": mat("door", "#ffffff", 1, 2), "work": mat("work", "#30d050", 1, 2),
          "pile": mat("pile", "#8a5a2a", 1, 1), "fire": mat("fire", "#ff8a20", 1, 3)}
    for m in ext_m:
        m.blend_method = 'BLEND' if hasattr(m, "blend_method") else None
    ncol = 7
    step = 5.6
    nrow = math.ceil(len(built) / ncol)
    for i, (aid, bm, socks) in enumerate(built):
        ox, oy = (i % ncol - (ncol - 1) / 2) * step, -(i // ncol - (nrow - 1) / 2) * step
        ob = B.to_object(bm, aid); ob.data.materials.append(pal); ob.location = (ox, oy, 0)
        for (cx, cy) in [(0, 0)] + [(math.sqrt(3) * math.cos(math.radians(60 * k)),
                                      math.sqrt(3) * math.sin(math.radians(60 * k))) for k in range(6)]:
            h = B.to_object(hex_ring(cx, cy), "hex"); h.data.materials.append(hexm); h.location = (ox, oy, 0)
        for k, (loc, yaw) in sorted(socks.items()):
            name = k[len("socket_"):]
            w = Vector((loc.x + ox, loc.y + oy, loc.z))
            if name.startswith("ext_"):
                n = int(name[4:])
                bpy.ops.mesh.primitive_cube_add(size=1, location=(w.x, w.y, BOX[2] / 2))
                c = bpy.context.object; c.scale = (BOX[0], BOX[1], BOX[2]); c.rotation_euler = (0, 0, yaw)
                c.data.materials.append(ext_m[n])
                # a notch on the box front (-y) so the facing shows
                bpy.ops.mesh.primitive_cube_add(size=1, location=(w.x - math.sin(yaw) * 0, w.y - BOX[1] / 2 - .04, BOX[2]))
                f = bpy.context.object; f.scale = (.12, .08, .04); f.data.materials.append(ext_m[n])
                continue
            kind = ("door" if name in ("door", "entry") else "work" if name.startswith("work_") else
                    "pile" if name.startswith(("in_", "out_")) else
                    "fire" if name.startswith(("glow_", "smoke_", "spark_")) else None)
            if kind:
                bpy.ops.mesh.primitive_cylinder_add(radius=.09 if kind != "pile" else .14, depth=.05,
                                                    location=(w.x, w.y, max(w.z, 0) + 1.6))
                bpy.context.object.data.materials.append(mk[kind])
        bpy.ops.object.text_add(location=(ox - 2.4, oy - 2.75, 2.0))
        t = bpy.context.object; t.data.body = aid; t.data.size = .38
        t.data.materials.append(mat("txt" + aid, "#101010"))
    g = Piece("ground")
    bmesh.ops.create_grid(g.bm, x_segments=2, y_segments=2, size=1,
                          matrix=Matrix.Diagonal((ncol * step / 2 + 1, nrow * step / 2 + 1, 1, 1)))
    for f in g.bm.faces:
        for l in f.loops:
            l[g.col] = (*C["grass"], 1)
    gob = B.to_object(g.bm, "ground"); gob.data.materials.append(pal); gob.location = (0, 0, -.002)
    world = bpy.data.worlds.new("W"); scene.world = world; world.use_nodes = True
    bg = world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (*kit.lin("#bcd6ee"), 1); bg.inputs[1].default_value = 1.0
    sd = bpy.data.lights.new("Sun", "SUN"); sd.energy = 3.6; sd.angle = math.radians(8)
    sun = bpy.data.objects.new("Sun", sd); sun.rotation_euler = (math.radians(25), 0, math.radians(-35))
    scene.collection.objects.link(sun)
    cd = bpy.data.cameras.new("cam"); cd.type = 'ORTHO'
    cam = bpy.data.objects.new("cam", cd); scene.collection.objects.link(cam); scene.camera = cam
    cam.location = (0, 0, 40)
    W, H = ncol * step, nrow * step
    cd.ortho_scale = max(W, H)
    scene.render.resolution_x = 2400; scene.render.resolution_y = int(2400 * H / W)
    scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'AgX'
    scene.render.image_settings.file_format = 'JPEG'; scene.render.image_settings.quality = 88
    os.makedirs(os.path.dirname(out), exist_ok=True)
    scene.render.filepath = out
    bpy.ops.render.render(write_still=True)
    print("wrote", out)


if __name__ == "__main__":
    main(sys.argv[1:])
