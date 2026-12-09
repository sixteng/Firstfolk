"""Style kit: palette, mesh helpers and piece builders.

Every piece is one bmesh with a face-corner colour attribute "Col".
Shading: organic parts smooth, buildings/rocks flat with a small bevel.
"""
import bmesh, math, random
from mathutils import Vector, Matrix, noise

# noise_vector() is randomly seeded per process unless a seed is set: without this, every build
# wobbles the geometry differently and no two exports are the same.
noise.seed_set(1)

# ---------------------------------------------------------------- palette
# sRGB hex. One shared file later (palette.json); goods own their hue families,
# player colours only on banners, roofs trims and hats.
PAL = {
    # terrain
    "grass_dark": "#4f8a2f", "grass": "#6fa83b", "grass_light": "#93c152", "meadow_yellow": "#b9c45a",
    "trodden": "#a8a65e", "dirt": "#a07c4c", "dirt_dark": "#7c5b37", "mud": "#5a4230", "paved": "#a69d8e",
    "sand": "#d8c48e", "water": "#4a90b8", "water_deep": "#2f6f99",
    "snow": "#eef3f7", "snow_shadow": "#c9d6e6", "slush": "#8f8577",
    # vegetation
    "bark": "#6b4a2f", "bark_dark": "#4f3520",
    "leaf_dark": "#3c7628", "leaf": "#5d9e34", "leaf_light": "#93c548",
    "pine_dark": "#2b5e36", "pine": "#3f7d44",
    "au_dark": "#a3471f", "au": "#d07a26", "au_light": "#e8b03c",
    # building kit
    "plaster": "#efe3c6", "plaster_shade": "#d9c9a6", "beam": "#5a3b24",
    "stone": "#a29c90", "stone_dark": "#7b766c", "thatch": "#c99b4d", "thatch_dark": "#9c7234",
    "roof_tile": "#b4553a", "roof_tile_dark": "#8e3f2b", "plank": "#c08a55", "plank_dark": "#94683d",
    "door": "#7a4e2c", "window": "#3a3f4a", "window_lit": "#ffcf73", "iron": "#4a4d52",
    # settlers
    "skin": "#eab48a", "hair": "#7a4a25", "shirt": "#d9cba4", "tunic_green": "#7d9a4a",
    "trousers": "#6b5440", "boots": "#4a3526", "leather": "#8a5a32", "eye": "#2a2420",
    # goods (each its own hue family)
    "log_end": "#dcb27a", "sack": "#d8c38f", "sack_tie": "#8a6a3a", "stone_block": "#b9b3a6",
    "grain": "#e3c35a", "moss": "#5d6a2c", "fish": "#8fb1c4", "bread": "#c98a3e",
    "brick": "#b65a3c", "brick_dark": "#8c4330", "clay": "#b9825a", "clay_wet": "#8f6142",
    "coal": "#2f2d2c", "charcoal": "#45403a", "ore": "#8a5a4a", "ore_rust": "#a8653f",
    "iron_bar": "#7b858e", "iron_light": "#a9b2b8", "flour": "#f1e9d6", "wool": "#f3efe4",
    "cloth": "#5e9a94", "cloth_dark": "#457a75", "hide": "#9b6b45", "meat": "#c0504a", "fat": "#efd9c4",
    "pig": "#e8a8a0", "salt": "#e6eef2", "crock": "#9a7f5c", "beer": "#d39a2c", "firewood": "#b98a5c",
    "copper": "#c0703a", "copper_dark": "#8a4a2a", "soot": "#3a3330",
    "fire": "#ff9a3c", "ember": "#d9532a",   # live fire faces (_FIRE): flame core and glowing coals
    "smoke": "#b9b4aa", "smoke_soot": "#5e5650", "steam": "#eef1f2",   # life-effect smoke puffs (renderer)
    # people (skin and hair ranges for settler variants)
    "skin_light": "#f2c9a5", "skin_mid": "#c98d62", "skin_dark": "#8d5a3b",
    "hair_blond": "#d6b36a", "hair_red": "#a4522c", "hair_dark": "#3a2a20", "hair_grey": "#a8a29a",
    # player colours
    "p_blue": "#3b6fc6", "p_red": "#c63b3b", "p_yellow": "#e0b52f", "p_purple": "#7d4cb8",
}

# ---------------------------------------------------------------- weathering (config dial)
# 0 = the clean v1 look. All values scale with WEATHER["amount"].
WEATHER = {
    "amount": 1.0,
    "value_noise": .18,     # broad light/dark blotches in every colour
    "fine_noise": .10,      # small-scale speckle
    "hue_noise": .05,       # warm/cool drift
    "ground_grime": .35,    # dirt creeping up from the ground on buildings and settlers' boots
    "wobble": .03,         # geometry: hand-built unevenness (metres)
    "roof_sag": .05,        # roofs sag and bulge (metres)
    "moss": .35,            # moss on roofs and stone
}

def lin(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)

C = {k: lin(v) for k, v in PAL.items()}
PLAYER_COLOURS = {C[k] for k in ("p_blue", "p_red", "p_yellow", "p_purple")}

# Per-variant offset into every noise field, so seeded variants weather differently. Set by build.py.
NOISE_OFS = Vector((0.0, 0.0, 0.0))

# Custom per-vertex attributes exported to glTF (see art/ASSET_SPEC.md).
ATTRS = ("_STAGE", "_UNTIL", "_PLAYER", "_EMIT", "_WEAR", "_FIRE", "_MOVE")

