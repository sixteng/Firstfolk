"""Render the woodcutter's hut at each construction stage, side by side.

usage: python stages.py OUTDIR
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(__file__))
import bpy
from mathutils import Vector, noise
import kit
from kit import C, mix, mul, smooth, Piece

OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def material(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    ca = nt.nodes.new("ShaderNodeVertexColor"); ca.layer_name = "Col"
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    nz = nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 18.0; nz.inputs["Detail"].default_value = 4.0
    nt.links.new(geo.outputs["Position"], nz.inputs["Vector"])
    mr = nt.nodes.new("ShaderNodeMapRange"); mr.inputs["To Min"].default_value = .84; mr.inputs["To Max"].default_value = 1.06
    nt.links.new(nz.outputs["Fac"], mr.inputs["Value"])
    mx = nt.nodes.new("ShaderNodeMix"); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs["Factor"].default_value = 1
    nt.links.new(ca.outputs["Color"], mx.inputs[6]); nt.links.new(mr.outputs["Result"], mx.inputs[7])
    nt.links.new(mx.outputs[2], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = .85
    return m

MAT = material("Palette")

def to_object(piece, loc=(0, 0, 0)):
    me = bpy.data.meshes.new(piece.name)
    piece.finish().to_mesh(me)
    me.materials.append(MAT)
    ob = bpy.data.objects.new(piece.name, me)
    ob.location = loc
    scene.collection.objects.link(ob)
    return ob

STAGES = [0, 1, 2, 3, 4.45, 5]   # 4.45 = roof half thatched
GAP = 6.2
# ground strip
g = Piece("ground")
bm = g.bm
NX, NY = 120, 50
W, D = GAP * len(STAGES) + 2, 22.0
vs = [[bm.verts.new((-W / 2 + i * W / NX, -D / 2 + j * D / NY, 0)) for i in range(NX + 1)] for j in range(NY + 1)]
for j in range(NY):
    for i in range(NX):
        f = bm.faces.new((vs[j][i], vs[j][i + 1], vs[j + 1][i + 1], vs[j + 1][i]))
        f.smooth = True
        for l in f.loops:
            co = l.vert.co
            v = noise.noise(Vector((co.x * .35, co.y * .35, 1.7)))
            c = mix(C["grass_dark"], C["grass_light"], .5 + .5 * v)
            # trampled earth around each site
            cx = round((co.x + (len(STAGES) - 1) * GAP / 2) / GAP) * GAP - (len(STAGES) - 1) * GAP / 2
            dd = Vector((co.x - cx, co.y + .3)).length + noise.noise(co * 2) * .4
            c = mix(c, C["dirt"], smooth(3.6, 2.2, dd) * .85)
            c = kit.grime(c, co, None, "ground")
            l[g.col] = (*c, 1)
to_object(g)

for k, st in enumerate(STAGES):
    x = (k - (len(STAGES) - 1) / 2) * GAP
    p = Piece(f"hut_stage_{k}")
    p.max_stage = st
    wnd = Piece(f"hut_windows_{k}")
    kit.woodcutter_hut(p, wnd)
    to_object(p, (x, 0, 0))
    to_object(wnd, (x, 0, 0))
    if 0 < st < 5:  # a builder at work
        b = Piece(f"builder_{k}")
        kit.settler(b, pose="chop", tunic=C["shirt"], x=0, y=0, yaw=.6)
        to_object(b, (x - 2.0, -1.9, 0))
    if st < 5:  # a carrier bringing materials
        c = Piece(f"carrier_{k}")
        kit.settler(c, pose="carry", carry="planks" if k % 2 else "stone", tunic=C["tunic_green"], yaw=-.4, step=.6)
        to_object(c, (x + .9, -2.9, 0))

world = bpy.data.worlds.new("W"); scene.world = world; world.use_nodes = True
bg = world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (*kit.lin("#bcd6ee"), 1); bg.inputs[1].default_value = .85
sd = bpy.data.lights.new("Sun", "SUN"); sd.energy = 4.2; sd.angle = math.radians(4); sd.color = kit.lin("#fff0d6")
sun = bpy.data.objects.new("Sun", sd); sun.rotation_euler = (math.radians(48), 0, math.radians(-35)); scene.collection.objects.link(sun)
cd = bpy.data.cameras.new("cam"); cd.type = 'ORTHO'; cd.ortho_scale = GAP * len(STAGES) + .5
cam = bpy.data.objects.new("cam", cd); scene.collection.objects.link(cam); scene.camera = cam
el = math.radians(40)
cam.location = Vector((0, -math.cos(el) * 40, math.sin(el) * 40)) + Vector((0, .3, .6))
cam.rotation_euler = (math.pi / 2 - el, 0, 0)
scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 64; scene.cycles.use_denoising = True
scene.render.resolution_x, scene.render.resolution_y = 2400, 640
scene.view_settings.view_transform = 'AgX'; scene.view_settings.look = 'AgX - Punchy'; scene.view_settings.exposure = .15
scene.render.filepath = os.path.join(OUT, "construction_stages.png")
if "--no-render" not in sys.argv:
    bpy.ops.render.render(write_still=True)
    print("wrote", scene.render.filepath)
# glTF per stage + a .blend for hand polishing
os.makedirs(os.path.join(OUT, "stages"), exist_ok=True)
for k in range(len(STAGES)):
    bpy.ops.object.select_all(action='DESELECT')
    for n in (f"hut_stage_{k}", f"hut_windows_{k}"):
        o = scene.objects[n]; o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "stages", f"woodcutter_hut_stage_{k}.glb"),
                              export_format='GLB', use_selection=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "construction_stages.blend"))
