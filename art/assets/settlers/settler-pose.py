"""Static key poses of the settler dressed for each profession, for reviewing the look.

Not used by the game (it plays the VAT clips of `settler`). Each variant is one pose + profession.
"""
import parts.settler as S
import parts.settler_props as P
from parts.settler import Vector

POSES = [  # (label, look variant, pose, hat, tool)
    ("idle carrier",          0, lambda: S.pose_idle(0),        "carrier",     None),
    ("walk carrier",          1, lambda: S.pose_walk(.25),      "carrier",     None),
    ("walk-carry carrier",    2, lambda: S.pose_walk_carry(.25), "carrier",    "sack"),
    ("chop woodcutter",       3, lambda: S.pose_chop(.55),      "woodcutter",  "axe"),
    ("hammer builder",        4, lambda: S.pose_hammer(.55),    "builder",     "hammer"),
    ("pick miner",            5, lambda: S.pose_chop(.3),       "miner",       "pick"),
    ("scythe farmer",         0, S.pose_scythe,                 "farmer",      "scythe"),
    ("saw sawyer",            1, S.pose_saw,                    "builder",     "saw"),
    ("hold stonecutter",      2, S.pose_hold,                   "stonecutter", "pick"),
    ("idle baker",            3, lambda: S.pose_idle(.3),       "baker",       None),
    ("prospect prospector",   4, lambda: S.pose_prospect(.3),   "miner",       "pick"),
]

META = {
    "id": "settler-pose",
    "kind": "settler",
    "variants": len(POSES),
    "name": "Settler poses (review only)",
    "review_only": True,
    "poses": [x[0] for x in POSES],
}


def build(a):
    label, lv, pose, hat, tool = POSES[a.variant]
    import random
    lk = S.look(lv, random.Random(lv * 7919 + 1))

    def extra(p, socks):
        pos, rot = socks["hat"]
        S.at(p, lambda q: P.hat(q, hat, random.Random(lv), lv), pos, rot)
        if tool == "sack":
            pos, rot = socks["carry"]
            S.at(p, lambda q: S.kit.sack(q, (0, 0, 0)), pos, rot)
        elif tool:
            pos, rot = socks["tool"]
            S.at(p, lambda q: P.tool(q, tool, random.Random(lv), lv), pos, rot)
    socks = S.draw(a.p, lk, pose(), extra)
    for k, (pos, rot) in socks.items():
        a.socket(k, pos, S.yaw_of(rot))
    S.clean(a.p)
