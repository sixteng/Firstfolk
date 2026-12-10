"""Extension sheet for batch 9 worker Z2 (fire and forge): each parent workshop, variant 0 finished, with
its own extensions placed where the renderer puts them, so they can be checked beside their parent.

Placement follows drawExtensions in packages/renderer/src/three/entities.ts: the k-th extension goes to
socket ext_<k> when the building has one, else to the fallback left and right of the building, a little
back: x = side * (hx + 0.55), back by hz * 0.35 (+ 0.9 per pair), side = +1 for even k, -1 for odd k,
where hx / hz are the model's half footprint (bounds * 0.8, at most 1.6 world units). Here extra-workplace
is k = 0 and better-gear k = 1, the order a player would most likely build them.

usage:
  python art/tools/extensions_z2.py [OUT.jpg] [--night]
  default OUT = art/reference/extra/extensions-z2.jpg (also copied to /mnt/project-files/art/review/)
"""
import sys, os, math, shutil
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy, bmesh
from mathutils import Vector, Matrix
import build, kit
from kit import C, Piece, mix

PARENTS = [
    ("bakery", ["extra-workplace", "better-gear"]),
    ("brewery", ["extra-workplace", "better-gear"]),
    ("charcoal-burner", ["extra-workplace", "better-gear"]),
    ("kiln", ["extra-workplace", "better-gear"]),
    ("smelter", ["extra-workplace", "better-gear"]),
    ("smokehouse", ["extra-workplace"]),
    ("toolsmith", ["extra-workplace", "better-gear"]),
    ("weaponsmith", ["extra-workplace", "better-gear"]),
]
FOOTPRINT_SHARE, MAX_FOOTPRINT = 0.8, 1.6
COLS, DX, DY = 4, 5.0, 4.4


def footprint(bm):
    xs = [v.co.x for v in bm.verts]
    ys = [v.co.y for v in bm.verts]
    hx = max(-min(xs), max(xs)) * FOOTPRINT_SHARE
    hz = max(-min(ys), max(ys)) * FOOTPRINT_SHARE
    return min(hx, MAX_FOOTPRINT), min(hz, MAX_FOOTPRINT)


def ext_spot(k, hx, hz, socks):
    s = socks.get(f"socket_ext_{k}")
    if s:
        return s[0].x, s[0].y, s[1]
    side = 1 if k % 2 == 0 else -1
    return side * (hx + .55), hz * .35 + (k // 2) * .9, 0.0


def main(out, night=False, samples=int(os.environ.get("SAMPLES", 64))):
    assets = build.load_assets()
    items = []   # (bm, x, y, yaw)
    for i, (pid, exts) in enumerate(PARENTS):
        ox, oy = (i % COLS - (COLS - 1) / 2) * DX, (1 - i // COLS) * DY
        bm, socks = build.build_variant(assets[pid], 0, "summer")
        b = build.filtered(bm, 5); bm.free()
        hx, hz = footprint(b)
        items.append((b, ox, oy, 0.0, socks, assets[pid]))
        for k, e in enumerate(exts):
            eid = f"{pid}.{e}"
            if eid not in assets:
                continue
            ebm, esocks = build.build_variant(assets[eid], 0, "summer")
            eb = build.filtered(ebm, 5); ebm.free()
            x, y, yaw = ext_spot(k, hx, hz, socks)
            items.append((eb, ox + x, oy + y, yaw, esocks, assets[eid]))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    mat = build.alive_material() if night else build.sheet_material()
    for i, (bm, x, y, yaw, socks, meta) in enumerate(items):
        ob = build.to_object(bm, f"o{i}")
        ob.data.materials.append(mat)
        ob.location, ob.rotation_euler = (x, y, 0), (0, 0, yaw)
        if night:   # a warm light at every glow socket, as the renderer's light pool would
            for k, (loc, _) in socks.items():
                if k.startswith("socket_glow_"):
                    ld = bpy.data.lights.new(k, "POINT"); ld.energy = 25 * meta.get("effects", {}).get(k[7:], {}).get("radius", 1.0)
                    ld.color = kit.lin("#ff9a40"); ld.shadow_soft_size = .1
                    lo = bpy.data.objects.new(k, ld); lo.location = Vector((x, y, 0)) + loc + Vector((0, 0, .12))
                    scene.collection.objects.link(lo)
    rows = math.ceil(len(PARENTS) / COLS)
    W, D = COLS * DX + 2, rows * DY + 3
    g = Piece("ground")
    bmesh.ops.create_grid(g.bm, x_segments=2, y_segments=2, size=1, matrix=Matrix.Diagonal((W, D, 1, 1)))
    ground = mix(C["grass"], C["dirt"], .12)
    for f in g.bm.faces:
        for l in f.loops:
            l[g.col] = (*ground, 1)
    gob = build.to_object(g.bm, "ground"); gob.data.materials.append(mat)
    gob.location = (0, DY * (2 - rows) / 2 + DY / 2 - .3, -0.002)
    world = bpy.data.worlds.new("W"); scene.world = world; world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (*kit.lin("#3a4a6e" if night else "#bcd6ee"), 1)
    bg.inputs[1].default_value = .7 if night else .85
    sd = bpy.data.lights.new("Sun", "SUN"); sd.energy = 1.4 if night else 4.2; sd.angle = math.radians(4)
    sd.color = kit.lin("#a8bce6" if night else "#fff0d6")
    sun = bpy.data.objects.new("Sun", sd); sun.rotation_euler = (math.radians(48), 0, math.radians(-35))
    scene.collection.objects.link(sun)
    cd = bpy.data.cameras.new("cam"); cd.type = 'ORTHO'
    el = math.radians(45)                               # about the game camera
    cam = bpy.data.objects.new("cam", cd); scene.collection.objects.link(cam); scene.camera = cam
    centre = Vector((0, DY / 2, .6))
    cam.location = centre + Vector((0, -math.cos(el) * 60, math.sin(el) * 60))
    cam.rotation_euler = (math.pi / 2 - el, 0, 0)
    vis_w, vis_h = COLS * DX, rows * DY * math.sin(el) + 2.2
    cd.ortho_scale = max(vis_w, vis_h)
    scene.render.resolution_x = 2400; scene.render.resolution_y = int(2400 * vis_h / vis_w)
    scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'AgX'; scene.view_settings.look = 'AgX - Punchy'
    scene.view_settings.exposure = 0 if night else .15
    scene.render.image_settings.file_format = 'JPEG'; scene.render.image_settings.quality = 88
    os.makedirs(os.path.dirname(out), exist_ok=True)
    scene.render.filepath = out
    bpy.ops.render.render(write_still=True)
    if os.path.isdir(build.SHARED_REVIEW):
        shutil.copy(out, os.path.join(build.SHARED_REVIEW, os.path.basename(out)))
    return out


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    night = "--night" in sys.argv
    default = os.path.join(build.REF_DIR, "extra", "extensions-z2" + ("-night" if night else "") + ".jpg")
    print("wrote", main(args[0] if args else default, night=night))