def grime(c, co, n, kind="default"):
    a = WEATHER["amount"]
    if a <= 0:
        return c
    co = co + NOISE_OFS
    v = noise.noise(co * 2.1 + Vector((11.3, 2.7, 5.1)))
    f = noise.noise(co * 9.0 + Vector((3.1, 7.7, 1.9)))
    h = noise.noise(co * 1.3 + Vector((7.0, 1.0, 3.0)))
    k = 1 + a * (WEATHER["value_noise"] * v + WEATHER["fine_noise"] * f)
    c = (c[0] * k * (1 + a * WEATHER["hue_noise"] * h), c[1] * k, c[2] * k * (1 - a * WEATHER["hue_noise"] * h))
    if kind != "ground":
        g = a * WEATHER["ground_grime"] * smooth(.45, 0.0, co.z) * (.7 + .3 * f)
        c = mix(c, C["dirt_dark"], g)
    return c

def mix(a, b, t):
    t = max(0.0, min(1.0, t))
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))

def mul(a, f):
    return tuple(x * f for x in a)

def smooth(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)

def mat(loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    S = Matrix.Diagonal((*scale, 1.0))
    R = (Matrix.Rotation(rot[2], 4, 'Z') @ Matrix.Rotation(rot[1], 4, 'Y') @ Matrix.Rotation(rot[0], 4, 'X'))
    return Matrix.Translation(loc) @ R @ S

def seg_mat(p0, p1, r):
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    q = d.normalized().to_track_quat('Z', 'Y')
    return Matrix.Translation((p0 + p1) / 2) @ q.to_matrix().to_4x4(), d.length


class Piece:
    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.float_color.new("Col")
        self.stage = 0.0        # build stage tag for parts added from now on: they appear at this progress
        self.until = 99.0       # ... and disappear at this progress (scaffolding, stakes, material piles)
        self.max_stage = 99.0   # build only what is visible at this progress; 99 = everything (export)
        self.player = False     # parts added now are tinted with the player colour
        self.emit = False       # parts added now glow at night (window glass)
        self.fire = 0.0         # parts added now are live fire (0..1): flicker while working, see ASSET_SPEC
        self.move = 0           # parts added now move with socket hub_<move-1> while working; 0 = still
        self.site = False       # include construction-site parts even when max_stage is 99 (export)
        self._last_player = 0.0
        self.lay = {k: self.bm.verts.layers.float.new(k) for k in ATTRS}

    def mark(self):
        """Remember which verts exist now; since() returns the ones added after. (Don't use set(bm.verts):
        bmesh hands out new Python wrappers as the mesh grows, so old verts look new.)"""
        g = self.bm.verts.layers.int.get("kit_old") or self.bm.verts.layers.int.new("kit_old")
        for v in self.bm.verts:
            v[g] = 1

    def since(self):
        g = self.bm.verts.layers.int.get("kit_old")
        return [v for v in self.bm.verts if not v[g]]

    def hidden(self):
        return self.stage > self.max_stage or (self.max_stage < 99 and self.until <= self.max_stage)

    # -- painting
    def paint(self, verts, colour, smooth_shade, ao=0.0, zmin=None, zmax=None):
        faces = {f for v in verts for f in v.link_faces}
        L = self.lay
        player = 1.0 if (self.player or (not callable(colour) and tuple(colour) in PLAYER_COLOURS)) else 0.0
        self._last_player = player
        for v in {v for f in faces for v in f.verts}:
            v[L["_STAGE"]], v[L["_UNTIL"]] = self.stage, self.until
            v[L["_PLAYER"]], v[L["_EMIT"]] = player, 1.0 if self.emit else 0.0
            v[L["_FIRE"]], v[L["_MOVE"]] = float(self.fire), float(self.move)
            v[L["_WEAR"]] = 0.0
        if zmin is None:
            zs = [v.co.z for v in verts]
            zmin, zmax = min(zs), max(zs)
        for f in faces:
            f.smooth = smooth_shade
            f.normal_update()
            for l in f.loops:
                c = colour(l.vert.co, f.normal) if callable(colour) else colour
                c = grime(c, l.vert.co, f.normal)
                if ao:  # cheap baked AO: darker toward the bottom of the part
                    t = 0 if zmax == zmin else (l.vert.co.z - zmin) / (zmax - zmin)
                    c = mul(c, 1 - ao * (1 - t))
                l[self.col] = (*c, 1.0)
                # exposure to age weathering: grime near the ground, moss on upward faces up high
                wr = max(smooth(.5, 0.0, l.vert.co.z), .7 * max(0.0, f.normal.z) * smooth(.4, 1.2, l.vert.co.z))
                l.vert[L["_WEAR"]] = max(l.vert[L["_WEAR"]], wr)
        return faces

    def _bevel(self, verts, off):
        # sorted by index: set order follows memory addresses, which would make builds differ run to run
        self.bm.verts.index_update()
        self.bm.edges.index_update()
        edges = sorted((e for e in {e for v in verts for e in v.link_edges}
                        if len(e.link_faces) == 2 and e.calc_face_angle(0) > .5), key=lambda e: e.index)
        verts = sorted({x for e in edges for x in e.verts}, key=lambda v: v.index)
        res = bmesh.ops.bevel(self.bm, geom=list(verts) + edges, offset=off, segments=1,
                              affect='EDGES', profile=0.5, clamp_overlap=True)
        self.stamp(res['verts'])

    def stamp(self, verts):
        """Give verts made after paint() (e.g. by a bevel) this piece's current attributes."""
        L = self.lay
        for v in verts:
            v[L["_STAGE"]], v[L["_UNTIL"]] = self.stage, self.until
            v[L["_EMIT"]] = 1.0 if self.emit else 0.0
            v[L["_FIRE"]], v[L["_MOVE"]] = float(self.fire), float(self.move)
            v[L["_PLAYER"]] = self._last_player
            v[L["_WEAR"]] = smooth(.5, 0.0, v.co.z)

    # -- primitives (all return the verts they made)
    def box(self, size, loc=(0, 0, 0), rot=(0, 0, 0), colour=(1, 1, 1), bevel=0.0, ao=0.0, smooth_shade=False,
            wobble=None, sag=0.0):
        if self.hidden():
            return []
        a = WEATHER["amount"]
        wob = WEATHER["wobble"] * a if wobble is None else wobble * a
        if not (wob or sag):
            v = bmesh.ops.create_cube(self.bm, size=1.0, matrix=mat(loc, rot, size))['verts']
        else:
            # cut long sides only (one cut per half metre, max 4), so thin beams stay cheap.
            # Done in a scratch bmesh: subdivide_edges with grid fill replaces the cube's verts.
            tmp = bmesh.new()
            bmesh.ops.create_cube(tmp, size=1.0, matrix=mat(loc, rot, size))
            R = mat((0, 0, 0), rot).to_3x3()
            for i in range(3):
                cuts = min(4, int(size[i] / .5))
                if cuts:
                    axis = R.col[i].normalized()
                    edges = [e for e in tmp.edges
                             if abs((e.verts[1].co - e.verts[0].co).normalized().dot(axis)) > .9]
                    bmesh.ops.subdivide_edges(tmp, edges=edges, cuts=cuts, use_grid_fill=True)
            mp = {t: self.bm.verts.new(t.co) for t in tmp.verts}
            for f in tmp.faces:
                self.bm.faces.new([mp[t] for t in f.verts])
            tmp.free()
            v = list(mp.values())
        if wob or sag:
            for x in v:
                d = noise.noise_vector(x.co * 1.7 + Vector((loc[0] * 3.1, loc[1] * 1.3, 0.5)) + NOISE_OFS)
                x.co += d * wob
                if sag:
                    x.co.z += sag * a * noise.noise(x.co * .9 + Vector((4.0, 2.0, 0)) + NOISE_OFS)
        self.paint(v, colour, smooth_shade, ao)
        if bevel:
            self._bevel(v, bevel)
        return v

    def cyl(self, r1, r2, depth, loc=(0, 0, 0), rot=(0, 0, 0), seg=8, colour=(1, 1, 1), smooth_shade=True,
            ao=0.0, bevel=0.0, scale=(1, 1, 1)):
        if self.hidden():
            return []
        M = mat(loc, rot) @ Matrix.Diagonal((*scale, 1))
        v = bmesh.ops.create_cone(self.bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r1,
                                  radius2=r2, depth=depth, matrix=M)['verts']
        self.paint(v, colour, smooth_shade, ao)
        if bevel:
            self._bevel(v, bevel)
        return v

    def limb(self, p0, p1, r1, r2, seg=8, colour=(1, 1, 1)):
        if self.hidden():
            return []
        M, L = seg_mat(p0, p1, 1)
        v = bmesh.ops.create_cone(self.bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r1,
                                  radius2=r2, depth=L, matrix=M)['verts']
        self.paint(v, colour, True)
        return v

    def sphere(self, r, loc=(0, 0, 0), scale=(1, 1, 1), rot=(0, 0, 0), u=12, vv=8, colour=(1, 1, 1),
               smooth_shade=True, ao=0.0, ico=0, jitter=0.0, seed=0):
        if self.hidden():
            return []
        M = mat(loc, rot, scale)
        if ico:
            v = bmesh.ops.create_icosphere(self.bm, subdivisions=ico, radius=r, matrix=M)['verts']
        else:
            v = bmesh.ops.create_uvsphere(self.bm, u_segments=u, v_segments=vv, radius=r, matrix=M)['verts']
        if jitter:
            c = Vector(loc)
            for x in v:
                n = noise.noise(x.co * 2.3 + Vector((seed * 7.1, seed * 3.3, 0)))
                x.co = c + (x.co - c) * (1 + jitter * n)
        self.paint(v, colour, smooth_shade, ao)
        return v

    def prism(self, pts, height, colour, z0=0.0, smooth_shade=False):
        """Extrude a closed polygon (list of (x,y) or (x,z) in the XZ plane given as 3D points) -- generic:
        pts are 3D points of one face, extruded along `height` vector."""
        if self.hidden():
            return []
        bm = self.bm
        h = Vector(height)
        a = [bm.verts.new(Vector(p)) for p in pts]
        b = [bm.verts.new(Vector(p) + h) for p in pts]
        fs = [bm.faces.new(list(reversed(a))), bm.faces.new(b)]
        n = len(pts)
        for i in range(n):
            j = (i + 1) % n
            fs.append(bm.faces.new((a[i], a[j], b[j], b[i])))
        self.paint(a + b, colour, smooth_shade)
        return a + b

    def finish(self):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces[:])
        return self.bm


