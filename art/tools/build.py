"""Build game assets: seeded variants -> glTF + assets.json, with checks and review sheets.

usage:
  python art/tools/build.py [ASSET_ID ...] [--out DIR] [--sheet DIR] [--no-export] [--no-render] [--force-render]

  ASSET_ID   ids to build (default: all assets under art/assets/)
  --out      where models and assets.json go (default: mods/base/art)
  --sheet    also render a review sheet per asset into DIR (variants row + construction stages row)
  --no-export  only run the checks (and the sheet)
  --no-render  don't render reference images; an asset whose mesh changed then FAILS as out of date
  --force-render  re-render reference images even when the mesh is unchanged
  --force-export  rewrite the .glb files even when the mesh is unchanged

Reference images: every asset has art/reference/<id>.jpg, rendered from the exact meshes that were
exported. art/reference/index.json records the mesh hash each image shows; when the meshes change the
image is re-rendered (and copied to /mnt/project-files/art/review/ when that folder exists).
art/reference/README.md is a generated gallery of all of them.

Exit code 1 if any asset fails a check. The rules are in art/ASSET_SPEC.md.
"""
import sys, os, glob, json, math, random, hashlib, importlib.util, re
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy, bmesh
from mathutils import Vector, Matrix
import kit
from kit import C, Piece

ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
REF_DIR = os.path.join(ROOT, "art", "reference")
SHARED_REVIEW = "/mnt/project-files/art/review"
ASSETS = os.path.join(ROOT, "art", "assets")
SCALE = 0.5            # kit metres -> world units (1 unit = hex outer radius = 2 m)
STAGES_SHOWN = [0, 1, 2, 3, 4.45, 5]

# Budgets in triangles, and how far a building may reach from its centre (world units).
TRI_BUDGET = {"small": 8000, "medium": 12000, "large": 18000, "settler": 1600, "good": 400,
              "nature": 1500, "terrain": 3000, "prop": 1200,
              "extension": 2500}
REACH = {"small": 1.5, "medium": 2.1, "large": 2.9, "extension": 0.6}
BUILDING_SOCKETS = ("socket_door", "socket_entry")


# ---------------------------------------------------------------- asset context
class Emit:
    """Stand-in for the old separate window piece: whatever is drawn through it glows at night."""
    def __init__(self, p):
        object.__setattr__(self, "p", p)

    def __getattr__(self, k):
        a = getattr(self.p, k)
        if not callable(a):
            return a

        def f(*args, **kw):
            old, self.p.emit = self.p.emit, True
            try:
                return a(*args, **kw)
            finally:
                self.p.emit = old
        return f

    def __setattr__(self, k, v):
        if k not in ("stage", "max_stage"):   # shares the main piece's stage
            setattr(self.p, k, v)


class Fire(Emit):
    """Whatever is drawn through it is live fire (_FIRE = strength) and also glows at night."""
    def __init__(self, p, strength=1.0):
        Emit.__init__(self, p)
        object.__setattr__(self, "strength", strength)

    def __call__(self, strength):
        return Fire(self.p, strength)

    def __getattr__(self, k):
        a = getattr(self.p, k)
        if not callable(a):
            return a

        def f(*args, **kw):
            old = self.p.emit, self.p.fire
            self.p.emit, self.p.fire = True, self.strength
            try:
                return a(*args, **kw)
            finally:
                self.p.emit, self.p.fire = old
        return f


class Ctx:
    def __init__(self, meta, variant, season):
        self.meta, self.variant, self.season = meta, variant, season
        self.seed = int(hashlib.sha1(f"{meta['id']}:{variant}".encode()).hexdigest()[:8], 16)
        self.rng = random.Random(self.seed)
        self.p = Piece(f"{meta['id']}_v{variant}")
        self.p.site = True
        self.wnd = Emit(self.p)
        self.fire = Fire(self.p)    # a.fire.box(...), or a.fire(0.5).box(...) for a dimmer fire
        self.sockets = {}
        self.mirror = False

    def socket(self, name, loc, yaw=0.0):
        """loc in kit metres (Blender: x right, y back, z up); yaw around z, 0 = facing the front (-y)."""
        if not name.startswith("socket_"):
            name = "socket_" + name
        self.sockets[name] = (Vector(loc), yaw)


