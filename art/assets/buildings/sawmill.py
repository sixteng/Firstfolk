"""Sawmill: logs in, planks and offcuts out.

The job reads from the camera through one prop: a tall frame saw (two posts, a cross head and a
bright vertical blade) standing over a log that lies on trestles and runs out past the open shed.
Layout, front = -y:
- left: the sawyer's cottage (door, windows, chimney)
- right: an open pole shed with a lean-to roof sloping to the back, so the saw frame and the log
  in front of it stay visible from the game camera
"""
import math
import kit
from kit import C, mix, smooth
from parts import producers as pr

META = {
    "id": "sawmill",             # = building id in mods/base/production.json
    "kind": "building",
    "size": "medium",
    "variants": 6,
    "name": "Sawmill",
}


def build(a):
    p, r, v = a.p, a.rng, a.variant
    walls = ("timber", "plank", "stone", "timber", "plank", "timber")[v % 6]
    roof = ("thatch", "tile", "thatch", "tile", "thatch", "thatch")[v % 6]
    shed_roof = ("plank", "plank", "thatch", "plank", "tile", "plank")[v % 6]
    a.mirror = v % 2 == 1

    # cottage on the left, open saw shed on the right
    hw, hd = r.uniform(1.9, 2.15), r.uniform(1.75, 1.95)
    hgt, pitch = r.uniform(1.1, 1.25), r.uniform(.85, 1.0)
    hx = -1.45
    sw, sd = r.uniform(1.9, 2.1), r.uniform(1.55, 1.7)
    sx = hx + hw / 2 + sw / 2 + .05
    sy = .25   # the shed sits back; the saw stands in the open yard in front of it
    W = sx + sw / 2 - (hx - hw / 2)          # whole footprint, for the construction site
    cx = (sx + sw / 2 + hx - hw / 2) / 2

    p.stage = 1  # foundation: plinth under the cottage, a packed-earth floor under the shed
    p.box((hw + .3, hd + .3, .3), loc=(hx, 0, .15), bevel=.05,
          colour=lambda co, n: mix(C["stone_dark"], C["stone"], .4 + .6 * max(0, n.z)))
    z0 = .3
    door_x = hx + r.uniform(-.35, -.1)
    p.box((.66, .3, .12), loc=(door_x, -hd / 2 - .25, .06), colour=C["stone"], bevel=.03)
    p.box((sw + .2, sd + 1.2, .06), loc=(sx, sy - .5, .03), colour=C["dirt"], bevel=.02, wobble=.01)

    # cottage: frame (2), walls/gables/door/windows (3), roof (4)
    p.stage = 2
    if walls == "plank":
        kit.plank_walls(p, hw, hd, hgt, z0, cx=hx)
    else:
        kit.timber_walls(p, hw, hd, hgt, z0, cx=hx, braces=r.random() < .6)
    p.stage = 3
    if walls == "stone":
        kit.stone_socle(p, hw, hd, .55, z0, cx=hx)
    kit.gable_end(p, hw, hd, pitch, z0 + hgt, C["plaster"] if walls == "timber" else C["plank"], cx=hx)
    p.box((.46, .08, .78), loc=(door_x, -hd / 2 - .03, z0 + .39), colour=C["door"], bevel=.02)
    p.box((.05, .04, .05), loc=(door_x + .14, -hd / 2 - .08, z0 + .41), colour=C["iron"])
    kit.window(p, a.wnd, door_x + .8, -hd / 2, z0 + .68, "front")
    kit.window(p, a.wnd, hx - hw / 2, r.uniform(-.3, .3), z0 + .68, "side")
    p.stage = 4
    kit.gable_roof(p, hw, hd, pitch, z0 + hgt, cx=hx, oh=r.uniform(.26, .32), kind=roof)
    p.stage = 4.5
    chx = hx + r.uniform(-.55, -.2)
    p.box((.3, .3, 1.25), loc=(chx, .3, z0 + hgt + .5), bevel=.03,
          colour=lambda co, n: mix(C["stone_dark"], C["stone"], smooth(1.5, 3.0, co.z)))

    # open saw shed: posts (2), lean-to roof high at the front, low at the back (4)
    front_h, back_h = r.uniform(1.8, 1.95), 1.3
    p.stage = 2
    posts = [(-1, -1), (1, -1), (-1, 1), (1, 1), (0, 1)]
    for px, py in posts:
        hh = front_h if py < 0 else back_h
        p.box((.13, .13, hh), loc=(sx + px * (sw / 2 - .05), sy + py * (sd / 2 - .05), hh / 2), colour=C["beam"], bevel=.02)
    p.box((sw + .1, .13, .13), loc=(sx, sy - sd / 2 + .05, front_h - .05), colour=C["beam"], bevel=.02)
    p.box((sw + .1, .13, .13), loc=(sx, sy + sd / 2 - .05, back_h - .05), colour=C["beam"], bevel=.02)
    ang = math.atan2(front_h - back_h, sd)
    for px in (-1, 1):  # rafters + knee braces
        p.box((.1, math.hypot(sd, front_h - back_h) + .4, .1), loc=(sx + px * (sw / 2 - .05), sy, (front_h + back_h) / 2 - .02),
              rot=(-ang, 0, 0), colour=C["beam"], bevel=.015)
        p.limb((sx + px * (sw / 2 - .05), sy - sd / 2 + .05, front_h - .5), (sx + px * (sw / 2 - .45), sy - sd / 2 + .05, front_h - .08),
               .035, .035, seg=5, colour=C["beam"])
    p.stage = 3  # back wall boards: half height, so the shed stays open
    for i in range(5):
        c = mix(C["plank_dark"], C["plank"], .3 + .7 * ((i * 3) % 5) / 4)
        p.box((sw - .1, .05, .19), loc=(sx, sy + sd / 2 - .02, .12 + i * .2), rot=(.05, 0, 0), colour=c, bevel=.008)
    p.stage = 4
    pr.lean_to_roof(p, sx, sy, sw, sd, front_h, back_h, kind=shed_roof)

    # finishing: the frame saw over the log trestles, sawdust, signs of work
    p.stage = 5
    saw_x = sx + r.uniform(-.15, .15)
    saw_y = sy - sd / 2 - .8
    log_len = r.uniform(2.8, 3.0)
    pr.frame_saw(p, saw_x, saw_y, h=r.uniform(2.2, 2.35))
    # a fat log on two trestles runs from the shed out through the frame towards the front;
    # the front half is already sawn: dark kerfs along the top
    for ty in (saw_y + .85, saw_y - .75):
        pr.trestle(p, saw_x, ty, w=.75, h=.55)
    ly = saw_y - .15
    kit.log_x(p, (saw_x, ly, .78), length=log_len, r=.18, yaw=math.pi / 2)
    for kx in (-.07, .07):
        p.box((.025, log_len * .5, .03), loc=(saw_x + kx, ly - log_len * .25, .95), colour=C["bark_dark"])
    pr.sawdust(p, saw_x + .25, saw_y - .2, r=.45)
    pr.sawdust(p, saw_x - .3, saw_y + .6, r=.3)
    a.socket("work_0", (saw_x + .45, saw_y - .35, 0), yaw=math.pi / 2)

    # stock spots: logs waiting behind the shed side, planks under the roof, offcuts by the cottage
    a.socket("in_0", (sx + sw / 2 + .5, sy - .2, 0), yaw=0)
    a.socket("out_0", (sx + .5, sy + .3, .06), yaw=math.pi / 2)
    a.socket("out_1", (hx + hw / 2 - .25, -hd / 2 - .75, 0), yaw=0)

    kit.banner(p, hx - hw / 2 - .1, hd / 2 - .05, 0, C["p_blue"], h=r.uniform(1.3, 1.6))
    extras = ["barrel", "bench", "stump", "grindstone"]
    r.shuffle(extras)
    for e in extras[:r.randint(1, 3)]:
        if e == "barrel":
            p.cyl(.17, .15, .38, loc=(hx - hw / 2 - .25, -hd / 2 + .15, .19), seg=10,
                  colour=lambda co, n: C["iron"] if abs(co.z - .08) < .03 or abs(co.z - .3) < .03 else C["plank_dark"])
        elif e == "bench":
            bx = door_x - .75 if door_x - .75 > hx - hw / 2 else door_x + .85
            p.box((.6, .22, .05), loc=(bx, -hd / 2 - .32, .3), colour=C["plank"], bevel=.01)
            for k in (-1, 1):
                p.box((.06, .18, .28), loc=(bx + k * .24, -hd / 2 - .32, .14), colour=C["plank_dark"])
        elif e == "stump":
            kit.stump(p, hx - hw / 2 + .1, -hd / 2 - .95, s=r.uniform(.8, 1.05))
        elif e == "grindstone":
            pr.grindstone(p, hx + hw / 2 - .1, hd / 2 + .4)

    a.socket("door", (door_x, -hd / 2 - .3, 0))
    a.socket("entry", (door_x, -hd / 2 - 1.25, 0))
    # construction site around the whole footprint, centred: shift by building it at the centre
    pr.construction_site_at(p, cx, W, max(hd, sd), z0, hgt)