# ================================================================ vegetation
def tree_leafy(p, x=0, y=0, s=1.0, seed=0, season="summer"):
    rnd = random.Random(seed)
    lean = (rnd.uniform(-.08, .08), rnd.uniform(-.08, .08))
    th = 1.1 * s
    p.cyl(.16 * s, .09 * s, th, loc=(x, y, th / 2), rot=(lean[0], lean[1], 0), seg=7, colour=C["bark"], ao=.35)
    # root flare
    p.cyl(.24 * s, .12 * s, .18 * s, loc=(x, y, .09 * s), seg=7, colour=C["bark_dark"])
    if season == "winter":
        # bare branches
        for i in range(4):
            a = i * math.pi / 2 + rnd.uniform(-.4, .4)
            z0 = th * rnd.uniform(.7, .95)
            p.limb((x, y, z0), (x + math.cos(a) * .5 * s, y + math.sin(a) * .5 * s, z0 + .55 * s), .05 * s, .02 * s,
                   seg=5, colour=C["bark"])
        p.sphere(.18 * s, loc=(x, y, th + .1 * s), colour=C["bark_dark"], ico=1)
        return
    if season == "autumn":
        lo, mid, hi = C["au_dark"], C["au"], C["au_light"]
    else:
        lo, mid, hi = C["leaf_dark"], C["leaf"], C["leaf_light"]
    blobs = [(0, 0, th + .45 * s, .62 * s), (.32 * s, .1 * s, th + .25 * s, .45 * s),
             (-.28 * s, -.15 * s, th + .3 * s, .48 * s), (.05 * s, -.05 * s, th + .85 * s, .4 * s)]
    ztop = th + 1.3 * s
    zbot = th - .25 * s

    def leafcol(co, n):
        t = smooth(zbot, ztop, co.z)
        up = max(0.0, n.z)
        c = mix(lo, mid, t * 1.3)
        c = mix(c, hi, max(0.0, up * t - .25) * 1.4)
        return c
    for i, (bx, by, bz, br) in enumerate(blobs):
        p.sphere(br, loc=(x + bx, y + by, bz), colour=leafcol, ico=2, jitter=.12, seed=seed * 10 + i)


