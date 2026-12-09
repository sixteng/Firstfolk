"""Shared parts for the food buildings (batch 2, worker G): mill, bakery, brewery, smokehouse, salt-works.

Everything draws through kit primitives into a Piece, so stage tags, weathering and the palette
rules apply as usual. Positions are kit metres (x right, y back, z up, front = -y).
"""
import math
import kit
from kit import C, mix, mul, smooth
from mathutils import noise, Vector

COPPER = C["copper_dark"]
COPPER_LIGHT = C["copper"]
SOOT = C["soot"]


def copper(co, n):
    return mix(C["copper_dark"], C["copper"], .35 + .5 * max(0.0, n.z) + .2 * noise.noise(co * 6))


def stone_col(co, n):
    return mix(C["stone_dark"], C["stone"], .4 + .6 * max(0.0, n.z) + .25 * noise.noise(co * 4 + kit.NOISE_OFS))


def sooty(base, z_lo, z_hi, amt=.6):
    """Colour fn: `base` darkening with soot towards the top (smoke stains)."""
    def f(co, n):
        return mix(base, SOOT, amt * smooth(z_lo, z_hi, co.z))
    return f


# ---------------------------------------------------------------- windmill sails
def sail_rig(p, hub, R, angle=math.pi / 4, n=4, cloth=True, furl=0):
    """Windmill sails in the x-z plane in front of `hub` (they face -y). Draw with p.stage 4.9.

    Each arm: a stock (spar), a lattice of bars and a cloth panel on the trailing side.
    furl = number of arms whose cloth is rolled up (shows the bare lattice). Clean geometry
    (no wobble) so the whole set can spin around the hub's y axis later.
    """
    hx, hy, hz = hub
    for i in range(n):
        th = angle + i * 2 * math.pi / n
        ux, uz = math.cos(th), math.sin(th)        # along the arm
        vx, vz = -uz, ux                          # across the arm (trailing side)
        r0 = .35
        p.box((R + .1, .1, .11), loc=(hx + ux * (R / 2 + .05), hy - .02, hz + uz * (R / 2 + .05)),
              rot=(0, -th, 0), colour=C["beam"], bevel=.012, wobble=0)
        L = R - r0 - .1
        wdt = R * .26
        mid = r0 + L / 2 + .1
        for k in range(6):                         # cross bars of the lattice
            t = r0 + .2 + (L - .05) * k / 5
            p.box((.05, .05, wdt + .1), loc=(hx + ux * t + vx * (wdt / 2), hy - .06, hz + uz * t + vz * (wdt / 2)),
                  rot=(0, -th, 0), colour=C["plank_dark"], wobble=0)
        p.box((L, .045, .05), loc=(hx + ux * mid + vx * wdt, hy - .06, hz + uz * mid + vz * wdt),
              rot=(0, -th, 0), colour=C["plank_dark"], wobble=0)   # outer rail
        if cloth and i >= furl:
            p.box((L - .05, .025, wdt - .06), loc=(hx + ux * mid + vx * (wdt / 2 + .02), hy - .1, hz + uz * mid + vz * (wdt / 2 + .02)),
                  rot=(0, -th, 0), colour=lambda co, n: mix(C["plaster_shade"], C["wool"], .35 + .3 * noise.noise(co * 3)),
                  wobble=0)
        else:  # furled cloth rolled along the stock
            p.cyl(.06, .06, L * .9, loc=(hx + ux * mid + vx * .1, hy - .1, hz + uz * mid + vz * .1),
                  rot=(0, math.pi / 2 - th, 0), seg=6, colour=C["plaster_shade"])
    p.cyl(.2, .16, .3, loc=(hx, hy + .05, hz), rot=(math.pi / 2, 0, 0), seg=10, colour=C["beam"], smooth_shade=False)
    p.cyl(.09, .09, .12, loc=(hx, hy - .14, hz), rot=(math.pi / 2, 0, 0), seg=8, colour=C["iron"])


