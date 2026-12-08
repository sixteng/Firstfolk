"""Build the style test scene, render previews and export glTF.

usage: python scene.py OUTDIR SEASON MODE [MODE...]
  SEASON: summer | autumn | winter
  MODE:   overview | close | night | export | blend
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(__file__))
import bpy, bmesh
from mathutils import Vector, noise
import kit
from kit import C, mix, mul, smooth, Piece

OUT, SEASON, MODES = sys.argv[1], sys.argv[2], sys.argv[3:]
os.makedirs(OUT, exist_ok=True)
random.seed(7)

# ---------------------------------------------------------------- reset
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def material(name, emission=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    ca = nt.nodes.new("ShaderNodeVertexColor")
    ca.layer_name = "Col"
    nt.links.new(ca.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = .85
    if kit.WEATHER["amount"] > 0:
        geo = nt.nodes.new("ShaderNodeNewGeometry")
        nz = nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 18.0; nz.inputs["Detail"].default_value = 4.0
        nt.links.new(geo.outputs["Position"], nz.inputs["Vector"])
        mr = nt.nodes.new("ShaderNodeMapRange")
        mr.inputs["To Min"].default_value = 1 - .16 * kit.WEATHER["amount"]; mr.inputs["To Max"].default_value = 1 + .06 * kit.WEATHER["amount"]
        nt.links.new(nz.outputs["Fac"], mr.inputs["Value"])
        mx = nt.nodes.new("ShaderNodeMix"); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'
        mx.inputs["Factor"].default_value = 1.0
        nt.links.new(ca.outputs["Color"], mx.inputs[6]); nt.links.new(mr.outputs["Result"], mx.inputs[7])
        nt.links.new(mx.outputs[2], bsdf.inputs["Base Color"])
        bump = nt.nodes.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = .12 * kit.WEATHER["amount"]
        nz2 = nt.nodes.new("ShaderNodeTexNoise"); nz2.inputs["Scale"].default_value = 45.0
        nt.links.new(geo.outputs["Position"], nz2.inputs["Vector"])
        nt.links.new(nz2.outputs["Fac"], bump.inputs["Height"]); nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*kit.lin("#ffb35c"), 1)
        bsdf.inputs["Emission Strength"].default_value = emission
    return m

MAT = material("Palette")
MAT_GLOW = material("WindowGlow", emission=6.0 if "night" in MODES else 0.0)
MAT_WATER = material("Water")
MAT_WATER.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = .15

def to_object(piece, mat=MAT, loc=(0, 0, 0), rot_z=0.0, collection=None):
    me = bpy.data.meshes.new(piece.name)
    piece.finish().to_mesh(me)
    me.materials.append(mat)
    ob = bpy.data.objects.new(piece.name, me)
    ob.location = loc
    ob.rotation_euler[2] = rot_z
    (collection or scene.collection).objects.link(ob)
    return ob

def instance(src, name, loc, rot_z=0.0):
    ob = bpy.data.objects.new(name, src.data)
    ob.location = loc
    ob.rotation_euler[2] = rot_z
    scene.collection.objects.link(ob)
    return ob

# ================================================================ terrain + wear
SIZE, RES = 36.0, 110
HUT = Vector((-6.5, 4.0))
DEPOT = Vector((6.0, -3.5))
POND = Vector((11.0, 9.0))
FOREST = Vector((-12.0, 10.0))

# worn paths: polylines with traffic weight (trunk = heavy)
PATHS = [
    ([(-6.9, 2.4), (-5.5, 0.6), (-3, -.8), (0, -1.6), (3, -2.4), (5.2, -2.2)], 1.0, .75),   # hut -> depot trunk
    ([(7.5, -4.8), (10, -7), (13, -9.5), (18, -11)], .95, .8),                         # depot -> off map
    ([(5.5, -1.2), (6.5, 2), (8.5, 5.5), (10.5, 7.2)], .55, .55),                      # depot -> pond
    ([(-7.5, 5.5), (-9.5, 7.5), (-11, 9.5), (-13, 12)], .45, .5),                       # hut -> forest
    ([(-3, -.8), (-4, -4), (-6, -8), (-8, -12), (-10, -18)], .3, .45),                  # faint side track
]

def seg_dist(p, a, b):
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared))
    return (p - (a + ab * t)).length

def wear_at(x, y):
    p = Vector((x, y))
    w = 0.0
    wob = noise.noise(Vector((x * .6, y * .6, 3.3))) * .3 + noise.noise(Vector((x * 2.7, y * 2.7, 8.8))) * .18 * kit.WEATHER["amount"]
    for pts, weight, width in PATHS:
        pts = [Vector(q) for q in pts]
        d = min(seg_dist(p, pts[i], pts[i + 1]) for i in range(len(pts) - 1)) + wob
        w = max(w, weight * smooth(width * 1.6, width * .2, d))
    return w

def height_at(x, y):
    p = Vector((x * .07, y * .07, 0))
    h = noise.noise(p) * 1.9 + noise.noise(p * 2.3 + Vector((5, 1, 0))) * .45
    h += smooth(10, 18, Vector((x, y)).length) * .9 * (noise.noise(p * .5 + Vector((9, 9, 0))) + .6)  # rim hills
    for site, r in ((HUT, 3.2), (DEPOT, 3.6)):
        t = smooth(r + 2.5, r, (Vector((x, y)) - site).length)
        h = h * (1 - t) + .15 * t
    tp = smooth(4.5, 1.5, (Vector((x, y)) - POND).length)
    h = h * (1 - tp) - .7 * tp
    h -= wear_at(x, y) * .06
    return h

def is_wet(x, y):  # low ground + heavy wear -> mud (season dependent)
    return smooth(.1, -.25, height_at(x, y))

def terrain_colour(x, y, n):
    w = wear_at(x, y)
    v = noise.noise(Vector((x * .35, y * .35, 1.7)))
    v2 = noise.noise(Vector((x * 1.3, y * 1.3, 8.1)))
    if SEASON == "autumn":
        g = mix(mix(C["grass_dark"], C["meadow_yellow"], .5 + .5 * v), C["au"], .12 + .1 * v2)
    else:
        g = mix(C["grass_dark"], C["grass_light"], .5 + .5 * v + .15 * v2)
        g = mix(g, C["meadow_yellow"], smooth(.55, .8, v2) * .5)
    # steep slopes a bit darker/earthier
    g = mix(g, C["dirt"], smooth(.85, .7, n.z) * .5)
    c = mix(g, C["trodden"], smooth(.08, .35, w))
    c = mix(c, C["dirt"], smooth(.35, .65, w))
    wet = is_wet(x, y) * (1.3 if SEASON != "summer" else .9)
    c = mix(c, C["mud"], smooth(.6, .9, w) * min(1, wet))
    c = mix(c, C["dirt_dark"], smooth(.75, 1.0, w) * .4)
    pd = (Vector((x, y)) - POND).length
    c = mix(c, C["sand"], smooth(4.6, 3.6, pd) * .8)
    a = kit.WEATHER["amount"]
    f1 = noise.noise(Vector((x * 3.1, y * 3.1, 4.4)))
    f2 = noise.noise(Vector((x * 7.3, y * 7.3, 2.2)))
    c = mul(c, 1 + a * (.08 * f1 + .05 * f2))
    # darker clumps of tall grass, and bare scuffs at path edges
    c = mix(c, C["grass_dark"], a * smooth(.35, .7, f1) * (1 - smooth(.05, .3, w)) * .45)
    c = mix(c, C["dirt"], a * smooth(.3, .6, f2) * smooth(.05, .2, w) * (1 - smooth(.3, .5, w)) * .6)
    if SEASON == "winter":
        snow = mix(C["snow_shadow"], C["snow"], max(0, n.z) ** 4)
        c2 = mix(snow, C["slush"], smooth(.2, .7, w))
        c = mix(c, c2, .92)
    return c

def build_terrain():
    p = Piece("terrain")
    bm = p.bm
    step = SIZE / RES
    grid = []
    for j in range(RES + 1):
        row = []
        for i in range(RES + 1):
            x, y = -SIZE / 2 + i * step, -SIZE / 2 + j * step
            row.append(bm.verts.new((x, y, height_at(x, y))))
        grid.append(row)
    faces = []
    for j in range(RES):
        for i in range(RES):
            faces.append(bm.faces.new((grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i])))
    bm.normal_update()
    for f in faces:
        f.smooth = True
        for l in f.loops:
            co = l.vert.co
            l[p.col] = (*terrain_colour(co.x, co.y, l.vert.normal), 1.0)
    # diorama base: skirt down to a slab
    edge = ([grid[0][i] for i in range(RES + 1)] + [grid[j][RES] for j in range(1, RES + 1)] +
            [grid[RES][i] for i in range(RES - 1, -1, -1)] + [grid[j][0] for j in range(RES - 1, 0, -1)])
    low = [bm.verts.new((v.co.x, v.co.y, -2.2)) for v in edge]
    n = len(edge)
    for k in range(n):
        f = bm.faces.new((edge[k], low[k], low[(k + 1) % n], edge[(k + 1) % n]))
        for l in f.loops:
            z = l.vert.co.z
            l[p.col] = (*mix(C["dirt_dark"], C["dirt"], smooth(-2.2, .5, z)), 1.0)
    bm.faces.new(low[::-1])
    return to_object(p)

terrain = build_terrain()

# water
wp = Piece("water")
wp.cyl(4.2, 4.2, .05, loc=(POND.x, POND.y, -.32), seg=28,
       colour=lambda co, n: C["snow_shadow"] if SEASON == "winter" else C["water"], smooth_shade=True)
to_object(wp, MAT_WATER)

def ground(x, y):
    return height_at(x, y)

# ================================================================ pieces
wnd_hut, wnd_depot = Piece("hut_windows"), Piece("depot_windows")
hut = Piece("woodcutter_hut")
kit.woodcutter_hut(hut, wnd_hut, season=SEASON)
depot = Piece("depot")
kit.depot(depot, wnd_depot, season=SEASON)
hut_ob = to_object(hut, loc=(HUT.x, HUT.y, ground(HUT.x, HUT.y) - .05), rot_z=.12)
to_object(wnd_hut, MAT_GLOW, loc=hut_ob.location, rot_z=.12)
dep_ob = to_object(depot, loc=(DEPOT.x, DEPOT.y, ground(DEPOT.x, DEPOT.y) - .05), rot_z=-.08)
to_object(wnd_depot, MAT_GLOW, loc=dep_ob.location, rot_z=-.08)

# doorstep pile at the hut (logs waiting for pickup) -- the signature visual
pile = Piece("doorstep_logs")
kit.log_pile(pile, 0, 0, yaw=.2, rows=(5, 4, 3, 2))
to_object(pile, loc=(HUT.x - .2, HUT.y - 2.4, ground(HUT.x - .2, HUT.y - 2.4)), rot_z=.1)

# trees: one mesh per variant, instanced
tree_src = []
for k in range(4):
    t = Piece(f"tree_leafy_{k}")
    kit.tree_leafy(t, s=random.uniform(.9, 1.25), seed=k, season=SEASON)
    tree_src.append(to_object(t))
for k in range(2):
    t = Piece(f"tree_pine_{k}")
    kit.tree_pine(t, s=random.uniform(1.0, 1.3), seed=k, season=SEASON)
    tree_src.append(to_object(t))
for ob in tree_src:
    ob.location = (0, 0, -50)  # sources parked below
rock_src = []
for k in range(3):
    r = Piece(f"rock_{k}")
    kit.rock(r, 0, 0, s=random.uniform(.6, 1.1), seed=k, snow=SEASON == "winter")
    rock_src.append(to_object(r, loc=(0, 0, -50)))
st = Piece("stump")
kit.stump(st, 0, 0)
stump_src = to_object(st, loc=(0, 0, -50))

def free(x, y, extra=0.0):
    v = Vector((x, y))
    if abs(x) > SIZE / 2 - 1 or abs(y) > SIZE / 2 - 1:
        return False
    if (v - HUT).length < 3.6 + extra or (v - DEPOT).length < 4.2 + extra or (v - POND).length < 5:
        return False
    return wear_at(x, y) < .08

placed = 0
rnd = random.Random(3)
tries = 0
while placed < 95 and tries < 6000:
    tries += 1
    x, y = rnd.uniform(-17, 17), rnd.uniform(-17, 17)
    dens = smooth(13, 3, (Vector((x, y)) - FOREST).length) + .12 + smooth(12, 17, Vector((x, y)).length) * .35
    if rnd.random() > dens or not free(x, y):
        continue
    near_hut = (Vector((x, y)) - HUT).length < 6.5
    if near_hut and rnd.random() < .5:
        instance(stump_src, "stump", (x, y, ground(x, y) - .02))
        continue
    pine = (y > 6 and rnd.random() < .55) or rnd.random() < .15
    src = tree_src[4 + rnd.randrange(2)] if pine else tree_src[rnd.randrange(4)]
    instance(src, "tree", (x, y, ground(x, y) - .05), rnd.uniform(0, 6.28))
    placed += 1
peb = Piece("pebbles")
for k in range(9):
    kit.rock(peb, random.uniform(-.6, .6), random.uniform(-.6, .6), s=random.uniform(.08, .16), seed=40 + k,
             snow=SEASON == "winter")
peb_src = to_object(peb, loc=(0, 0, -50))
tuft = Piece("grass_tuft")
tc = C["snow_shadow"] if SEASON == "winter" else (C["meadow_yellow"] if SEASON == "autumn" else C["grass_dark"])
for k in range(7):
    a = k * 0.9
    tuft.cyl(.05, .0, random.uniform(.25, .4), loc=(math.cos(a) * .12, math.sin(a) * .12, .14),
             rot=(math.cos(a) * .35, math.sin(a) * .35, 0), seg=4,
             colour=lambda co, n: mix(mul(tc, .75), mix(tc, C["grass_light"], .4), co.z * 2.5), smooth_shade=False)
tuft_src = to_object(tuft, loc=(0, 0, -50))
if kit.WEATHER["amount"] > 0:
    for k in range(90):  # pebbles kicked to the edges of worn paths
        for _ in range(300):
            x, y = rnd.uniform(-17, 17), rnd.uniform(-17, 17)
            w = wear_at(x, y)
            if .15 < w < .55:
                instance(peb_src, "pebbles", (x, y, ground(x, y) - .03), rnd.uniform(0, 6.28)); break
    for k in range(260):
        for _ in range(100):
            x, y = rnd.uniform(-17.5, 17.5), rnd.uniform(-17.5, 17.5)
            if wear_at(x, y) < .2 and (Vector((x, y)) - HUT).length > 2.5 and (Vector((x, y)) - DEPOT).length > 3 \
                    and (Vector((x, y)) - POND).length > 4.4:
                ob = instance(tuft_src, "tuft", (x, y, ground(x, y) - .03), rnd.uniform(0, 6.28))
                sc = rnd.uniform(.7, 1.4); ob.scale = (sc, sc, sc); break
bush_src = []
for k in range(3):
    b = Piece(f"bush_{k}"); kit.bush(b, 0, 0, s=random.uniform(.8, 1.2), seed=k, season=SEASON)
    bush_src.append(to_object(b, loc=(0, 0, -50)))
fl_src = []
for k in range(4):
    f = Piece(f"flowers_{k}"); kit.flowers(f, 0, 0, seed=k)
    fl_src.append(to_object(f, loc=(0, 0, -50)))
for k in range(40):
    for _ in range(200):
        x, y = rnd.uniform(-17, 17), rnd.uniform(-17, 17)
        if free(x, y, -1.0):
            instance(bush_src[k % 3], "bush", (x, y, ground(x, y) - .05), rnd.uniform(0, 6.28))
            break
if SEASON != "winter":
    for k in range(60):
        for _ in range(200):
            x, y = rnd.uniform(-17, 17), rnd.uniform(-17, 17)
            if free(x, y, -1.5):
                instance(fl_src[k % 4], "flowers", (x, y, ground(x, y) - .02), rnd.uniform(0, 6.28))
                break
for k in range(14):
    for _ in range(200):
        x, y = rnd.uniform(-17, 17), rnd.uniform(-17, 17)
        if free(x, y) and (x > 8 or y < -8):
            instance(rock_src[k % 3], "rock", (x, y, ground(x, y) - .1), rnd.uniform(0, 6.28))
            break

# settlers along the trunk path
TUNICS = [C["shirt"], C["tunic_green"], mix(C["shirt"], C["p_blue"], .25)]
def place_settler(name, pose, carry, x, y, yaw, step=0.0, tunic=C["shirt"]):
    s = Piece(name)
    kit.settler(s, pose=pose, carry=carry, tunic=tunic, step=step)
    return to_object(s, loc=(x, y, ground(x, y) - .02), rot_z=yaw)

def heading(a, b):  # yaw so local -Y faces from a to b
    d = Vector(b) - Vector(a)
    return math.atan2(d.y, d.x) + math.pi / 2

trunk = [Vector(q) for q in PATHS[0][0]]
crew = [(.15, "carry", "log"), (.38, "carry", "log"), (.62, "carry", "sack"), (.85, "carry", "planks")]
for idx, (t, pose, carry) in enumerate(crew):
    k = min(int(t * (len(trunk) - 1)), len(trunk) - 2)
    a, b = trunk[k], trunk[k + 1]
    fr = t * (len(trunk) - 1) - k
    pos = a.lerp(b, fr) + Vector((0, .25 if idx % 2 else -.2))
    toward = (b, a)[idx % 2 == 1 and carry == "sack"]
    yaw = heading(a, b) if carry in ("log", "planks") else heading(b, a)
    place_settler(f"carrier_{idx}", pose, carry, pos.x, pos.y, yaw, step=(.6 if idx % 2 else -.6),
                  tunic=TUNICS[idx % 3])
# woodcutter chopping
place_settler("woodcutter", "chop", None, HUT.x - 1.55 + .0, HUT.y - 2.15, -.4, tunic=C["tunic_green"])
# depot worker, carrier on the off-map route
place_settler("depot_worker", "carry", "stone", DEPOT.x - 1.2, DEPOT.y - 2.0, .6)
place_settler("long_haul", "carry", "sack", 10.3, -7.2, heading((13, -9.5), (10, -7)), step=.6)
place_settler("forest_walker", "shoulder", None, -9.8, 7.9, heading((-7.5, 5.5), (-11, 9.5)), step=-.6)

# ================================================================ lights, world, colour management
def setup_light(night=False):
    world = bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    sun_d = bpy.data.lights.new("Sun", "SUN")
    sun = bpy.data.objects.new("Sun", sun_d)
    scene.collection.objects.link(sun)
    if night:
        bg.inputs[0].default_value = (*kit.lin("#2b3f66"), 1)
        bg.inputs[1].default_value = .7
        sun_d.color = kit.lin("#9fb6e6")
        sun_d.energy = .9
        sun.rotation_euler = (math.radians(50), 0, math.radians(-150))
        for ob in (hut_ob, dep_ob):
            for off in ((.2, 0, 1.0), (-.6, -.2, 1.0)):
                ld = bpy.data.lights.new("lamp", "POINT")
                ld.energy = 60
                ld.color = kit.lin("#ffb35c")
                ld.shadow_soft_size = .3
                lo = bpy.data.objects.new("lamp", ld)
                lo.location = ob.matrix_world @ Vector(off)
                scene.collection.objects.link(lo)
        # a carrier's lantern glow on the trunk path
        ld = bpy.data.lights.new("lantern", "POINT"); ld.energy = 25; ld.color = kit.lin("#ffb35c")
        lo = bpy.data.objects.new("lantern", ld); lo.location = (0, -1.5, ground(0, -1.5) + .9)
        scene.collection.objects.link(lo)
    else:
        bg.inputs[0].default_value = (*kit.lin("#bcd6ee"), 1)
        bg.inputs[1].default_value = .85 if SEASON != "winter" else 1.0
        sun_d.color = kit.lin("#fff0d6") if SEASON != "autumn" else kit.lin("#ffe0b8")
        sun_d.energy = 4.2
        sun_d.angle = math.radians(4)
        sun.rotation_euler = (math.radians(48), 0, math.radians(-35))

def setup_render(w=1600, h=900, samples=64):
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = w, h
    scene.render.film_transparent = False
    try:
        scene.view_settings.view_transform = 'AgX'
        scene.view_settings.look = 'AgX - Punchy'
    except Exception as e:
        print("colour mgmt:", e)
    scene.view_settings.exposure = -0.35 if SEASON == "winter" else 0.15

def camera(name, ortho=True, pitch=48, target=(0, 0, 0), dist=40, scale=26, lens=50, yaw=0.0):
    cd = bpy.data.cameras.new(name)
    cam = bpy.data.objects.new(name, cd)
    scene.collection.objects.link(cam)
    el = math.radians(pitch)
    tgt = Vector(target)
    d = Vector((math.sin(yaw) * math.cos(el), -math.cos(yaw) * math.cos(el), math.sin(el)))
    cam.location = tgt + d * dist
    cam.rotation_euler = (math.pi / 2 - el, 0, yaw)
    if ortho:
        cd.type = 'ORTHO'
        cd.ortho_scale = scale
    else:
        cd.lens = lens
    cd.clip_end = 500
    scene.camera = cam
    return cam

def render(path):
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("wrote", path)

def export(path, objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True)

# ================================================================ modes
night = "night" in MODES
setup_light(night)
setup_render()
if "overview" in MODES or night:
    camera("overview", ortho=True, pitch=45, target=(0, 0, 0), scale=30)
    render(os.path.join(OUT, f"overview_{'night' if night else SEASON}.png"))
if "close" in MODES:
    tgt = (HUT.x + .8, HUT.y - 2.6, ground(HUT.x, HUT.y) + .6)
    cam = camera("close", ortho=False, pitch=20, target=tgt, dist=9.5, lens=42, yaw=-.35)
    cam.data.dof.use_dof = True
    cam.data.dof.focus_distance = 9.5
    cam.data.dof.aperture_fstop = 1.2
    render(os.path.join(OUT, f"close_{SEASON}.png"))
if "blend" in MODES:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, f"scene_{SEASON}.blend"))
if "export" in MODES:
    keep = [o for o in scene.objects if o.type == 'MESH']
    export(os.path.join(OUT, f"scene_{SEASON}.glb"), keep)
    for name in ("woodcutter_hut", "depot", "doorstep_logs", "carrier_0", "carrier_2", "woodcutter",
                 "tree_leafy_0", "tree_pine_0", "rock_0"):
        ob = scene.objects.get(name)
        if ob:
            export(os.path.join(OUT, "pieces", f"{name}_{SEASON}.glb"), [ob])