def tree_pine(p, x=0, y=0, s=1.0, seed=0, season="summer"):
    p.cyl(.11 * s, .07 * s, .5 * s, loc=(x, y, .25 * s), seg=6, colour=C["bark"], ao=.3)
    winter = season == "winter"

    def pc(co, n):
        c = mix(C["pine_dark"], C["pine"], smooth(.2 * s, 2.6 * s, co.z) + .2)
        if winter and n.z > .35:
            c = mix(c, C["snow"], .85)
        return c
    for i, (z, r, h) in enumerate([(.4, .75, 1.0), (1.0, .58, .9), (1.55, .4, .8)]):
        p.cyl(r * s, 0.02, h * s, loc=(x, y, (z + h / 2) * s), seg=9, colour=pc, smooth_shade=True)


def bush(p, x, y, s=1.0, seed=0, season="summer"):
    lo, hi = (C["au_dark"], C["au"]) if season == "autumn" else (C["leaf_dark"], C["leaf_light"])
    if season == "winter":
        lo, hi = C["snow_shadow"], C["snow"]
    rnd = random.Random(seed)
    for i in range(3):
        a = i * 2.1 + rnd.uniform(-.3, .3)
        p.sphere(.32 * s * rnd.uniform(.8, 1.1), loc=(x + math.cos(a) * .22 * s, y + math.sin(a) * .22 * s, .2 * s),
                 colour=lambda co, n: mix(lo, hi, .3 + .6 * max(0, n.z)), ico=1, jitter=.15, seed=seed * 5 + i)


def flowers(p, x, y, seed=0):
    rnd = random.Random(seed)
    cols = [C["snow"], C["p_yellow"], mix(C["p_red"], C["snow"], .3), mix(C["p_purple"], C["snow"], .3)]
    c = rnd.choice(cols)
    for i in range(7):
        fx, fy = x + rnd.uniform(-.5, .5), y + rnd.uniform(-.5, .5)
        p.cyl(.012, .012, .16, loc=(fx, fy, .08), seg=4, colour=C["leaf_dark"])
        p.sphere(.045, loc=(fx, fy, .17), colour=c, ico=1, smooth_shade=False)


def stump(p, x, y, s=1.0):
    p.cyl(.16 * s, .14 * s, .22 * s, loc=(x, y, .11 * s), seg=7,
          colour=lambda co, n: C["log_end"] if n.z > .9 else C["bark"])


def rock(p, x, y, s=1.0, seed=0, snow=False):
    def rc(co, n):
        c = mix(C["stone_dark"], C["stone"], .5 + .5 * n.z)
        if snow and n.z > .5:
            c = C["snow"]
        return c
    p.sphere(.5 * s, loc=(x, y, .15 * s), scale=(1.2, 1, .7), colour=rc, ico=1, jitter=.25, seed=seed,
             smooth_shade=False)


# ================================================================ goods
def log_x(p, loc, length=.7, r=.085, yaw=0.0):
    """log lying along local x rotated by yaw"""
    if p.hidden():
        return
    d = Vector((math.cos(yaw), math.sin(yaw), 0))
    M, L = seg_mat(Vector(loc) - d * length / 2, Vector(loc) + d * length / 2, 1)
    v = bmesh.ops.create_cone(p.bm, cap_ends=True, cap_tris=False, segments=8, radius1=r, radius2=r,
                              depth=length, matrix=M)['verts']
    p.paint(v, lambda co, n: C["log_end"] if abs(n.dot(d)) > .9 else C["bark"], True)


