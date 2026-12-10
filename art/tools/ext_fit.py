"""Find room for the extension sockets ext_0..ext_3 on every workshop (batch 9, worker Z1).

usage:
  python art/tools/ext_fit.py [ID ...] [--json OUT]

For each building it builds every variant (as build.py does), rasterises a top view of the finished
building (anything standing above the ground) and keep-out circles round door, entry, the door path,
work_<n>, in_<n>/out_<n> piles and glow/smoke/spark sockets, then looks for room for the placeholder
box (0.75 x 0.65 world units) that is free in ALL variants. It prints proposals in kit metres; the
chosen ones are hand-checked and live in art/tools/parts/extensions.py (EXT_SOCKETS).
"""
import sys, os, json, math
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import numpy as np
import build as B

CELL = .04                   # world units per raster cell
BOX = (.75, .65)             # placeholder: x (across), z/y (depth), world units
MAXR = 1.75                  # socket centre at most this far from the building centre (world units)
KEEP = {"door": .32, "entry": .32, "work_": .32, "in_": .34, "out_": .34, "glow_": .3, "smoke_": .22,
        "spark_": .22}
PATH_HALF = .3               # half width of the door path (world units)
EXT_IDS = None


def workshops():
    d = json.load(open(os.path.join(B.ROOT, "mods", "base", "production.json")))
    return [b["id"] for b in d["buildings"]]


def raster(results):
    """Occupancy grid over [-R, R]^2 (world units, Blender x/y after build scaling), union of all variants."""
    R = 3.2
    n = int(2 * R / CELL)
    occ = np.zeros((n, n), bool)
    keep = np.zeros((n, n), bool)
    xs = (np.arange(n) + .5) * CELL - R
    X, Y = np.meshgrid(xs, xs, indexing="xy")   # Y rows, X cols
    pads = []
    for v, season, bm, socks, s in results:
        S, U = bm.verts.layers.float.get("_STAGE"), bm.verts.layers.float.get("_UNTIL")
        for f in bm.faces:
            vs = f.verts
            if not all(x[S] <= 5 < x[U] for x in vs):
                continue
            if max(x.co.z for x in vs) < .03:    # ground decals (mud, paths, flat stones)
                continue
            pts = [(x.co.x, x.co.y) for x in vs]
            for i in range(1, len(pts) - 1):
                tri(occ, pts[0], pts[i], pts[i + 1], R)
        lo, hi = s["lo"], s["hi"]
        pads.append((max(-lo.x, hi.x) * .8, max(-lo.y, hi.y) * .8))
        for k, (loc, yaw) in socks.items():
            k = k[len("socket_"):]
            for pre, rad in KEEP.items():
                if k == pre or (pre.endswith("_") and k.startswith(pre)):
                    keep |= (X - loc.x) ** 2 + (Y - loc.y) ** 2 < rad ** 2
        if "socket_door" in socks:
            d, e = socks["socket_door"][0], socks["socket_entry"][0]
            # from the door out past the entry to the edge of the yard
            for t in np.linspace(0, 3, 40):
                px, py = d.x + (e.x - d.x) * t, d.y + (e.y - d.y) * t
                keep |= (X - px) ** 2 + (Y - py) ** 2 < PATH_HALF ** 2
    pad = (min(min(p[0] for p in pads), 1.6), min(min(p[1] for p in pads), 1.6))
    return occ, keep, X, Y, R, pad


def tri(occ, a, b, c, R):
    n = occ.shape[0]
    x0, x1 = min(a[0], b[0], c[0]), max(a[0], b[0], c[0])
    y0, y1 = min(a[1], b[1], c[1]), max(a[1], b[1], c[1])
    i0, i1 = max(0, int((x0 + R) / CELL)), min(n - 1, int((x1 + R) / CELL))
    j0, j1 = max(0, int((y0 + R) / CELL)), min(n - 1, int((y1 + R) / CELL))
    if i1 < i0 or j1 < j0:
        return
    xs = (np.arange(i0, i1 + 1) + .5) * CELL - R
    ys = (np.arange(j0, j1 + 1) + .5) * CELL - R
    X, Y = np.meshgrid(xs, ys, indexing="xy")

    def e(p, q):
        return (q[0] - p[0]) * (Y - p[1]) - (q[1] - p[1]) * (X - p[0])
    w0, w1, w2 = e(b, c), e(c, a), e(a, b)
    ins = ((w0 >= 0) & (w1 >= 0) & (w2 >= 0)) | ((w0 <= 0) & (w1 <= 0) & (w2 <= 0))
    # also mark cells that a thin triangle merely touches: dilate by one cell
    occ[j0:j1 + 1, i0:i1 + 1] |= ins
    occ[j0:j1 + 1, i0:i1 + 1] |= False


