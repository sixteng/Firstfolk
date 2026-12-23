"""Guard tower: the earliest lookout, claiming the land around it while a settler stands guard.

Silhouette: tall, light and open: four splayed log legs on field stones, cross-braced, a railed platform
high above the trees, a small steep pyramid roof and a long pennant. The tallest thing in an early
village. 2 planks + 1 stone, so rough poles and boards: no stone walls, shield board or weapons (that is
the watchtower). A pole ladder climbs the right side; a tiny watchman's hut sits between the legs.

Life: a lantern under the eaves on two opposite corners, so one shows from every turn (glow_0 on the
platform floor; lit while the tower is manned), and the pennant faces the wind (hub_0).
Guards stand at guard_0 (front rail, looking out) and guard_1 (back rail): the roof is narrower than the
platform so whoever is on the camera's side shows from above.
Front = -y. The roof peak and the pennant pole stand on the model's origin.
"""
import math
import kit
from kit import C, mix, mul
from parts import backs as B
from parts import life
from parts import lookout as lk
from parts import settlement as S

META = {
    "id": "guard-tower",
    "kind": "building",
    "size": "small",
    "variants": 6,
    "name": "Guard tower",
    "no_stock": True,
    "effects": {"glow_0": {"radius": 0.5}, "hub_0": {"motion": "windward", "sway": 0.3}},
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    roof = ("thatch", "shingle", "thatch", "shingle", "thatch", "shingle")[v % 6]
    fill = ("cross", "bars", "boards", "cross", "bars", "boards")[v % 6]
    squared = v % 3 == 1                    # hewn legs instead of round logs
    a.mirror = v % 2 == 1
    b0 = r.uniform(.98, 1.06)               # leg spread (half) at the ground
    b1 = .74                                # ... and under the platform
    zp = r.uniform(3.5, 3.65)               # platform floor
    hp = 1.02                               # platform half-width
    ze = zp + r.uniform(1.44, 1.5)          # eaves
    rise = r.uniform(1.4, 1.48)
    corners = [(sx, sy) for sx in (-1, 1) for sy in (-1, 1)]

    def leg(z):                             # half-spread of the legs at height z
        return b0 + (b1 - b0) * (z - .2) / (zp - .2)

    # ---- 1 field-stone footings, the hut's floor, the doorstep
    p.stage = 1
    for i, (sx, sy) in enumerate(corners):
        p.sphere(.27, loc=(sx * (b0 + .01), sy * (b0 + .01), .13), scale=(1.1, 1, .75), rot=(0, 0, i * 1.3), ico=1,
                 jitter=.25, seed=v * 4 + i, smooth_shade=False,
                 colour=lambda co, n: mix(C["stone_dark"], C["stone"], .4 + .6 * max(0, n.z)))
    hx, hy, hh, z0 = .58, .55, 1.12, .12    # the hut: half sizes, wall height, floor
    p.box((2 * hx + .1, 2 * hy + .1, z0), loc=(0, 0, z0 / 2), colour=C["plank_dark"], wobble=.01)
    dx = -.24
    p.box((.52, .26, .08), loc=(dx, -hy - .2, .04), colour=C["stone"], wobble=.01)

    # ---- 2 legs and braces
    p.stage = 2
    timber = C["beam"] if squared else C["bark"]
    for sx, sy in corners:
        q0, q1 = (sx * leg(.12), sy * leg(.12), .12), (sx * b1, sy * b1, zp - .05)
        if squared:
            p.limb(q0, q1, .13, .115, seg=4, colour=timber)
        else:
            p.limb(q0, q1, .115, .095, seg=7, colour=timber)
    zg = 1.72                               # girts, and the cross-braced bay above them
    for side in lk.SIDES:
        e = leg(zg) + .04
        p.limb((*lk.on_side(side, -e - .14, e), zg), (*lk.on_side(side, e + .14, e), zg), .06, .055, seg=5, colour=C["bark"])
        lo_, hi_ = leg(zg + .1) + .05, leg(zp - .3) + .05
        for s in (-1, 1):
            p.limb((*lk.on_side(side, -s * lo_, lo_ + .02 * s), zg + .1), (*lk.on_side(side, s * hi_, hi_ + .02 * s), zp - .3),
                   .042, .038, seg=4, colour=C["plank_dark"])
    for side in lk.SIDES[1:]:               # one long brace per lower bay; the front stays open for the door
        s = -1 if side == (0, 1) else 1
        p.limb((*lk.on_side(side, -s * leg(.35), leg(.35) + .06), .35), (*lk.on_side(side, s * leg(1.6), leg(1.6) + .06), 1.6),
               .045, .04, seg=4, colour=C["plank_dark"])

    # ---- 3 platform, rails, ladder, and the watchman's hut
    p.stage = 3
    for s in (-1, 1):                       # bearers stick out front and back
        p.box((.13, 2 * hp + .3, .13), loc=(s * b1, 0, zp - .11), colour=C["beam"], wobble=.01)
    n = 7
    for i in range(n):
        x = -hp + (i + .5) * 2 * hp / n
        p.box((2 * hp / n + .004, 2 * hp + .04 * ((i * 5) % 3 - 1), .06), loc=(x, 0, zp - .03), wobble=.008,
              colour=mix(C["plank_dark"], C["plank"], .35 + .6 * ((i * 3) % 4) / 3))
    p.stage = 3.3
    rh, e, gap = .6, hp - .05, .3
    for side in (lk.SIDES[0], lk.SIDES[2], lk.SIDES[3]):
        lk.rail(p, e, zp, side, -e, e, h=rh, fill=fill)
    for u0, u1 in ((-e, -gap), (gap, e)):   # the right side leaves a gap where the ladder comes up
        lk.rail(p, e, zp, lk.SIDES[1], u0, u1, h=rh, fill="bars")
    lk.ladder(p, (hp + .72, 0, .02), (hp + .02, 0, zp + .75))
    pr = .7                                 # roof posts and the ring beam they carry
    for sx, sy in corners:
        p.box((.1, .1, ze - zp), loc=(sx * pr, sy * pr, (ze + zp) / 2), colour=C["beam"], wobble=.01)
    for s in (-1, 1):
        p.box((2 * pr + .3, .1, .1), loc=(0, s * pr, ze), colour=C["beam"], wobble=.01)
        p.box((.1, 2 * pr + .3, .1), loc=(s * pr, 0, ze - .02), colour=C["beam"], wobble=.01)

    p.stage = 3
    kit.plank_walls(p, 2 * hx, 2 * hy, hh, z0, boards=4)
    p.box((.46, .07, .84), loc=(dx, -hy - .04, z0 + .42), colour=C["door"], wobble=.01)
    for zz in (.2, .62):
        p.box((.38, .02, .04), loc=(dx, -hy - .085, z0 + zz), colour=C["iron"], wobble=0)
    p.box((.04, .04, .06), loc=(dx + .15, -hy - .09, z0 + .42), colour=C["iron"], wobble=0)
    S.window(a, .28, -hy - .02, z0 + .62, "front", shutter=False, w=.22, h=.24)
    B.back_window(a, .1, hy + .02, z0 + .62, w=.24, h=.22, shutter=None)

    # ---- 4 roofs
    p.stage = 4
    for i in range(5):                      # the hut's board roof, falling to the back
        x = -hx - .02 + (i + .5) * (2 * hx + .04) / 5
        p.box((.235, 2 * hy + .34, .05), loc=(x, 0, z0 + hh + .11), rot=(-.12, 0, 0), wobble=.012,
              colour=mix(C["plank_dark"], C["plank"], .2 + .5 * ((i * 3) % 4) / 3))
    top = lk.pyramid_roof(p, .86, ze + .04, rise, kind=roof)

    # ---- 5 lanterns, pennant, yard
    p.stage = 5
    for i, (cx, cy) in enumerate(((.42, -pr), (-.42, pr))):
        life.lantern(a, cx, cy, ze - .15, "glow_0", out=(0, 1 if i else -1), bracket=.17)
    lk.windward_pennant(a, top, 0, L=r.uniform(.78, .9))
    a.socket("glow_0", (0, 0, zp + .01))
    # left side: a bench, a barrel or a hoist rope with a bucket; back: firewood or a splitting block
    if v % 3 == 0:
        S.bench(p, -b0 - .32, -.1, yaw=math.pi / 2, L=.8)
        S.barrel(p, -b0 - .3, .62)
    elif v % 3 == 1:
        S.barrel(p, -b0 - .3, -.45)
        S.barrel(p, -b0 - .36, .0, s=.8)
    else:
        S.bench(p, .55, -b0 - .35, L=.7)
        S.barrel(p, -b0 - .3, .2)
    if v % 3 != 0:                          # a hoist: beam, rope and bucket on the left
        yb, zb = .42, r.uniform(.9, 1.6)
        p.limb((-pr, yb, zp + rh + .5), (-hp - .42, yb, zp + rh + .62), .035, .03, seg=4, colour=C["beam"])
        p.limb((-hp - .36, yb, zp + rh + .6), (-hp - .36, yb, zb + .26), .012, .012, seg=3, colour=C["sack_tie"])
        p.cyl(.1, .13, .22, loc=(-hp - .36, yb, zb + .1), seg=7, colour=C["plank_dark"])
    if v % 2 == 0:
        B.firewood_stack(p, 0, b0 + .32, L=.95, h=.45, dep=.3)
    else:
        B.firewood_stack(p, -.4, b0 + .3, L=.6, h=.35, dep=.28, roof=False)
        B.split_block(p, .5, b0 + .42, billets=2, seed=v)

    a.socket("guard_0", (-.3, -.76, zp), yaw=0.0)
    a.socket("guard_1", (.3, .76, zp), yaw=math.pi)
    a.socket("door", (dx, -b0 - .15, 0))
    a.socket("entry", (dx, -b0 - 1.15, 0))
    S.site(p, 2 * b0, 2 * b0, 0, zp - .1, planks_at=(-b0 - .85, -.7), stones_at=(b0 - .1, -b0 - .75), n_stones=6)
    # one more scaffold walkway, just under the platform
    keep, (p.stage, p.until) = (p.stage, p.until), (2, 5)
    o = b0 + .35
    p.box((2 * o + .1, .28, .04), loc=(0, o, zp - .75), colour=C["plank"], wobble=0)
    for s in (-1, 1):
        p.box((.28, 2 * o + .1, .04), loc=(s * o, 0, zp - .75), colour=C["plank"], wobble=0)
    p.stage, p.until = keep
