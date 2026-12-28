"""Goods overview sheet: every good's carried unit next to a pile built from its META["stack"] rule.

usage:
  python art/tools/goods_overview.py OUT.jpg [--samples N] [--units]
  python art/tools/goods_overview.py --each DIR [--samples N] [--only ID,ID]

These are EXTRA pictures on top of build.py's own art/reference/<id>.jpg. They live in
art/reference/extra/ (see ASSET_SPEC "Reference images"); regenerate them with every change to a good:
  python art/tools/goods_overview.py art/reference/extra/goods-overview.jpg
  python art/tools/goods_overview.py art/reference/extra/goods-units.jpg --units
  python art/tools/goods_overview.py --each art/reference/extra

--units: close-up of the carried units only (no piles), to check the details.
--only:  with --each, just these goods.
--each:  one picture per good, DIR/<id>-pile.jpg: every variant of the unit, the full pile, and a
         settler for scale.

The pile here follows the same rule the renderer uses (see art/tools/parts/goods.py), so this sheet is
also the review of the pile rules. A carrier settler stands in the first cell for scale.
"""
import sys, os, math, random
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy, bmesh
from mathutils import Vector, Matrix
import kit
from kit import C, Piece
import build

COLS = 7


def pile_positions(st, n):
    """World-unit positions (Blender axes: x right, y back, z up) of the first n units of a pile."""
    cols, rows, (sx, sy, sz) = st["cols"], st["rows"], st["step"]
    rng = random.Random(7)
    out, layer = [], 0
    while len(out) < n:
        r = rows - layer if st.get("taper") else rows
        if r <= 0 or (st.get("spread") and layer > 0):
            break
        for ri in range(r):
            for ci in range(cols):
                if len(out) == n:
                    break
                x = (ci - (cols - 1) / 2) * sx
                y = (ri - (r - 1) / 2) * sz
                yaw = 0.0
                if st.get("spread"):
                    x += rng.uniform(-.25, .25) * sx
                    y += rng.uniform(-.25, .25) * sz
                    yaw = rng.uniform(-1.2, 1.2)
                out.append((Vector((x, y, layer * sy)), yaw))
        layer += 1
    return out


def text(label, loc, size, mat):
    cu = bpy.data.curves.new(label, 'FONT')
    cu.body = label
    cu.size = size
    cu.align_x = 'CENTER'
    ob = bpy.data.objects.new("t_" + label, cu)
    ob.location = loc
    cu.extrude = .004
    ob.data.materials.append(mat)
    bpy.context.scene.collection.objects.link(ob)


def render(cells, built, assets, out, units, samples, cols, width, labels=True):
    """cells: list of good ids, or "_carrier" for a scale settler."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    mat = build.sheet_material()
    tmat = bpy.data.materials.new("Text"); tmat.use_nodes = True
    tmat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*C["eye"], 1)
    cw, ch = (.62, .62) if units else (1.25, 1.05)   # cell size in world units
    nrow = math.ceil(len(cells) / cols)

    def put(bm, name, loc, yaw=0.0):
        o = build.to_object(bm.copy(), name); o.data.materials.append(mat)
        o.location, o.rotation_euler = loc, (0, 0, yaw)

    for i, gid in enumerate(cells):
        cx = (i % cols - (cols - 1) / 2) * cw
        cy = (nrow - 1 - i // cols) * ch
        if gid == "_carrier":
            p = Piece("carrier")
            kit.settler(p, pose="carry", carry="sack")
            bm = p.finish()
            bmesh.ops.transform(bm, matrix=Matrix.Diagonal((.5, .5, .5, 1)), verts=bm.verts[:])
            put(bm, "carrier", (cx, cy + .05, 0))
            if labels:
                text("settler, 1 m", (cx, cy - ch * .38, 0.001), ch * .095, tmat)
            continue
        bms, st = built[gid], assets[gid]["stack"]
        if units:
            put(bms[0], gid, (cx, cy, 0))
        else:
            for k, bm in enumerate(bms):   # unit variants stacked front to back on the left
                put(bm, f"{gid}_v{k}", (cx - .36, cy + (k - (len(bms) - 1) / 2) * .3, 0))
            for k, (v, yaw) in enumerate(pile_positions(st, st["max"])):
                put(bms[k % len(bms)], f"{gid}_pile{k}", Vector((cx + .2, cy + .02, 0)) + v, yaw)
        if labels:
            text(assets[gid]['name'] if units else f"{assets[gid]['name']}  ({st['max']})",
                 (cx, cy - ch * .38, 0.001), ch * .095, tmat)
    W, D = cols * cw, nrow * ch
    g = Piece("ground")
    bmesh.ops.create_grid(g.bm, x_segments=2, y_segments=2, size=1, matrix=Matrix.Diagonal((W + 2, D + 2, 1, 1)))
    for f in g.bm.faces:
        for l in f.loops:
            l[g.col] = (*C["grass"], 1)
    gob = build.to_object(g.bm, "ground"); gob.data.materials.append(mat)
    gob.location = (0, (nrow - 1) * ch / 2, -0.002)
    world = bpy.data.worlds.new("W"); scene.world = world; world.use_nodes = True
    bg = world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (*kit.lin("#bcd6ee"), 1); bg.inputs[1].default_value = .85
    sd = bpy.data.lights.new("Sun", "SUN"); sd.energy = 4.2; sd.angle = math.radians(4); sd.color = kit.lin("#fff0d6")
    sun = bpy.data.objects.new("Sun", sd); sun.rotation_euler = (math.radians(48), 0, math.radians(-35))
    scene.collection.objects.link(sun)
    cd = bpy.data.cameras.new("cam"); cd.type = 'ORTHO'
    el = math.radians(45)
    cam = bpy.data.objects.new("cam", cd); scene.collection.objects.link(cam); scene.camera = cam
    centre = Vector((0, (nrow - 1) * ch / 2 - .05, .15))
    cam.location = centre + Vector((0, -math.cos(el) * 40, math.sin(el) * 40))
    cam.rotation_euler = (math.pi / 2 - el, 0, 0)
    vis_w, vis_h = W + .1, D * math.sin(el) + ch * .5
    scene.render.resolution_x = width
    scene.render.resolution_y = int(width * vis_h / vis_w)
    cd.ortho_scale = max(vis_w, vis_h)
    scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'AgX'; scene.view_settings.look = 'AgX - Punchy'
    scene.view_settings.exposure = .15
    scene.render.image_settings.file_format = 'JPEG'; scene.render.image_settings.quality = 88
    scene.render.filepath = out
    bpy.ops.render.render(write_still=True)
    print("wrote", out)


def main(argv):
    samples = int(argv[argv.index("--samples") + 1]) if "--samples" in argv else 64
    assets = build.load_assets()
    goods = sorted(k for k, m in assets.items() if m["kind"] == "good")
    built = {g: [build.build_variant(assets[g], v, "summer")[0] for v in range(assets[g].get("variants", 1))]
             for g in goods}
    if "--each" in argv:
        d = os.path.abspath(argv[argv.index("--each") + 1])
        os.makedirs(d, exist_ok=True)
        only = argv[argv.index("--only") + 1].split(",") if "--only" in argv else goods
        for g in only:
            render(["_carrier", g], built, assets, os.path.join(d, f"{g}-pile.jpg"), False, samples, 2, 1100)
        return
    units = "--units" in argv
    render(["_carrier"] + goods, built, assets, os.path.abspath(argv[0]), units, samples, COLS, 2400)


if __name__ == "__main__":
    main(sys.argv[1:])