def box_mask(X, Y, cx, cy, s=1.0):
    return (abs(X - cx) <= BOX[0] / 2 * s) & (abs(Y - cy) <= BOX[1] / 2 * s)


SQ3 = math.sqrt(3)
# Rotation 0 has its door on the south-west neighbour (World: doorOfRotation(0) = 4); a mirrored variant
# swaps left and right, so both front neighbours stay free and the extensions take the other four:
# ext_0 west (left), ext_1 east (right), ext_2 north-west and ext_3 north-east (behind).
HEXES = {"c": (0, 0), "w": (-SQ3, 0), "e": (SQ3, 0), "nw": (-SQ3 / 2, 1.5), "ne": (SQ3 / 2, 1.5)}
SLOT_HEX = {0: "w", 1: "e", 2: "nw", 3: "ne"}


def in_hex(x, y, h, shrink=.0):
    cx, cy = HEXES[h]
    dx, dy = abs(x - cx), abs(y - cy)
    r = 1 - shrink
    return dx <= SQ3 / 2 * r and dy + dx / SQ3 <= r


def box_in_yard(x, y):
    hw, hd = BOX[0] / 2, BOX[1] / 2
    pts = [(x + i * hw, y + j * hd) for i in (-1, 0, 1) for j in (-1, 0, 1)]
    return all(any(in_hex(px, py, h) for h in HEXES) for px, py in pts)


def fit(results):
    occ, keep, X, Y, R, pad = raster(results)
    blocked = occ | keep
    taken = np.zeros_like(blocked)
    out = {}
    cands = [(float(x), float(y)) for x in np.arange(-2.6, 2.61, .05) for y in np.arange(-.6, 2.61, .05)]
    for k in range(4):
        h = SLOT_HEX[k]
        tx, ty = HEXES[h]
        best = None
        for (x, y) in cands:
            if not (in_hex(x, y, h) or (in_hex(x, y, "c") and x * tx + y * ty > .55 * math.hypot(tx, ty) * math.hypot(x, y))):
                continue
            if not box_in_yard(x, y):
                continue
            m = box_mask(X, Y, x, y, .95)
            if (blocked & m).any() or (taken & m).any():
                continue
            # hug the building: close to the centre, and towards the slot's own hex
            off = math.hypot(x - tx, y - ty)
            score = math.hypot(x, y) + .35 * off
            if best is None or score < best[0]:
                best = (score, x, y)
        if best:
            _, x, y = best
            taken |= box_mask(X, Y, x, y, 1.1)
            out[k] = (round(x / B.SCALE, 2), round(y / B.SCALE, 2), h)
        else:
            out[k] = None
    return out, pad


def main(argv):
    ids = [a for a in argv if not a.startswith("--") and not a.endswith(".json")] or workshops()
    assets = B.load_assets()
    res = {}
    for aid in ids:
        meta = assets[aid]
        results = []
        for v in range(meta.get("variants", 1)):
            bm, socks = B.build_variant(meta, v, "summer")
            # in the pre-mirror frame: un-mirror geometry and sockets (ext sockets are added pre-mirror)
            # so that one socket table works for every variant
            # build_variant already mirrored, so mirror back
            ctx_mirror = any(False for _ in ())
            results.append((v, None, bm, socks, B.stats(bm)))
        # mirrored variants: flip x back so all variants share the authoring frame
        fixed = []
        for v, s_, bm, socks, st in results:
            if mirrored(meta, v):
                import bmesh
                from mathutils import Matrix, Vector
                bmesh.ops.transform(bm, matrix=Matrix.Diagonal((-1, 1, 1, 1)), verts=bm.verts[:])
                socks = {k: (Vector((-l.x, l.y, l.z)), -yw) for k, (l, yw) in socks.items()}
                st = B.stats(bm)
            fixed.append((v, s_, bm, socks, st))
        out, pad = fit(fixed)
        res[aid] = {"pad": pad, "ext": out}
        print(aid, "pad", tuple(round(p / B.SCALE, 2) for p in pad), out, flush=True)
    if "--json" in argv:
        json.dump(res, open(argv[argv.index("--json") + 1], "w"), indent=1)


def mirrored(meta, v):
    # build_variant doesn't return the flag; re-run the asset's build on a dummy ctx to read it
    ctx = B.Ctx(meta, v, "summer")
    meta["_mod"].build(ctx)
    return ctx.mirror


if __name__ == "__main__":
    main(sys.argv[1:])