def sack(p, loc, s=1.0, yaw=0.0):
    x, y, z = loc
    p.sphere(.17 * s, loc=(x, y, z + .15 * s), scale=(1, .8, 1.05), rot=(0, 0, yaw), colour=C["sack"], ico=2,
             jitter=.06, seed=int(x * 10))
    p.cyl(.06 * s, .05 * s, .08 * s, loc=(x, y, z + .33 * s), colour=C["sack_tie"], seg=6)


def plank_stack(p, loc, yaw=0.0):
    x, y, z = loc
    for i in range(4):
        p.box((.9, .2, .05), loc=(x, y + (i % 2) * .02, z + .03 + i * .055), rot=(0, 0, yaw),
              colour=C["plank"] if i % 2 else C["plank_dark"], bevel=.01)


def stone_block(p, loc, yaw=0.0):
    p.box((.32, .26, .22), loc=(loc[0], loc[1], loc[2] + .11), rot=(0, 0, yaw), colour=C["stone_block"],
          bevel=.025)


def log_pile(p, x, y, yaw=0.0, rows=(4, 3, 2)):
    r = .085
    d = Vector((-math.sin(yaw), math.cos(yaw), 0))
    for k, n in enumerate(rows):
        for i in range(n):
            off = (i - (n - 1) / 2) * 2 * r
            c = Vector((x, y, r + k * r * 1.7)) + d * off
            log_x(p, c, length=.75, r=r, yaw=yaw)


# ================================================================ settler
def settler(p, pose="carry", carry="sack", hat=C["p_blue"], tunic=C["shirt"], x=0, y=0, yaw=0.0, step=0.0):
    """Chunky settler ~1.0 tall, facing -Y in local space."""
    p.mark()
    # legs + boots (step offsets one leg forward)
    for side, st in ((-1, step), (1, -step)):
        lx = side * .075
        p.limb((lx, st * .1, .08), (lx, 0, .36), .05, .06, colour=C["trousers"])
        p.box((.1, .16, .08), loc=(lx, st * .1 - .03, .04), colour=C["boots"], bevel=.02)
    # body (tunic)
    p.cyl(.17, .12, .34, loc=(0, 0, .52), seg=10, colour=tunic)
    p.cyl(.175, .175, .045, loc=(0, 0, .41), seg=10, colour=C["leather"])
    # head
    p.sphere(.165, loc=(0, 0, .83), colour=C["skin"], u=14, vv=10)
    p.sphere(.035, loc=(0, -.158, .815), colour=mul(C["skin"], .9), u=8, vv=6)
    for ex in (-.055, .055):
        p.sphere(.019, loc=(ex, -.145, .865), colour=C["eye"], u=6, vv=4)
    # hair fringe + hat (player colour)
    p.cyl(.17, .17, .06, loc=(0, .02, .9), seg=12, colour=C["hair"])
    p.cyl(.23, .23, .025, loc=(0, 0, .945), seg=14, colour=mul(hat, .8))
    p.cyl(.135, .11, .14, loc=(0, 0, 1.02), seg=12, colour=hat)
    # arms
    sh = .64
    if pose == "carry":
        hands = [(-.13, -.2, .55), (.13, -.2, .55)]
    elif pose == "shoulder":
        hands = [(-.12, -.02, .78), (.2, 0, .45)]
    elif pose == "chop":
        hands = [(-.06, -.06, 1.13), (.06, -.05, 1.16)]
    else:
        hands = [(-.2, -.02, .36), (.2, -.02, .36)]
    for side, h in zip((-1, 1), hands):
        s0 = (side * .16, 0, sh)
        p.limb(s0, h, .05, .042, colour=tunic)
        p.sphere(.052, loc=h, colour=C["skin"], u=8, vv=6)
    # carried good
    if pose == "carry":
        if carry == "sack":
            sack(p, (0, -.26, .4), s=.95)
        elif carry == "log":
            log_x(p, (0, -.24, .57), length=.7, r=.075, yaw=0)
        elif carry == "stone":
            stone_block(p, (0, -.27, .45))
        elif carry == "planks":
            for i in range(3):
                p.box((.75, .17, .04), loc=(0, -.25, .55 + i * .045), colour=C["plank"], bevel=.01)
    elif pose == "shoulder":
        log_x(p, (0, .02, .84), length=.9, r=.08, yaw=math.pi / 2 - .3)
    elif pose == "chop":
        # axe raised over head
        p.limb((0, -.08, 1.1), (0, .12, 1.48), .022, .022, colour=C["plank_dark"], seg=6)
        p.box((.03, .17, .12), loc=(0, .16, 1.5), rot=(.5, 0, 0), colour=C["iron"], bevel=.01)
    # place
    new = p.since()
    M = mat((x, y, 0), (0, 0, yaw))
    bmesh.ops.transform(p.bm, matrix=M, verts=new)