def load_assets():
    out = {}
    for f in sorted(glob.glob(os.path.join(ASSETS, "**", "*.py"), recursive=True)):
        if os.path.basename(f).startswith("_"):
            continue
        spec = importlib.util.spec_from_file_location("asset_" + os.path.basename(f)[:-3], f)
        m = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(m)
        meta = dict(m.META)
        meta["_src"] = os.path.relpath(f, ROOT)
        meta["_mod"] = m
        out[meta["id"]] = meta
    return out


# ---------------------------------------------------------------- build one variant
def build_variant(meta, v, season):
    ctx = Ctx(meta, v, season)
    r = random.Random(ctx.seed ^ 0x5eed)
    kit.NOISE_OFS = Vector((r.uniform(-50, 50), r.uniform(-50, 50), r.uniform(-50, 50)))
    meta["_mod"].build(ctx)
    kit.NOISE_OFS = Vector((0, 0, 0))
    bm = ctx.p.finish()
    M = Matrix.Diagonal((SCALE * (-1 if ctx.mirror else 1), SCALE, SCALE, 1))
    bmesh.ops.transform(bm, matrix=M, verts=bm.verts[:])
    if ctx.mirror:
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    # canonical element order, so the same asset always exports byte-identical files
    # (bmesh sort keys must be numbers, so sort in Python and pass the rank)
    vr = {v: i for i, v in enumerate(sorted(bm.verts, key=lambda v: (round(v.co.z, 4), round(v.co.y, 4),
                                                                      round(v.co.x, 4))))}
    bm.verts.sort(key=lambda v: vr[v])
    bm.verts.index_update()
    fr = {f: i for i, f in enumerate(sorted(bm.faces, key=lambda f: sorted(v.index for v in f.verts)))}
    bm.faces.sort(key=lambda f: fr[f])
    socks = {}
    for k, (loc, yaw) in ctx.sockets.items():
        loc = Vector((loc.x * (-1 if ctx.mirror else 1), loc.y, loc.z)) * SCALE
        socks[k] = (loc, -yaw if ctx.mirror else yaw)
    return bm, socks


def mesh_hash(results):
    """Hash of everything a picture would show: positions, colours and stage tags of every mesh."""
    h = hashlib.sha1()
    for v, season, bm, socks, s in results:
        h.update(f"{v}:{season}:".encode())
        col = bm.loops.layers.float_color.get("Col")
        S, U = bm.verts.layers.float.get("_STAGE"), bm.verts.layers.float.get("_UNTIL")
        F, M = bm.verts.layers.float.get("_FIRE"), bm.verts.layers.float.get("_MOVE")

        def life(v):   # only when set, so assets without life effects keep their old hashes
            f_, m_ = (v[F] if F else 0.0), (v[M] if M else 0.0)
            return f",{f_:.2f},{m_:.0f}" if f_ or m_ else ""
        rows = sorted(f"{l.vert.co.x:.3f},{l.vert.co.y:.3f},{l.vert.co.z:.3f},{l[col][0]:.2f},{l[col][1]:.2f},"
                      f"{l[col][2]:.2f},{l.vert[S]:.2f},{l.vert[U]:.2f}{life(l.vert)}" for f in bm.faces for l in f.loops)
        h.update(";".join(rows).encode())
        for k_, (loc, yaw) in sorted(socks.items()):
            h.update(f"{k_}{loc.x:.3f}{loc.y:.3f}{loc.z:.3f}{yaw:.3f}".encode())
    return h.hexdigest()[:16]


def write_gallery(index, assets):
    lines = ["# Reference images", "",
             "Generated by `art/tools/build.py`: one picture per asset, always matching the exported meshes.",
             "Buildings: finished variants in the back row, construction stages 0, 1, 2, 3, 4.45 and 5 in front.", ""]
    groups = {}
    for aid in sorted(index):
        kind = assets[aid]["kind"] if aid in assets else "?"
        groups.setdefault(kind, []).append(aid)
    for kind in sorted(groups):
        lines += [f"## {kind}", ""]
        for aid in groups[kind]:
            name = assets.get(aid, {}).get("name", aid)
            lines += [f"### {name} (`{aid}`)", "", f"![{aid}]({aid}.jpg)", ""]
    with open(os.path.join(REF_DIR, "README.md"), "w") as f:
        f.write("\n".join(lines))