# ---------------------------------------------------------------- bakery
def bread_oven(a, x, y, r=.62, mouth_yaw=0.0):
    """A big domed clay oven on a stone base; the mouth (glowing) faces -y. Stage: base 1, dome 3, flue 4.5."""
    p = a.p
    s0 = p.stage
    p.stage = max(s0, 1)
    zb = .55
    p.box((r * 2 + .3, r * 2 + .2, zb), loc=(x, y, zb / 2), colour=stone_col, bevel=.04)
    p.stage = max(s0, 3)
    def dome(co, n):   # pale fired clay, lighter than any roof, soot-stained above the mouth
        c = mix(mix(C["clay"], C["plaster"], .5), C["clay"], .3 * smooth(1.0, .6, co.z) + .25 * noise.noise(co * 5 + kit.NOISE_OFS))
        soot = smooth(.25, 0.0, abs(co.x - x)) * smooth(y - r * .3, y - r, co.y) * smooth(.75, 1.1, co.z)
        return mix(c, SOOT, .7 * soot)
    p.sphere(r, loc=(x, y + .02, zb), scale=(1, 1, .82), u=14, vv=8, colour=dome, ao=.15)
    # the mouth: an arched clay frame, sooty above, with the fire glowing inside
    my = y - r * .92
    p.box((.46, .2, .4), loc=(x, my, zb + .2), colour=dome, bevel=.04)
    p.box((.38, .06, .08), loc=(x, my - .1, zb + .43), colour=SOOT)
    a.fire.box((.26, .05, .22), loc=(x, my - .09, zb + .18), colour=C["fire"])   # live fire (_FIRE)
    p.box((.5, .3, .06), loc=(x, my - .2, zb + .02), colour=C["stone"], bevel=.015)    # landing slab
    p.stage = max(s0, 4.5)
    p.cyl(.11, .1, .6, loc=(x + r * .2, y + r * .4, zb + r * .82 + .05), seg=8, colour=sooty(C["clay_wet"], 1.1, 1.8, .7))
    p.stage = s0
    return my


def peel(p, x, y, lean=.25, yaw=0.0):
    """A baker's peel (long wooden paddle) leaning upright, blade up."""
    top = (x + math.sin(lean) * math.cos(yaw) * 1.3, y + math.sin(lean) * math.sin(yaw) * 1.3, 1.3)
    p.limb((x, y, 0), top, .025, .025, seg=5, colour=C["plank"])
    p.box((.28, .03, .34), loc=(top[0], top[1], top[2] + .14), rot=(0, lean, yaw), colour=C["plank"], bevel=.01)


# ---------------------------------------------------------------- brewery
def kettle(p, x, y, z0=0.0, r=.5, h=.6, pipe_back=.45):
    """A copper brew kettle on a brick-and-stone firebox, with a domed lid and a flue pipe."""
    p.cyl(r + .1, r + .12, .3, loc=(x, y, z0 + .15), seg=12, colour=stone_col, smooth_shade=False, bevel=.02)
    p.cyl(r, r * .92, h, loc=(x, y, z0 + .3 + h / 2), seg=16, colour=copper, smooth_shade=True)
    p.sphere(r * .97, loc=(x, y, z0 + .3 + h), scale=(1, 1, .6), u=16, vv=7, colour=copper)
    p.cyl(r + .03, r + .03, .05, loc=(x, y, z0 + .3 + h), seg=16, colour=C["copper_dark"])          # riveted rim
    zt = z0 + .3 + h + r * .55
    p.cyl(.07, .1, .45, loc=(x, y, zt + .2), seg=8, colour=copper)                            # swan neck
    p.limb((x, y, zt + .4), (x + .1, y + pipe_back, zt + .55), .06, .06, seg=6, colour=copper)       # vapour pipe into the wall


def tun(p, x, y, r=.38, h=.75, lid=False):
    """A big standing brewing cask (darker than the beer keg good, standing upright, iron hoops)."""
    p.cyl(r, r * .9, h, loc=(x, y, h / 2), seg=12,
          colour=lambda co, n: C["iron"] if any(abs(co.z - t * h) < .03 for t in (.15, .5, .85)) else
          mix(C["plank_dark"], C["beam"], .35 + .3 * noise.noise(co * 7)))
    if lid:
        p.cyl(r * .92, r * .92, .04, loc=(x, y, h + .02), seg=12, colour=C["plank"])


def roof_lantern(p, x, y, z, w, d, h=.5, kind="tile"):
    """A louvred vent on the ridge: slatted sides under its own little gable roof (brewhouse steam vent)."""
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.box((.08, .08, h), loc=(x + sx * w / 2, y + sy * d / 2, z + h / 2), colour=C["beam"], wobble=0)
    for i in range(3):   # slats
        zz = z + .1 + i * (h - .15) / 3
        for sy in (-1, 1):
            p.box((w, .04, .1), loc=(x, y + sy * (d / 2 - .01), zz + .05), rot=(sy * .6, 0, 0), colour=C["plank_dark"], wobble=0)
        for sx in (-1, 1):
            p.box((.04, d, .1), loc=(x + sx * (w / 2 - .01), y, zz + .05), rot=(0, -sx * .6, 0), colour=C["plank_dark"], wobble=0)
    from parts import settlement as st
    st.lean_roof(p, w, d, .35, z + h, oh=.14, kind=kind, cx=x, cy=y)


# ---------------------------------------------------------------- smokehouse
def hanging_fish(p, x, y, z):
    p.limb((x, y, z), (x, y, z - .08), .006, .006, seg=3, colour=C["sack_tie"])
    p.sphere(.06, loc=(x, y, z - .2), scale=(.5, .35, 1.9), u=6, vv=5,
             colour=lambda co, n: mix(mix(C["fish"], C["bread"], .55), C["fish"], .3 * smooth(z - .3, z - .1, co.z)))
    p.prism([(x, y - .015, z - .32), (x + .06, y - .015, z - .4), (x - .06, y - .015, z - .4)], (0, .03, 0),
            mix(C["fish"], C["bread"], .7))