# ================================================================ building kit
def gable_roof(p, w, d, h, z0, oh=.3, th=.14, kind="thatch", cx=0, cy=0, season="summer"):
    """Ridge along X. w,d = wall footprint."""
    half = d / 2 + oh
    ang = math.atan2(h, d / 2)
    L = math.hypot(half, h + oh * math.tan(ang))
    L = (d / 2 + oh) / math.cos(ang)
    lo, hi = (C["thatch_dark"], C["thatch"]) if kind == "thatch" else (C["roof_tile_dark"], C["roof_tile"])
    snow = season == "winter"

    def rc(co, n):
        t = smooth(z0 - oh, z0 + h, co.z)
        c = mix(lo, hi, .3 + .7 * t)
        if kind == "thatch":  # straw streaks running down the slope
            c = mul(c, 1 + .25 * WEATHER["amount"] * noise.noise(Vector((co.x * 7, co.y * .8, co.z * .8))))
        m = smooth(.1, .5, noise.noise(co * 1.4 + Vector((2.0, 9.0, 1.0)))) * (1 - t) * WEATHER["moss"] * WEATHER["amount"]
        c = mix(c, C["moss"], m * 1.6)
        if snow and n.z > .3:
            c = mix(C["snow"], C["snow_shadow"], .2 * (1 - t))
        return c
    sag = WEATHER["roof_sag"]
    courses = 4 if kind == "thatch" else 6
    s0 = p.stage
    for side in (-1, 1):
        p.stage = s0
        cy_ = cy + side * (L / 2 * math.cos(ang))
        cz = z0 + h - L / 2 * math.sin(ang)
        p.box((w + 2 * oh, L + .05, th), loc=(cx, cy_ - side * .0, cz + th / 2 * math.cos(ang)),
              rot=(-side * ang, 0, 0), colour=rc, bevel=.04 if kind == "thatch" else .015, sag=sag)
        # overlapping courses (thatch layers / tile rows), each a little uneven
        for i in range(courses):
            p.stage = s0 + .1 + .7 * (courses - 1 - i) / courses   # courses go on from the eave up
            f = (i + .5) / courses
            dist = L * (f - .5)
            ny, nz = -side * math.sin(ang), math.cos(ang)       # slab normal (outward)
            cyc = cy_ + side * math.cos(ang) * dist + ny * -0.0
            czc = cz - math.sin(ang) * dist
            lift = th * (.9 if kind == "thatch" else .55)
            p.box((w + 2 * oh + .04, L / courses * 1.12, th * (.7 if kind == "thatch" else .35)),
                  loc=(cx, cyc + side * math.sin(ang) * lift * side * side, czc + nz * lift),
                  rot=(-side * (ang - .12), 0, 0), colour=rc, bevel=.035 if kind == "thatch" else .012,
                  sag=sag * .6, wobble=.03 if kind == "thatch" else .012)
        if kind == "thatch":  # rounded thatch roll along each eave
            ey = cy + side * (d / 2 + oh) * .98
            ez = z0 + h - (d / 2 + oh) * math.tan(ang) + th * .4
            p.cyl(.11, .11, w + 2 * oh + .02, loc=(cx, ey, ez), rot=(0, math.pi / 2, 0), seg=8,
                  colour=C["snow"] if snow else lo)
    p.stage = s0 + .9
    # ridge cap
    p.cyl(.09, .09, w + 2 * oh + .04, loc=(cx, cy, z0 + h + .06), rot=(0, math.pi / 2, 0), seg=6,
          colour=C["snow"] if snow else mul(lo, .85))
    p.stage = s0


def gable_end(p, w, d, h, z0, colour, cx=0, cy=0):
    for side in (-1, 1):
        x = cx + side * (w / 2 - .03)
        pts = [(x, cy - d / 2, z0), (x, cy + d / 2, z0), (x, cy, z0 + h)]
        p.prism(pts, (.06 * -side, 0, 0), colour)


def timber_walls(p, w, d, hgt, z0, cx=0, cy=0, braces=True):
    def plaster(co, n):
        c = mix(C["plaster_shade"], C["plaster"], smooth(z0, z0 + hgt, co.z))
        a = WEATHER["amount"]
        c = mix(c, C["dirt"], a * .45 * smooth(z0 + .55, z0, co.z) * (.6 + .4 * noise.noise(co * 6)))   # splash
        c = mix(c, C["plaster_shade"], a * smooth(.0, .5, noise.noise(co * 2.5 + Vector((1, 5, 2)))) * .8)  # patches
        c = mix(c, C["moss"], a * .25 * smooth(.4, .7, noise.noise(co * 3 + Vector((8, 1, 4)))) * smooth(z0 + .6, z0, co.z))
        return c
    s0 = p.stage
    p.stage = max(s0, 3)
    p.box((w, d, hgt), loc=(cx, cy, z0 + hgt / 2), colour=plaster,
          bevel=.02)
    p.stage = s0
    b = .09
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.box((b, b, hgt + .02), loc=(cx + sx * w / 2, cy + sy * d / 2, z0 + hgt / 2), colour=C["beam"],
                  bevel=.015)
    # top + sill beams
    for z in (z0 + .04, z0 + hgt - .03):
        for sy in (-1, 1):
            p.box((w + .06, b, b), loc=(cx, cy + sy * d / 2, z), colour=C["beam"], bevel=.015)
        for sx in (-1, 1):
            p.box((b, d + .06, b), loc=(cx + sx * w / 2, cy, z), colour=C["beam"], bevel=.015)
    if braces:
        for sx in (-1, 1):
            # diagonal braces on the front (-y) wall
            a = math.atan2(hgt * .8, w * .3)
            p.box((b * .8, .05, math.hypot(hgt * .8, w * .3)),
                  loc=(cx + sx * (w / 2 - w * .15), cy - d / 2 - .02, z0 + hgt / 2),
                  rot=(0, sx * (math.pi / 2 - a), 0), colour=C["beam"], bevel=.01)