def stats(bm):
    L = {k: bm.verts.layers.float.get(k) for k in kit.ATTRS}
    xs = [v.co for v in bm.verts]
    lo = Vector((min(c.x for c in xs), min(c.y for c in xs), min(c.z for c in xs)))
    hi = Vector((max(c.x for c in xs), max(c.y for c in xs), max(c.z for c in xs)))
    stages = sorted({round(v[L["_STAGE"]], 2) for v in bm.verts})
    untils = sorted({round(v[L["_UNTIL"]], 2) for v in bm.verts})
    return {
        "tris": sum(len(f.verts) - 2 for f in bm.faces),
        "verts": len(bm.verts),
        "lo": lo, "hi": hi,
        "reach": max(math.hypot(c.x, c.y) for c in xs),
        "stages": stages, "untils": untils,
        "player": sum(1 for v in bm.verts if v[L["_PLAYER"]] > .5),
        "emit": sum(1 for v in bm.verts if v[L["_EMIT"]] > .5),
        "fire": sum(1 for v in bm.verts if L["_FIRE"] and v[L["_FIRE"]] > 0),
        "moves": sorted({int(round(v[L["_MOVE"]])) for v in bm.verts if L["_MOVE"] and v[L["_MOVE"]] > .5}),
        "never": sum(1 for v in bm.verts if v[L["_UNTIL"]] <= v[L["_STAGE"]]),
        "geo_hash": hashlib.sha1(b"".join(f"{c.x:.3f},{c.y:.3f},{c.z:.3f};".encode() for c in xs[:4000])).hexdigest(),
    }


# ---------------------------------------------------------------- checks
def check(meta, results):
    """results: list of (variant, season, bm, sockets, stats). Returns (errors, warnings)."""
    E, W = [], []
    kind, size = meta["kind"], meta.get("size")
    budget = TRI_BUDGET.get(size or kind, TRI_BUDGET.get(kind))
    src = open(os.path.join(ROOT, meta["_src"])).read()
    if re.search(r"#[0-9a-fA-F]{6}", src) or re.search(r"\blin\(", src):
        E.append("colours must come from the palette (kit.C / palette.json): no hex literals or lin() in asset code")
    n_var = meta.get("variants", 1)
    need = {"building": 4, "nature": 4, "settler": 1, "good": 1, "terrain": 1, "prop": 2}.get(kind, 1)
    if n_var < need:
        E.append(f"{kind} needs at least {need} variants, has {n_var}")
    hashes = {}
    effects = meta.get("effects", {})
    for k, e in effects.items():
        if k.startswith("smoke_") and e.get("kind") not in ("hearth", "soot", "steam"):
            E.append(f"effects {k}: kind must be hearth, soot or steam")
        if k.startswith("hub_") and e.get("motion") not in ("spin", "pump", "windward"):
            E.append(f"effects {k}: motion must be spin, pump or windward")
        if "sway" in e and (e.get("motion") != "windward" or not 0 <= e["sway"] <= .62):
            E.append(f"effects {k}: sway is for windward parts, 0..0.62 radians")
        if k.startswith("hub_") and e.get("windward") and e.get("motion") != "spin":
            E.append(f"effects {k}: only a spin can also be windward")
        if k.startswith("hub_") and e.get("axis", "facing") not in ("facing", "up"):
            E.append(f"effects {k}: axis must be up (or left out for the socket facing)")
        if k.startswith("hub_") and not 0 <= e.get("phase", 0) <= 1:
            E.append(f"effects {k}: phase must be 0..1")
    for v, season, bm, socks, s in results:
        tag = f"v{v}" + (f"/{season}" if season else "")
        if budget and s["tris"] > budget:
            E.append(f"{tag}: {s['tris']} tris over the {size or kind} budget of {budget}")
        if s["lo"].z < -0.06 and not meta.get("attach"):   # attached props hang from their grip origin
            E.append(f"{tag}: geometry {s['lo'].z:.2f} below the ground (origin must sit on the ground)")
        if s["never"]:
            E.append(f"{tag}: {s['never']} verts are never visible (_UNTIL <= _STAGE)")
        hashes.setdefault(season, {}).setdefault(s["geo_hash"], []).append(v)
        if kind == "building":
            if size in REACH and s["reach"] > REACH[size]:
                E.append(f"{tag}: reaches {s['reach']:.2f} units from the centre, {size} allows {REACH[size]}")
            st = [x for x in s["stages"] if x <= 5]
            whole = meta.get("whole")   # appears whole, nobody builds it (raider camps): no stages, site or player colour
            if whole:
                if s["stages"] != [5]:
                    E.append(f"{tag}: a whole building has every part at stage 5, found stages {s['stages']}")
            elif len({int(x) for x in st}) < 4 or max(st) < 5 or min(st) > 1:
                E.append(f"{tag}: construction stages {st} must span 0/1 to 5 with at least 4 whole stages")
            ext = size == "extension"   # a building's add-on prop (<type>.<ext> or ext.<ext>): no door, stock or site
            if not any(u < 99 for u in s["untils"]) and not ext and not whole:
                E.append(f"{tag}: no construction-site parts (_UNTIL < 99): stakes, scaffolding, material piles")
            if s["player"] == 0 and not ext and not whole:
                E.append(f"{tag}: no player-colour parts (banner, sign or trim)")
            if s["emit"] == 0 and not meta.get("no_windows"):
                W.append(f"{tag}: no glowing windows (set no_windows in META if intended)")
            for k in () if ext else BUILDING_SOCKETS:
                if k not in socks:
                    E.append(f"{tag}: missing {k}")
            if not any(k.startswith(("socket_in_", "socket_out_")) for k in socks) and not meta.get("no_stock") and not ext:
                E.append(f"{tag}: needs at least one socket_in_<n> or socket_out_<n> for goods piles")
        # life effects (ASSET_SPEC "Life effects")
        if s["fire"] and not any(k.startswith("socket_glow_") for k in socks):
            E.append(f"{tag}: has _FIRE faces but no socket_glow_<n> for the light pool")
        for n in s["moves"]:
            if f"socket_hub_{n - 1}" not in socks:
                E.append(f"{tag}: parts with _MOVE={n} need socket_hub_{n - 1}")
            elif f"hub_{n - 1}" not in effects:
                E.append(f"{tag}: META effects needs hub_{n - 1} with a motion (spin or pump)")
        for k in effects:
            if f"socket_{k}" not in socks:
                E.append(f"{tag}: META effects names {k}, but there is no socket_{k}")
        if kind == "settler" and "socket_carry" not in socks:
            E.append(f"{tag}: settler needs socket_carry")
    for season, hs in hashes.items():
        for h, vs in hs.items():
            if len(vs) > 1:
                E.append(f"variants {vs} are identical" + (f" ({season})" if season else ""))
    return E, W


