"""The raiders' camp beside the player's own buildings, at one scale (batch 10b, worker C).

usage: python art/tools/raider_overview.py [OUT]     (default art/reference/extra/raider-camp-vs-town.jpg)

Row: raider-camp, raider-camp-burnt, house-0, guard-tower, porter-lodge, variant 0, finished. An asset
that has no model yet (the guard tower lands with worker G) is left out: run it again once it does.
"""
import sys, os, shutil
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build

ROW = ["raider-camp", "raider-camp-burnt", "house-0", "guard-tower", "porter-lodge"]


def main(argv):
    out = argv[0] if argv else os.path.join(build.REF_DIR, "extra", "raider-camp-vs-town.jpg")
    metas = build.load_assets()
    res = []
    for i, aid in enumerate(a for a in ROW if a in metas):
        bm = build.filtered(build.build_variant(metas[aid], 0, None)[0], 5)
        res.append((i, None, bm, {}, build.stats(bm)))
    print("in the row:", [a for a in ROW if a in metas], "missing:", [a for a in ROW if a not in metas])
    tmp = os.path.join(os.path.dirname(out) or ".", ".tmp_raiders")
    meta = {"id": os.path.splitext(os.path.basename(out))[0], "kind": "prop"}
    shutil.move(build.render_sheet(meta, res, tmp), out)
    shutil.rmtree(tmp, ignore_errors=True)
    if os.path.isdir(build.SHARED_REVIEW):
        shutil.copy(out, os.path.join(build.SHARED_REVIEW, os.path.basename(out)))
    print("wrote", out)


if __name__ == "__main__":
    main(sys.argv[1:])
