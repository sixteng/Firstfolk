"""The settler: the one body every worker shares (kind settler).

- 6 looks: skin, hair colour and style, beard, tunic, body height/width (sizes from the seeded rng).
- Professions swap a hat (hat-<profession>) on the `hat` socket and a tool (tool-<name>) on `tool`.
- The exported mesh is the rest pose (idle, frame 0). Motion comes from vertex animation textures
  baked by art/tools/vat.py from the same procedural body (see META["vat"]).
- Sockets: `carry` (bottom of a good held in both hands in front), `hat` (top of the head),
  `tool` (right-hand grip). Their per-frame positions and rotations are in the VAT json.
"""
import parts.settler as S

META = {
    "id": "settler",
    "kind": "settler",
    "variants": 6,
    "name": "Settler",
    "vat": {"json": "models/settler/vat.json", "format": "RGBA16F little-endian, width = vertex count, one row per frame"},
    "professions": {
        "carrier":     {"hat": "hat-carrier",     "tool": None},
        "woodcutter":  {"hat": "hat-woodcutter",  "tool": "tool-axe"},
        "builder":     {"hat": "hat-builder",     "tool": "tool-hammer"},
        "stonecutter": {"hat": "hat-stonecutter", "tool": "tool-pick"},
        "farmer":      {"hat": "hat-farmer",      "tool": "tool-scythe"},
        "miner":       {"hat": "hat-miner",       "tool": "tool-pick"},
        "baker":       {"hat": "hat-baker",       "tool": None},
        "sawyer":      {"hat": "hat-builder",     "tool": "tool-saw"},
    },
}


def build(a, pose=None):
    lk = S.look(a.variant, a.rng)
    socks = S.draw(a.p, lk, pose or S.pose_idle(0))
    for k, (pos, rot) in socks.items():
        a.socket(k, pos, S.yaw_of(rot))
    S.mark_vids(a.p)
    return socks