# ---------------------------------------------------------------- export
def to_object(bm, name, col=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    ob = bpy.data.objects.new(name, me)
    (col or bpy.context.scene.collection).objects.link(ob)
    return ob


def export_glb(path, bm, socks, name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    ob = to_object(bm.copy(), name)
    for k, (loc, yaw) in sorted(socks.items()):
        e = bpy.data.objects.new(k, None)
        e.location, e.rotation_euler = loc, (0, 0, yaw)
        bpy.context.scene.collection.objects.link(e)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_attributes=True,
                              export_yup=True, export_apply=True)


def gl(v):  # Blender (z up) -> glTF (y up)
    return [round(v.x, 4), round(v.z, 4), round(-v.y, 4)]


# ---------------------------------------------------------------- review sheet
def filtered(bm, progress):
    b = bm.copy()
    S, U = b.verts.layers.float.get("_STAGE"), b.verts.layers.float.get("_UNTIL")
    gone = [v for v in b.verts if not (v[S] <= progress < v[U])]
    bmesh.ops.delete(b, geom=gone, context='VERTS')
    return b


def sheet_material():
    m = bpy.data.materials.new("Palette")
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    ca = nt.nodes.new("ShaderNodeVertexColor"); ca.layer_name = "Col"
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    nz = nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 36.0; nz.inputs["Detail"].default_value = 4.0
    nt.links.new(geo.outputs["Position"], nz.inputs["Vector"])
    mr = nt.nodes.new("ShaderNodeMapRange"); mr.inputs["To Min"].default_value = .84; mr.inputs["To Max"].default_value = 1.06
    nt.links.new(nz.outputs["Fac"], mr.inputs["Value"])
    mx = nt.nodes.new("ShaderNodeMix"); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs["Factor"].default_value = 1
    nt.links.new(ca.outputs["Color"], mx.inputs[6]); nt.links.new(mr.outputs["Result"], mx.inputs[7])
    nt.links.new(mx.outputs[2], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = .85
    return m


def render_sheet(meta, results, out_dir, samples=48):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    mat = sheet_material()
    kind = meta["kind"]
    summer = [r for r in results if r[1] in (None, "summer")]
    rows = [[(f"v{v}", filtered(bm, 5) if kind == "building" else bm.copy()) for v, _, bm, _, _ in summer]]
    if kind == "building" and not meta.get("whole"):
        bm0 = summer[0][2]
        rows.append([(f"stage {s}", filtered(bm0, s)) for s in STAGES_SHOWN])
    seasons = [r for r in results if r[1] not in (None, "summer")]
    if seasons:
        rows.append([(f"v{v} {s}", bm.copy()) for v, s, bm, _, _ in seasons])
    span = max(max(r[4]["hi"].x - r[4]["lo"].x, r[4]["hi"].y - r[4]["lo"].y) for r in results)
    tall = max(r[4]["hi"].z for r in results)
    gap, rgap = max(span * 1.12, .5), max(span * 1.25, .5)
    ncol = max(len(r) for r in rows)
    # first row (finished variants) at the back, construction stages in front
    for ri, row in enumerate(rows):
        for ci, (label, b) in enumerate(row):
            ob = to_object(b, f"{label}")
            ob.data.materials.append(mat)
            ob.location = ((ci - (ncol - 1) / 2) * gap, (len(rows) - 1 - ri) * rgap, 0)
    depth = (len(rows) - 1) * rgap
    g = Piece("ground")
    bmesh.ops.create_grid(g.bm, x_segments=2, y_segments=2, size=1,
                          matrix=Matrix.Diagonal((ncol * gap, depth + 4 * span, 1, 1)))
    for f in g.bm.faces:
        for l in f.loops:
            l[g.col] = (*C["grass"], 1)
    gob = to_object(g.bm, "ground"); gob.data.materials.append(mat)
    gob.location = (0, depth / 2, -0.002)
    world = bpy.data.worlds.new("W"); scene.world = world; world.use_nodes = True
    bg = world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (*kit.lin("#bcd6ee"), 1); bg.inputs[1].default_value = .85
    sd = bpy.data.lights.new("Sun", "SUN"); sd.energy = 4.2; sd.angle = math.radians(4); sd.color = kit.lin("#fff0d6")
    sun = bpy.data.objects.new("Sun", sd); sun.rotation_euler = (math.radians(48), 0, math.radians(-35))
    scene.collection.objects.link(sun)
    cd = bpy.data.cameras.new("cam"); cd.type = 'ORTHO'
    el = math.radians(38)
    cam = bpy.data.objects.new("cam", cd); scene.collection.objects.link(cam); scene.camera = cam
    # visible height on the image plane: ground depth foreshortened + building height
    vis_h = (depth + span) * math.sin(el) + tall * math.cos(el) + span * .25
    vis_w = ncol * gap
    centre = Vector((0, depth / 2, tall * .45))
    cam.location = centre + Vector((0, -math.cos(el) * 60, math.sin(el) * 60))
    cam.rotation_euler = (math.pi / 2 - el, 0, 0)
    rx = min(2400, max(900, 340 * ncol))
    scene.render.resolution_x, scene.render.resolution_y = rx, int(rx * vis_h / vis_w)
    cd.ortho_scale = max(vis_w, vis_h)
    scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'AgX'; scene.view_settings.look = 'AgX - Punchy'
    scene.view_settings.exposure = .15
    scene.render.image_settings.file_format = 'JPEG'; scene.render.image_settings.quality = 88
    os.makedirs(out_dir, exist_ok=True)
    scene.render.filepath = os.path.join(out_dir, f"{meta['id']}.jpg")
    bpy.ops.render.render(write_still=True)
    return scene.render.filepath


def alive_material(name="Alive"):
    """Night look for the alive picture: windows glow warm, _FIRE faces burn orange."""
    m = sheet_material(); m.name = name
    nt = m.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    ca = [n for n in nt.nodes if n.bl_idname == "ShaderNodeVertexColor"][0]
    em = nt.nodes.new("ShaderNodeAttribute"); em.attribute_name = "_EMIT"
    fi = nt.nodes.new("ShaderNodeAttribute"); fi.attribute_name = "_FIRE"
    a = nt.nodes.new("ShaderNodeMath"); a.operation = 'MULTIPLY_ADD'
    nt.links.new(fi.outputs["Fac"], a.inputs[0]); a.inputs[1].default_value = 4.0
    nt.links.new(em.outputs["Fac"], a.inputs[2])
    tint = nt.nodes.new("ShaderNodeMix"); tint.data_type = 'RGBA'; tint.inputs["Factor"].default_value = 1
    nt.links.new(fi.outputs["Fac"], tint.inputs["Factor"])
    nt.links.new(ca.outputs["Color"], tint.inputs[6]); tint.inputs[7].default_value = (*kit.lin("#ff8a2a"), 1)
    nt.links.new(tint.outputs[2], bsdf.inputs["Emission Color"])
    nt.links.new(a.outputs[0], bsdf.inputs["Emission Strength"])
    return m


def _marker_mat(name, hexcol, strength, alpha=1.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*kit.lin(hexcol), 1)
    b.inputs["Emission Color"].default_value = (*kit.lin(hexcol), 1)
    b.inputs["Emission Strength"].default_value = strength
    b.inputs["Alpha"].default_value = alpha
    return m


def has_life(meta, results):
    return any(k.startswith(("socket_smoke_", "socket_glow_", "socket_spark_", "socket_hub_"))
               for r in results for k in r[3]) or any(r[4].get("fire") for r in results)


def render_alive(meta, results, path, samples=64):
    """Night close-up of variants 0 and 1 with fires lit and markers: grey puffs where smoke rises,
    a warm light at each glow socket, yellow specks for sparks, a cyan ring on each moving hub."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    mat = alive_material()
    smoke = _marker_mat("smoke", "#b9b4aa", .4, .6)
    spark = _marker_mat("spark", "#ffd27a", 30.0)
    hubm = _marker_mat("hub", "#4fd8ff", 6.0)
    effects = meta.get("effects", {})
    picks = [r for r in results if r[1] in (None, "summer")][:2]
    span = max(max(r[4]["hi"].x - r[4]["lo"].x, r[4]["hi"].y - r[4]["lo"].y) for r in picks)
    tall = max(r[4]["hi"].z for r in picks)
    gap = span * 1.15
    for i, (v, _, bm, socks, _s) in enumerate(picks):
        ox = (i - (len(picks) - 1) / 2) * gap
        ob = to_object(filtered(bm, 5), f"v{v}"); ob.data.materials.append(mat); ob.location = (ox, 0, 0)
        for k, (loc, yaw) in sorted(socks.items()):
            name = k[len("socket_"):]
            w = Vector((loc.x + ox, loc.y, loc.z))
            e = effects.get(name, {})
            if name.startswith("smoke_"):
                kinds = {"hearth": 1.0, "soot": 1.4, "steam": .8}
                sz = .06 * kinds.get(e.get("kind"), 1.0)
                for j in range(5):
                    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=sz * (1 + .45 * j),
                                                          location=w + Vector((.05 * j, .04 * j, .12 + .16 * j)))
                    bpy.context.object.data.materials.append(smoke)
            elif name.startswith("glow_"):
                ld = bpy.data.lights.new(k, "POINT"); ld.energy = 25 * e.get("radius", 1.0); ld.color = kit.lin("#ff9a40")
                ld.shadow_soft_size = .1
                lo = bpy.data.objects.new(k, ld); lo.location = w + Vector((0, 0, .12)); scene.collection.objects.link(lo)
            elif name.startswith("spark_"):
                for j in range(6):
                    a_ = j * 1.05
                    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=.008,
                        location=w + Vector((math.cos(a_) * .05, math.sin(a_) * .05, .04 + .03 * (j % 3))))
                    bpy.context.object.data.materials.append(spark)
            elif name.startswith("hub_"):
                bpy.ops.mesh.primitive_torus_add(major_radius=.12, minor_radius=.008, location=w)
                t = bpy.context.object
                # torus axis is z; the hub axis is the socket's facing (front = -y after yaw)
                d = Vector((0, 0, 1)) if e.get("axis") == "up" else Vector((math.sin(yaw), -math.cos(yaw), 0))
                t.rotation_mode = 'QUATERNION'; t.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d)
                t.data.materials.append(hubm)
    g = Piece("ground")
    bmesh.ops.create_grid(g.bm, x_segments=2, y_segments=2, size=1, matrix=Matrix.Diagonal((gap * 3, span * 4, 1, 1)))
    for f in g.bm.faces:
        for l in f.loops:
            l[g.col] = (*C["grass"], 1)
    gob = to_object(g.bm, "ground"); gob.data.materials.append(mat); gob.location = (0, 0, -0.002)
    world = bpy.data.worlds.new("W"); scene.world = world; world.use_nodes = True
    bg = world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (*kit.lin("#3a4a6e"), 1); bg.inputs[1].default_value = .7
    sd = bpy.data.lights.new("Moon", "SUN"); sd.energy = 1.4; sd.color = kit.lin("#a8bce6")
    moon = bpy.data.objects.new("Moon", sd); moon.rotation_euler = (math.radians(55), 0, math.radians(30))
    scene.collection.objects.link(moon)
    cd = bpy.data.cameras.new("cam"); cd.type = 'ORTHO'
    el = math.radians(38)
    cam = bpy.data.objects.new("cam", cd); scene.collection.objects.link(cam); scene.camera = cam
    vis_w = gap * len(picks)
    vis_h = span * math.sin(el) + (tall + .5) * math.cos(el) + span * .3
    cam.location = Vector((0, 0, tall * .5)) + Vector((0, -math.cos(el) * 60, math.sin(el) * 60))
    cam.rotation_euler = (math.pi / 2 - el, 0, 0)
    scene.render.resolution_x = 1400; scene.render.resolution_y = int(1400 * vis_h / vis_w)
    cd.ortho_scale = max(vis_w, vis_h)
    scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'AgX'; scene.view_settings.look = 'AgX - Punchy'
    scene.render.image_settings.file_format = 'JPEG'; scene.render.image_settings.quality = 88
    os.makedirs(os.path.dirname(path), exist_ok=True)
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return path


def render_turns(meta, results, out_dir):
    """Buildings turn in 60-degree steps on their hex and the camera never turns, so backs and sides
    show in the game: variant 0, finished, at 0, 60 .. 300 degrees -> extra/<id>-turns.jpg."""
    b0 = filtered([r for r in results if r[1] in (None, "summer")][0][2], 5)
    # windward parts (a mill's cap and sails) face the wind as in the game: they keep their turn-0 facing
    wind = {int(k[4:]) + 1 for k, e in meta.get("effects", {}).items()
            if k.startswith("hub_") and (e.get("motion") == "windward" or e.get("windward"))}
    turned = []
    for k in range(6):
        b = b0.copy()
        bmesh.ops.rotate(b, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(60 * k), 3, 'Z'), verts=b.verts[:])
        M = b.verts.layers.float.get("_MOVE")
        if wind and M is not None:
            back = [v for v in b.verts if int(round(v[M])) in wind]
            bmesh.ops.rotate(b, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(-60 * k), 3, 'Z'), verts=back)
        turned.append((k, None, b, {}, stats(b)))
    m = {**meta, "id": f"{meta['id']}-turns", "kind": "turns"}
    return render_sheet(m, turned, out_dir)


# ---------------------------------------------------------------- main
def main(argv):
    args = [a for a in argv if not a.startswith("--")]
    def opt(name, default=None):
        return argv[argv.index(name) + 1] if name in argv else default
    out = os.path.join(ROOT, opt("--out", os.path.join("mods", "base", "art")))
    sheet = opt("--sheet")
    ids = [a for a in args if a not in (opt("--out"), opt("--sheet"))]
    export = "--no-export" not in argv
    render_refs = "--no-render" not in argv
    assets = load_assets()
    os.makedirs(REF_DIR, exist_ok=True)
    idx_path = os.path.join(REF_DIR, "index.json")
    ref_index = json.load(open(idx_path)) if os.path.exists(idx_path) else {}
    todo = ids or sorted(assets)
    man_path = os.path.join(out, "assets.json")
    man = json.load(open(man_path)) if os.path.exists(man_path) else {"version": 1, "assets": {}}
    man["units"] = {"worldPerMetre": SCALE, "up": "+y", "front": "+z"}
    failed = False
    for aid in todo:
        if aid not in assets:
            print(f"!! unknown asset {aid}"); failed = True; continue
        meta = assets[aid]
        seasons = meta.get("seasons") or [None]
        results = []
        for v in range(meta.get("variants", 1)):
            for season in seasons:
                bm, socks = build_variant(meta, v, season or "summer")
                results.append((v, season, bm, socks, stats(bm)))
        E, W = check(meta, results)
        mh = mesh_hash(results)
        ref_img = os.path.join(REF_DIR, f"{aid}.jpg")
        stale = ref_index.get(aid, {}).get("meshHash") != mh or not os.path.exists(ref_img)
        if stale and not E and render_refs:
            # an asset may render its own reference picture: def reference(meta, results, path)
            custom = getattr(meta["_mod"], "reference", None)
            if custom:
                custom(meta, results, ref_img)
            else:
                render_sheet(meta, results, REF_DIR)
            if meta["kind"] == "building":   # backs and sides: buildings turn on their hex
                turns = render_turns(meta, results, os.path.join(REF_DIR, "extra"))
                if os.path.isdir(SHARED_REVIEW):
                    import shutil
                    shutil.copy(turns, os.path.join(SHARED_REVIEW, os.path.basename(turns)))
            if has_life(meta, results) and not custom:   # ASSET_SPEC "Life effects": night picture with the markers
                                                         # (a custom reference hook renders its own)
                alive = render_alive(meta, results, os.path.join(REF_DIR, "extra", f"{aid}-alive.jpg"))
                if os.path.isdir(SHARED_REVIEW):
                    import shutil
                    shutil.copy(alive, os.path.join(SHARED_REVIEW, f"{aid}-alive.jpg"))
            ref_index[aid] = {"meshHash": mh, "image": f"{aid}.jpg"}
            if os.path.isdir(SHARED_REVIEW):
                import shutil
                shutil.copy(ref_img, os.path.join(SHARED_REVIEW, f"{aid}.jpg"))
            print(f"   reference: {os.path.relpath(ref_img, ROOT)} (re-rendered)")
        elif stale and not E:
            E.append("reference image is out of date: build again without --no-render")
        if "--force-render" in argv and not stale and not E and render_refs:
            hook = getattr(meta["_mod"], "reference", None)
            if hook:
                hook(meta, results, ref_img)
            else:
                render_sheet(meta, results, REF_DIR)
            if meta["kind"] == "building":
                render_turns(meta, results, os.path.join(REF_DIR, "extra"))
            if has_life(meta, results) and not getattr(meta["_mod"], "reference", None):
                render_alive(meta, results, os.path.join(REF_DIR, "extra", f"{aid}-alive.jpg"))
        tris = [r[4]["tris"] for r in results]
        print(f"== {aid}: {len(results)} meshes, tris {min(tris)}..{max(tris)}")
        for w in W:
            print(f"   warn: {w}")
        for e in E:
            print(f"   FAIL: {e}")
        failed |= bool(E)
        old = man["assets"].get(aid, {})
        unchanged = (old.get("meshHash") == mh and "--force-export" not in argv and
                     old.get("effects") == meta.get("effects") and   # META-only edits still reach assets.json
                     all(os.path.exists(os.path.join(out, x["file"])) for x in old.get("variants", [])))
        if export and not E and unchanged:
            print("   models unchanged, not re-exported")
        elif export and not E:
            entry = {k: v for k, v in meta.items() if not k.startswith("_") and k not in ("seasons",)}
            entry["source"] = meta["_src"].replace(os.sep, "/")
            entry["reference"] = f"art/reference/{aid}.jpg"
            entry["meshHash"] = mh   # the glTF exporter's byte order varies; this hash is the real identity
            entry["variants"] = []
            for v, season, bm, socks, s in results:
                rel = f"models/{aid}/v{v}" + (f"_{season}" if season else "") + ".glb"
                export_glb(os.path.join(out, rel), bm, socks, f"{aid}_v{v}")
                entry["variants"].append({
                    "file": rel, **({"season": season} if season else {}),
                    "tris": s["tris"],
                    "bounds": {"min": gl(Vector((s["lo"].x, s["hi"].y, s["lo"].z))),
                               "max": gl(Vector((s["hi"].x, s["lo"].y, s["hi"].z)))},
                    "sockets": {k: {"pos": gl(loc), "yaw": round(yaw, 4)} for k, (loc, yaw) in sorted(socks.items())},
                })
            if meta["kind"] == "building":
                entry["maxStage"] = 5
            man["assets"][aid] = entry
            # an asset may bake extra data from its exported files: def after_export(meta, out_dir)
            hook = getattr(meta["_mod"], "after_export", None)
            if hook:
                hook(meta, out)
        if sheet:
            print("   sheet:", render_sheet(meta, results, os.path.join(ROOT, sheet) if not os.path.isabs(sheet) else sheet))
    with open(idx_path, "w") as f:
        json.dump(dict(sorted(ref_index.items())), f, indent=1)
        f.write("\n")
    write_gallery(ref_index, assets)
    if export:
        os.makedirs(out, exist_ok=True)
        man["assets"] = dict(sorted(man["assets"].items()))
        txt = json.dumps(man, indent=1)
        txt = re.sub(r"\[\s+([-0-9., \n]+?)\s+\]", lambda m: "[" + re.sub(r"\s+", " ", m.group(1)) + "]", txt)
        with open(man_path, "w") as f:
            f.write(txt + "\n")
        kit.write_palette_json(os.path.join(out, "palette.json"))
        kit.write_palette_json(os.path.join(ROOT, "art", "palette.json"))
        print("wrote", man_path)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
