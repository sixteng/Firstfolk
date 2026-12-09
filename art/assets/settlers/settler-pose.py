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
    ("scythe farmer",         0, lambda: S.pose_mow(.0),                 "farmer",      "scythe"),
    ("saw sawyer",            1, S.pose_saw,                    "builder",     "saw"),
    ("hold stonecutter",      2, S.pose_hold,                   "stonecutter", "pick"),
    ("idle baker",            3, lambda: S.pose_idle(.3),       "baker",       None),
    ("prospect prospector",   4, lambda: S.pose_prospect(.3),   "miner",       "pick"),
    ("dig forester",          5, lambda: S.pose_dig(.6),        "woodcutter",  "spade"),
    ("stir brewer",           0, lambda: S.pose_stir(.25),      "brewer",       "paddle"),
    ("knead baker",           1, lambda: S.pose_knead(.5),      "baker",       None),
    ("carry-sack miller",     2, lambda: S.pose_carry_sack(.55), "miller",      "sack"),
    ("tend farmer",           3, lambda: S.pose_tend(.12),      "farmer",      None),
    ("mow farmer",            4, lambda: S.pose_mow(.2),        "farmer",      "scythe"),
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
            try:
                S.at(p, lambda q: P.tool(q, tool, random.Random(lv), lv), pos, rot)
            except ValueError:   # spade/paddle come from the hats-and-tools worker; until then no tool
                pass
    socks = S.draw(a.p, lk, pose(), extra)
    for k, (pos, rot) in socks.items():
        a.socket(k, pos, S.yaw_of(rot))
    S.clean(a.p)
