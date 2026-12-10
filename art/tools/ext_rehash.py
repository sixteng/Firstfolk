"""Batch 9: adding the ext_<k> sockets changes every workshop's mesh hash (sockets are part of it), but
not one vertex. A reference picture shows only geometry, so it stays exact. This refreshes
art/reference/index.json for a building ONLY when its hash without the ext sockets equals the recorded
one, i.e. when the picture provably still matches; anything else is left stale for build.py to re-render.

usage: python art/tools/ext_rehash.py [ID ...]   (default: every building in production.json)
"""
import sys, os, json
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build as B


def main(argv):
    ids = argv or [b["id"] for b in json.load(open(os.path.join(B.ROOT, "mods", "base", "production.json")))["buildings"]]
    path = os.path.join(B.REF_DIR, "index.json")
    idx = json.load(open(path))
    assets = B.load_assets()
    for aid in ids:
        meta = assets[aid]
        full, bare = [], []
        for v in range(meta.get("variants", 1)):
            for season in meta.get("seasons") or [None]:
                bm, s = B.build_variant(meta, v, season or "summer")
                full.append((v, season, bm, s, None))
                bare.append((v, season, bm, {k: x for k, x in s.items() if not k.startswith("socket_ext_")}, None))
        old, h_bare, h_full = idx.get(aid, {}).get("meshHash"), B.mesh_hash(bare), B.mesh_hash(full)
        if old == h_full:
            print(f"{aid}: up to date")
        elif old == h_bare:
            idx[aid]["meshHash"] = h_full
            print(f"{aid}: only ext sockets changed, picture still exact -> {h_full}")
        else:
            print(f"{aid}: geometry changed, left stale (re-render with build.py)")
    with open(path, "w") as f:
        json.dump(dict(sorted(idx.items())), f, indent=1)   # as build.py writes it


if __name__ == "__main__":
    main(sys.argv[1:])