def plank_walls(p, w, d, hgt, z0, cx=0, cy=0, boards=5):
    """Clapboard walls: corner posts (stage 2), then overlapping horizontal boards (stage 3)."""
    s0 = p.stage
    b = .1
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.box((b, b, hgt + .02), loc=(cx + sx * w / 2, cy + sy * d / 2, z0 + hgt / 2), colour=C["beam"], bevel=.015)
    p.stage = max(s0, 3)
    p.box((w - .04, d - .04, hgt), loc=(cx, cy, z0 + hgt / 2), colour=C["plank_dark"])
    bh = hgt / boards
    for i in range(boards):
        z = z0 + bh * (i + .5)
        c = mix(C["plank_dark"], C["plank"], .35 + .65 * ((i * 7) % 5) / 4)
        for sy in (-1, 1):
            p.box((w, .04, bh * 1.08), loc=(cx, cy + sy * (d / 2 + .01), z), rot=(sy * .06, 0, 0), colour=c, bevel=.008)
        for sx in (-1, 1):
            p.box((.04, d, bh * 1.08), loc=(cx + sx * (w / 2 + .01), cy, z), rot=(0, -sx * .06, 0), colour=c, bevel=.008)
    p.stage = s0


def stone_socle(p, w, d, h, z0, cx=0, cy=0):
    """A rough stone lower wall wrapped around the walls (fieldstone look)."""
    p.box((w + .1, d + .1, h), loc=(cx, cy, z0 + h / 2), bevel=.04,
          colour=lambda co, n: mix(C["stone_dark"], C["stone"], .45 + .55 * noise.noise(co * 4 + NOISE_OFS) + .3 * max(0, n.z)))


def window(p, wnd, x, y, z, facing="front", lit=False):
    """Window glass goes into a separate piece (wnd) so it can glow at night."""
    if facing == "front":
        p.box((.36, .06, .34), loc=(x, y - .02, z), colour=C["beam"], bevel=.01)
        wnd.box((.26, .05, .24), loc=(x, y - .045, z), colour=C["window_lit"] if lit else C["window"])
        for sx in (-1, 1):  # shutters
            p.box((.15, .04, .3), loc=(x + sx * .27, y - .05, z), colour=C["p_blue"] if False else C["door"],
                  bevel=.01)
    else:
        p.box((.06, .36, .34), loc=(x + .02, y, z), colour=C["beam"], bevel=.01)
        wnd.box((.05, .26, .24), loc=(x + .045, y, z), colour=C["window_lit"] if lit else C["window"])


def banner(p, x, y, z0, colour, h=1.4):
    p.cyl(.035, .03, h, loc=(x, y, z0 + h / 2), seg=6, colour=C["plank_dark"])
    p.sphere(.05, loc=(x, y, z0 + h + .02), colour=C["log_end"], u=6, vv=4)
    # flag: slight wave via two boxes
    keep, p.player = p.player, True
    p.box((.32, .03, .26), loc=(x + .18, y, z0 + h - .18), rot=(0, 0, .15), colour=colour, bevel=.01)
    p.box((.12, .03, .26), loc=(x + .38, y - .03, z0 + h - .2), rot=(0, 0, -.25), colour=mul(colour, .85))
    p.player = keep


def woodcutter_hut(p, wnd, season="summer", player=C["p_blue"]):
    w, d, hgt = 2.6, 2.0, 1.25
    p.stage = 1  # foundation
    p.box((w + .3, d + .3, .32), loc=(0, 0, .16), colour=lambda co, n: mix(C["stone_dark"], C["stone"],
                                                                           .4 + .6 * max(0, n.z)), bevel=.05)
    z0 = .32
    p.box((.7, .3, .12), loc=(-.55, -d / 2 - .25, .06), colour=C["stone"], bevel=.03)
    p.stage = 2  # timber frame (plaster infill is tagged 3 inside timber_walls)
    timber_walls(p, w, d, hgt, z0)
    p.stage = 3  # walls, gables, door, windows
    gable_end(p, w, d, .95, z0 + hgt, C["plaster"])
    p.stage = 4  # roof, built from the eaves up
    gable_roof(p, w, d, .95, z0 + hgt, oh=.32, kind="thatch", season=season)
    p.stage = 3
    # door
    p.box((.48, .08, .8), loc=(-.55, -d / 2 - .03, z0 + .4), colour=C["door"], bevel=.02)
    p.box((.05, .04, .05), loc=(-.4, -d / 2 - .08, z0 + .42), colour=C["iron"])
    wnd.stage, wnd.max_stage = 3, p.max_stage
    window(p, wnd, .55, -d / 2, z0 + .7, "front")
    window(p, wnd, w / 2, 0, z0 + .7, "side")
    p.stage = 4.5  # chimney
    p.box((.32, .32, 1.3), loc=(.75, .35, z0 + hgt + .55), colour=lambda co, n: mix(C["stone_dark"], C["stone"],
                                                                                    smooth(1.5, 3.2, co.z)),
          bevel=.03)
    p.stage = 5  # finishing: lean-to, chopping block, banner
    for sy in (-1, 1):
        p.box((.08, .08, 1.1), loc=(w / 2 + .85, sy * .8, .55), colour=C["beam"], bevel=.01)
    p.box((.95, 1.9, .07), loc=(w / 2 + .45, 0, 1.15), rot=(0, .32, 0),
          colour=C["snow"] if season == "winter" else C["plank_dark"], bevel=.01)
    for k in range(3):
        for i in range(4):
            log_x(p, (w / 2 + .45 + (i - 1.5) * .17, 0, .1 + k * .15), length=1.5, r=.075, yaw=math.pi / 2)
    # chopping block + sign
    p.cyl(.2, .2, .3, loc=(-1.6, -1.6, .15), seg=8, colour=lambda co, n: C["log_end"] if n.z > .9 else C["bark"])
    banner(p, -1.55, .95, 0, player)
    if p.max_stage < 5 or p.site:
        construction_site(p, w, d, z0, hgt)