def hanging_ham(p, x, y, z):
    p.limb((x, y, z), (x, y, z - .08), .006, .006, seg=3, colour=C["sack_tie"])
    p.sphere(.11, loc=(x, y, z - .24), scale=(.8, .65, 1.3), u=6, vv=5,
             colour=lambda co, n: mix(mix(C["meat"], C["bark"], .5), C["fat"], .25 * smooth(z - .1, z - .4, co.z)))
    p.cyl(.025, .02, .08, loc=(x, y, z - .1), seg=5, colour=C["fat"])


# ---------------------------------------------------------------- salt-works
def salt_pan(a, x, y, w=1.1, d=.8):
    """A shallow iron pan over a low stone hearth with a glowing fire mouth at the front, white crust in it."""
    p = a.p
    p.box((w + .2, d + .2, .38), loc=(x, y, .19), colour=stone_col, bevel=.03)
    a.fire.box((w * .45, .05, .14), loc=(x, y - d / 2 - .11, .16),                                   # fire mouth (_FIRE)
               colour=lambda co, n: mix(C["ember"], C["fire"], smooth(.1, .22, co.z)))
    p.box((w * .55, .04, .05), loc=(x, y - d / 2 - .12, .27), colour=SOOT)
    p.box((w, d, .1), loc=(x, y, .43), colour=C["iron"], bevel=.015)
    p.box((w - .1, d - .1, .03), loc=(x, y, .48),
          colour=lambda co, n: mix(C["water"], C["salt"], .55 + .45 * noise.noise(co * 6 + kit.NOISE_OFS)), wobble=0)


def salt_heap(p, x, y, r=.3, seed=0):
    p.sphere(r, loc=(x, y, r * .5), scale=(1, .9, .8), ico=2, jitter=.12, seed=seed,
             colour=lambda co, n: mix(C["snow_shadow"], C["salt"], .5 + .5 * max(0.0, n.z)))


def brine_tank(p, x, y, w=1.0, d=.7, h=.55, legs=.5):
    """A raised plank tank of brine with a short spout trough towards the pans."""
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.box((.08, .08, legs), loc=(x + sx * (w / 2 - .06), y + sy * (d / 2 - .06), legs / 2), colour=C["beam"], wobble=0)
    p.box((w, d, h), loc=(x, y, legs + h / 2),
          colour=lambda co, n: C["iron"] if abs(co.z - (legs + h * .5)) < .03 else mix(C["plank_dark"], C["plank"], .3), bevel=.015)
    p.box((w - .1, d - .1, .02), loc=(x, y, legs + h - .03), colour=C["water_deep"], wobble=0)
    p.box((.12, .6, .08), loc=(x - w * .2, y - d / 2 - .25, legs + h * .6), rot=(-.25, 0, 0), colour=C["plank_dark"], wobble=0)


def soot_streaks(p, x0, x1, y, z_lo, z_hi, facing=-1, n=5, seed=0):
    """Smoke streaks on a wall face (facing -1 = front/-y side, 1 = back): thin dark boards whose
    soot thickens upwards. For side walls (x faces) pass the y range as x0/x1 and y = the wall x
    with facing +-2."""
    for i in range(n):
        t = (i + .5) / n
        u = x0 + (x1 - x0) * t + ((i * 37 + seed * 11) % 7 - 3) * .02
        wid = (x1 - x0) / n * (.55 + .35 * ((i * 5 + seed) % 3) / 2)
        zl = z_lo + (z_hi - z_lo) * (.1 + .35 * ((i * 3 + seed) % 4) / 3)
        col = lambda co, nn, zl=zl: mix(C["plank_dark"], SOOT, .35 + .6 * smooth(zl, z_hi, co.z))
        if abs(facing) == 1:
            p.box((wid, .02, z_hi - zl), loc=(u, y + facing * .012, (zl + z_hi) / 2), colour=col, wobble=0)
        else:
            s = 1 if facing > 0 else -1
            p.box((.02, wid, z_hi - zl), loc=(y + s * .012, u, (zl + z_hi) / 2), colour=col, wobble=0)


def soot_paint(p, verts, amount):
    """Repaint already-drawn geometry: mix each face corner's colour toward soot by amount(co) (0..1).
    verts = p.since() after the parts were drawn. A vertex-colour gradient, no extra geometry."""
    faces = {}
    for v in verts:
        for f in v.link_faces:
            faces[f.index] = f
    for f in faces.values():
        for l in f.loops:
            c = l[p.col]
            t = max(0.0, min(1.0, amount(l.vert.co)))
            m = mix((c[0], c[1], c[2]), SOOT, t)
            l[p.col] = (*m, 1.0)