def construction_site(p, w, d, z0, hgt, stage=None):
    """Construction-only parts: stakes and string, scaffolding, shrinking material piles.

    Every part carries its visible range [stage, until), so one exported mesh covers the whole build;
    the shader hides what is outside the current progress. `stage` is ignored (kept for old callers).
    """
    keep = (p.stage, p.until)

    def tag(a, b):
        p.stage, p.until = a, b
    # stakes with string marking the footprint
    tag(0, 5)
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.box((.05, .05, .4), loc=(sx * (w / 2 + .45), sy * (d / 2 + .45), .2), colour=C["plank"], wobble=0)
    tag(0, 2)
    for sy in (-1, 1):
        p.box((w + .9, .015, .015), loc=(0, sy * (d / 2 + .45), .33), colour=C["snow"], wobble=0)
    for sx in (-1, 1):
        p.box((.015, d + .9, .015), loc=(sx * (w / 2 + .45), 0, .33), colour=C["snow"], wobble=0)
    # scaffolding while the frame, walls and roof go up
    tag(2, 5)
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.cyl(.04, .035, 2.3, loc=(sx * (w / 2 + .35), sy * (d / 2 + .35), 1.15), seg=6, colour=C["bark"])
    for z in (.9, 1.7):  # walkways on the back and sides only, so the front stays readable
        p.box((w + .8, .28, .04), loc=(0, d / 2 + .35, z), colour=C["plank"], bevel=.01)
        for sx in (-1, 1):
            p.box((.28, d + .8, .04), loc=(sx * (w / 2 + .35), 0, z), colour=C["plank"], bevel=.01)
    for sx in (-1, 1):  # cross brace
        p.limb((sx * (w / 2 + .35), d / 2 + .35, .1), (sx * (w / 2 + .35), -d / 2 - .35, 1.7), .025, .025,
               seg=5, colour=C["bark"])
    # materials waiting on site: the top of each pile goes first as the building grows
    n = 10
    for i in range(n):
        tag(0, 5 * (1 - i / n))
        p.box((.22, 1.1, .05), loc=(-w / 2 - .75 + (i % 2) * .05, -d / 2 + .35 + (i % 2) * .2, .03 + (i // 2) * .055),
              rot=(0, 0, .1 + (i % 2) * .05), colour=C["plank"] if i % 2 else C["plank_dark"], bevel=.01)
    n = 8
    for i in range(n):
        tag(0, 5 * (1 - i / n))
        lvl = 0 if i < 5 else 1
        j = i if lvl == 0 else i - 5
        stone_block(p, (w / 2 - .2 + (j % 3) * .36 + lvl * .18, -d / 2 - .75 - (j // 3) * .3 + lvl * .12, lvl * .22))
    p.stage, p.until = keep


def depot(p, wnd, season="summer", player=C["p_blue"]):
    """Open-sided depot shed with tiled roof and a fenced yard."""
    w, d = 3.6, 2.6
    p.box((w + .2, d + .2, .18), loc=(0, 0, .09), colour=C["stone"], bevel=.04)
    for sx in (-1, 0, 1):
        for sy in (-1, 1):
            p.box((.14, .14, 1.6), loc=(sx * w / 2, sy * d / 2, .18 + .8), colour=C["beam"], bevel=.02)
    for sy in (-1, 1):
        p.box((w + .2, .14, .14), loc=(0, sy * d / 2, 1.78), colour=C["beam"], bevel=.02)
    # back wall planks
    p.box((w, .08, 1.5), loc=(0, d / 2 - .02, .95), colour=lambda co, n: mix(C["plank_dark"], C["plank"],
                                                                              smooth(.2, 1.7, co.z)), bevel=.01)
    gable_end(p, w, d, .8, 1.85, C["plank"])
    gable_roof(p, w, d, .8, 1.85, oh=.35, kind="tile", season=season)
    # stock inside
    for i, (gx, gy) in enumerate([(-1.1, .6), (-.7, .55), (-1.0, .2)]):
        sack(p, (gx, gy, .18))
    plank_stack(p, (.2, .7, .18))
    plank_stack(p, (.2, .7, .4))
    for i in range(3):
        stone_block(p, (1.1 + (i % 2) * .3, .5 - i * .25, .18))
    log_pile(p, .9, -.6, yaw=0.0, rows=(3, 2, 1))
    # sign board with player colour
    p.box((.9, .06, .35), loc=(0, -d / 2 - .05, 2.0), colour=player, bevel=.02)
    banner(p, w / 2 + .5, -d / 2 - .3, 0, player, h=1.8)


def write_palette_json(path):
    """palette.json is generated from PAL and WEATHER here: edit kit.py, then run `python kit.py PATH`."""
    import json
    with open(path, "w") as f:
        json.dump({"note": "Generated from art/tools/kit.py (PAL, WEATHER). sRGB hex. Do not edit by hand.",
                   "colours": PAL, "weathering": WEATHER}, f, indent=1)
        f.write("\n")


if __name__ == "__main__":
    import sys
    write_palette_json(sys.argv[1])
