"""Shared parts for prospecting (batch 4, worker P): the prospector's shack, claim stakes, the
"searched, nothing found" dot and the surface hints of hidden deposits.

Asset files stay thin: art/assets/buildings/prospector.py, art/assets/nature/stake-<good>-<n>.py,
searched-dot.py and hint-<good>.py call into this module.

Readability notes
- Stakes are the player's own markers: pale wood, a bold cap and rags in the deposit's colour,
  and 1 to 3 rags for the richness (rags read better than notches at play zoom).
- The searched dot is the opposite: grey on grey, flat, tiny. Hundreds can be on screen.
- Hints are natural rock with a stain (rust, dark seam, white crust): noticed, never shouting.
Nature assets are seeded per (kind, variant) through nature.rng, so stake-coal-1 v2 and
stake-coal-3 v2 stand in the same stones and only the rags differ.
"""
import math
from mathutils import Vector, noise
import kit
from kit import C, mix, mul, smooth
from parts import nature as nt
from parts import life
from parts import smithy as sm
from parts import producers as pr
from parts import goods as gd
from parts import yards as Y

TAU = 2 * math.pi

# deposit colours (stake caps and rags)
DEPOSIT = {
    "coal": lambda: C["coal"],
    "iron-ore": lambda: C["ore_rust"],
    "salt": lambda: C["salt"],
}


# ================================================================ claim stakes
def stake(a, good, rich):
    """A thin pale stake driven into a few stones, knee to hip high on a settler (0.5 kit m = 0.25
    world units), with a cap and `rich` (1..3) rags in the deposit colour."""
    p, v = a.p, a.variant
    r = nt.rng("stake", v)                       # same stones and lean for every good and richness
    col = DEPOSIT[good]()
    H = r.uniform(.5, .56)
    lean = Vector((r.uniform(-.06, .06), r.uniform(-.06, .06), 1)).normalized()
    top = lean * H
    # the little cairn the stake is driven into: 3 or 4 flat stones
    n = (3, 4, 3, 4)[v % 4]
    for i in range(n):
        ang = i * TAU / n + r.uniform(-.3, .3)
        d = r.uniform(.07, .1)
        s = r.uniform(.055, .075)
        gd.lump(p, s, (math.cos(ang) * d, math.sin(ang) * d, s * .35), (1.25, 1.0, .7),
                lambda co, nn: mix(C["stone_dark"], C["stone"], .35 + .55 * max(0, nn.z)), seed=r.randrange(999),
                jitter=.2)
    # the stake: fresh pale wood, so it stands out from grey rock
    p.limb((0, 0, -.02), tuple(top), .022, .018, seg=5,
           colour=lambda co, nn: mix(C["plank"], C["log_end"], smooth(0, H, co.z)))
    # cap: a fat painted band at the top plus a little point
    p.limb(tuple(top - lean * .075), tuple(top + lean * .005), .03, .03, seg=6, colour=col)
    p.limb(tuple(top + lean * .005), tuple(top + lean * .04), .026, .006, seg=6, colour=col)
    # rags: 1..3 strips tied under the cap, hanging out on alternating sides like a tied cloth
    side0 = r.uniform(0, TAU)
    for k in range(rich):
        ang = side0 + k * 2.1
        out = Vector((math.cos(ang), math.sin(ang), 0))
        z0 = top - lean * (.09 + .055 * k)
        knot = z0 + out * .022
        tip = knot + out * .085 + Vector((0, 0, -.13 + .02 * k))
        # two short boxes, kinked, so the rag hangs and flutters
        mid = knot + out * .05 + Vector((0, 0, -.04))
        for p0, p1, wdt in ((knot, mid, .065), (mid, tip, .055)):
            d = (p1 - p0)
            L = d.length
            yaw = math.atan2(d.y, d.x)
            pitch = math.atan2(-d.z, math.hypot(d.x, d.y))
            p.box((L + .01, wdt, .012), loc=tuple((p0 + p1) / 2), rot=(0, pitch, yaw),
                  colour=mul(col, 1.0 if k % 2 == 0 else .9), wobble=0)
        p.limb(tuple(z0 - lean * .012), tuple(z0 + lean * .012), .024, .024, seg=5, colour=mul(col, .85))


# ================================================================ find dots
def find_dot(a, good):
    """A small flat chip of the find, colour-coded like the stakes, on the find tiles that get no stake
    (big deposits show one stake per ~3 tiles). Quieter than a stake, louder than the searched dot. < 80 tris."""
    p, v = a.p, a.variant
    r = nt.rng("find-dot", v)                    # same layout for every good
    col = DEPOSIT[good]()
    chip = lambda co, nn: mix(mul(col, .85), col, .5 + .5 * max(0, nn.z))
    yaw = r.uniform(0, TAU)
    s = r.uniform(.085, .1)
    gd.lump(p, s, (0, 0, .012), (1.35, 1.0, .3), chip, seed=r.randrange(999), jitter=.18)
    for i in range((1, 2, 2, 1)[v % 4]):        # a crumb or two beside it
        ang = yaw + i * 2.4
        d = s * 1.7
        gd.lump(p, .03, (math.cos(ang) * d, math.sin(ang) * d, .006), (1.2, 1, .45), chip, seed=r.randrange(999), jitter=.2)


# ================================================================ searched, nothing found
def searched_dot(a):
    """A very quiet grey mark: a chalk cross on a flat stone, or a small ring of pebbles. < 60 tris."""
    p, v = a.p, a.variant
    r = nt.rng("searched-dot", v)
    chalk = mix(C["stone"], C["stone_block"], .55)          # light grey, never salt white
    flat = lambda co, nn: mix(C["stone_dark"], C["stone"], .45 + .25 * max(0, nn.z))
    kind = ("cross", "pebbles", "cross", "pebbles")[v % 4]
    yaw = r.uniform(0, TAU)
    if kind == "cross":
        R = r.uniform(.15, .19)
        p.cyl(R, R * .9, .04, loc=(0, 0, .012), rot=(0, 0, yaw), seg=7, colour=flat, smooth_shade=False,
              scale=(1.0, r.uniform(.75, .9), 1))
        for k in (-1, 1):   # two scratches; different heights so they don't z-fight where they cross
            p.box((R * 1.05, .022, .006), loc=(0, 0, .034 + .002 * k), rot=(0, 0, yaw + k * .78), colour=chalk, wobble=0)
    else:
        n = 3
        for i in range(n):
            ang = yaw + i * TAU / n + r.uniform(-.25, .25)
            d = r.uniform(.09, .12)
            s = r.uniform(.035, .05)
            p.cyl(s, s * .75, s * .7, loc=(math.cos(ang) * d, math.sin(ang) * d, s * .3), rot=(0, 0, ang),
                  seg=5, colour=flat, smooth_shade=False)


# ================================================================ surface hints
def _rock(p, loc, rad, scale, colour, r, ico=1):
    nt.blob(p, loc, rad, colour, scale=scale, ico=ico, jitter=.22, seed=r.randrange(1000),
            chops=nt.rand_chops(r, 2), floor=-.04, smooth_shade=False)


def hint(a, good):
    """A few natural rocks with a stain that hints at the deposit below. 4 variants (build.py wants >= 4
    for nature), < 400 tris."""
    p, v = a.p, a.variant
    r = nt.rng("hint-" + good, v)
    sd = r.uniform(0, 40)
    base = nt.rock_col(0, v * 3.7 + 11)

    if good == "iron-ore":
        def col(co, nn):
            k = noise.noise(co * 4.5 + Vector((sd, 0, 0)))
            c = base(co, nn)
            return mix(c, C["ore_rust"], .8 * smooth(-.05, .35, k))       # rust blotches
        rocks = [((0, 0, .1), .26, (1.2, 1, .75)), ((.27, .14, .05), .14, (1, 1.1, .8)),
                 ((-.24, .16, .04), .11, (1.1, 1, .8)), ((.1, -.24, .03), .08, (1, 1, .8))]
        for i, (loc, rad, sc) in enumerate(rocks[:(4, 3, 4, 2)[v % 4]]):
            loc = Vector(loc)
            loc.rotate(_zrot(r.uniform(0, TAU)) if i else _zrot(0))
            _rock(p, tuple(loc), rad * r.uniform(.9, 1.1), sc, col, r, ico=2 if i == 0 else 1)
    elif good == "coal":
        tilt = Vector((r.uniform(-.4, .4), r.uniform(-.3, .3), 1)).normalized()
        freq = r.uniform(9, 12)

        def col(co, nn):
            k = noise.noise(co * 3 + Vector((sd, 0, 0)))
            band = math.sin(co.dot(tilt) * freq + 2.2 * k)
            c = base(co, nn)
            return mix(c, C["coal"], .85 * smooth(.55, .8, band))          # dark seams in the rock
        _rock(p, (0, 0, .14), .3, (1.25, .95, .85), col, r, ico=2)
        _rock(p, (r.uniform(.25, .32), r.uniform(-.05, .15), .05), .13, (1.1, 1, .75), col, r)
        # the seams: thin dark lenses cutting through the big rock, so they read as streaks on its faces
        # (vertex colour alone is too coarse on an 80-tri rock)
        seam = lambda co, nn: mix(C["coal"], C["charcoal"], .35 * max(0, nn.z))
        rot_y = r.uniform(-.35, .35)
        for k, (z, sc) in enumerate(((.14, 1.0), (.25, .78), (.06, .92))[:(2, 3, 2, 3)[v % 4]]):
            p.sphere(.3 * sc, loc=(0, 0, z), scale=(1.38, 1.04, .07), rot=(0, rot_y + .1 * k, r.uniform(-.3, .3)), ico=1,
                     colour=seam, smooth_shade=False)
        for i in range((3, 2, 4, 3)[v % 4]):                                  # a few black crumbs at the foot
            ang = r.uniform(0, TAU)
            d = r.uniform(.33, .45)
            gd.lump(p, .035, (math.cos(ang) * d, math.sin(ang) * d * .8, .01), (1.2, 1, .7),
                    lambda co, nn: mix(C["coal"], C["charcoal"], .3 * max(0, nn.z)), seed=r.randrange(999))
    else:   # salt: a whitish crust on the ground and a rime on a low rock
        crust = lambda co, nn: mix(mix(C["stone"], C["dirt"], .2), C["salt"], .2 + .3 * smooth(-.3, .5, noise.noise(co * 6 + Vector((sd, 1, 0)))))
        nt.blob(p, (0, 0, -.012), .3, crust, scale=(1.15, .8, .1), ico=2, jitter=.4, seed=r.randrange(1000),
                floor=None, smooth_shade=True)

        def col(co, nn):
            c = base(co, nn)
            return mix(c, C["salt"], .55 * smooth(.09, .02, co.z) + .2 * smooth(.3, .8, nn.z) * smooth(0, .5, noise.noise(co * 5)))
        rx, ry = r.uniform(.15, .3), r.uniform(-.1, .2)
        _rock(p, (rx, ry, .07), .16, (1.2, 1, .7), col, r)
        if v % 4 != 1:
            _rock(p, (-.25, -.05, .04), .09, (1.1, 1, .7), col, r)
        for i in range((4, 5, 3, 6)[v % 4]):                                 # little crystal nubs
            ang = r.uniform(0, TAU)
            d = r.uniform(.05, .24)
            p.cyl(.025, .008, .04, loc=(math.cos(ang) * d * 1.1, math.sin(ang) * d * .8, .02), seg=4,
                  colour=mix(C["salt"], C["stone"], .25), smooth_shade=False)


def _zrot(a):
    from mathutils import Matrix
    return Matrix.Rotation(a, 3, 'Z')


# ================================================================ the prospector's shack
def canvas(co, nn):
    """Weathered canvas: pale, blotchy, not a good's hue (sacks are warmer and yellower)."""
    k = noise.noise(co * 3.3 + Vector((5.0, 1.0, 2.0)))
    return mix(C["plaster_shade"], mix(C["stone"], C["plaster"], .5), .45 + .35 * k)


def pick_rack(p, x, y, n=3, facing=1, seed=0):
    """A rail on two posts against a wall with picks and a shovel leaning on it. facing: +1 = the rack
    stands at a -x wall and faces +x... the tools lean back toward the wall (x - facing)."""
    for sy in (-.36, .36):
        p.box((.07, .07, .78), loc=(x, y + sy, .39), colour=C["beam"], wobble=0)
    p.box((.07, .9, .06), loc=(x, y, .72), colour=C["plank_dark"], wobble=0)
    for i in range(n):
        yy = y - .26 + i * .26
        foot = Vector((x + facing * .3, yy, 0))
        top = Vector((x + facing * .02, yy + .03 * (i - 1), .82))
        p.limb(tuple(foot), tuple(top), .024, .02, seg=5, colour=C["plank"])
        if i == 1:   # a spade blade at the bottom
            p.box((.05, .17, .2), loc=(foot.x - facing * .01, yy, .1), rot=(0, -facing * .42, 0), colour=C["iron_light"])
        else:        # pick head at the top
            p.box((.06, .4, .06), loc=(top.x + facing * .02, top.y, top.z - .02), rot=((i - 1) * .25, 0, 0), colour=C["iron_light"])


def sorting_tray(p, x, y, yaw=0.0, seed=0):
    """A shallow plank tray of rock samples on two trestles (the job prop), with a sieve leaning on it."""
    c, s = math.cos(yaw), math.sin(yaw)

    def at(dx, dy):
        return (x + c * dx - s * dy, y + s * dx + c * dy)
    for k in (-1, 1):   # trestles: A-legs
        tx, ty = at(k * .32, 0)
        for j in (-1, 1):
            p.limb((tx + c * 0 - s * j * .2, ty + s * 0 + c * j * .2, 0), (tx, ty, .5), .022, .02, seg=5,
                   colour=C["plank_dark"])
    p.box((.95, .5, .05), loc=(x, y, .52), rot=(0, 0, yaw), colour=C["plank"], bevel=.01)
    for k in (-1, 1):   # rims
        rx, ry = at(0, k * .23)
        p.box((.95, .04, .08), loc=(rx, ry, .57), rot=(0, 0, yaw), colour=C["plank_dark"], wobble=0)
        rx, ry = at(k * .455, 0)
        p.box((.04, .5, .08), loc=(rx, ry, .57), rot=(0, 0, yaw), colour=C["plank_dark"], wobble=0)
    # samples: grey chips, a few rusty and black ones, sorted into little heaps
    cols = (C["stone"], C["ore_rust"], C["stone_dark"], C["coal"], C["stone"], mix(C["stone"], C["salt"], .6))
    for i in range(7):
        dx = -.34 + i * .11
        dy = ((i * 37) % 5 - 2) * .05
        sx, sy = at(dx, dy)
        gd.lump(p, .035 + .008 * (i % 3), (sx, sy, .575), (1.2, 1, .7), cols[(i + seed) % 6], seed=seed * 7 + i, jitter=.25)
    # a round sieve leaning against the end trestle
    ex, ey = at(.6, -.05)
    p.cyl(.2, .2, .05, loc=(ex, ey, .22), rot=(0, -1.25, yaw), seg=10, colour=C["plank_dark"])
    p.cyl(.17, .17, .052, loc=(ex, ey, .22), rot=(0, -1.25, yaw), seg=10, colour=C["iron"])


def sample_crate(p, x, y, yaw=0.0, seed=0):
    """A low open crate of rock samples (grey, rusty, black, white chips): reads as 'prospecting'."""
    p.box((.36, .28, .16), loc=(x, y, .08), rot=(0, 0, yaw), colour=mix(C["plank"], C["plank_dark"], .5), bevel=.01)
    p.box((.32, .24, .02), loc=(x, y, .15), rot=(0, 0, yaw), colour=C["soot"], wobble=0)
    cols = (C["ore_rust"], C["stone"], C["coal"], mix(C["stone"], C["salt"], .6), C["ore_rust"])
    for i in range(5):
        dx, dy = -.1 + (i % 3) * .1, -.05 + (i // 3) * .1
        gd.lump(p, .045, (x + dx, y + dy, .17), (1.2, 1, .8), cols[(i + seed) % 5], seed=seed * 5 + i, jitter=.25)


def brazier(a, x, y, glow, smoke):
    """A small iron fire basket on three legs with live coals and flame; light pool + thin smoke."""
    p = a.p
    for i in range(3):
        ang = i * TAU / 3 + .3
        p.limb((x + math.cos(ang) * .2, y + math.sin(ang) * .2, 0), (x + math.cos(ang) * .12, y + math.sin(ang) * .12, .4),
               .018, .016, seg=4, colour=C["iron"])
    p.cyl(.2, .13, .16, loc=(x, y, .44), seg=8, colour=lambda co, nn: mix(C["iron"], C["soot"], .4), smooth_shade=False)
    a.fire(.5).cyl(.17, .17, .03, loc=(x, y, .52), seg=8, colour=C["ember"], smooth_shade=False)
    a.fire.cyl(.1, .01, .2, loc=(x, y, .62), seg=5, colour=C["fire"], smooth_shade=False)
    a.fire.cyl(.06, .005, .14, loc=(x + .05, y - .03, .59), rot=(.2, .3, 0), seg=4, colour=C["fire"], smooth_shade=False)
    a.socket(glow, (x, y - .25, 0))
    a.socket(smoke, (x, y, .78))


def camp_fire(a, x, y, glow, smoke, r):
    """A ring of stones round a few burning sticks; light pool + thin smoke."""
    p = a.p
    for i in range(7):
        ang = i * TAU / 7 + r.uniform(-.15, .15)
        gd.lump(p, .07, (x + math.cos(ang) * .24, y + math.sin(ang) * .2, .03), (1.2, 1, .75),
                lambda co, nn: mix(C["stone_dark"], C["soot"], .4 * smooth(.4, -.5, nn.z)), seed=r.randrange(999), jitter=.2)
    a.fire(.5).cyl(.16, .16, .03, loc=(x, y, .015), seg=7, colour=C["ember"], smooth_shade=False)
    for i in range(3):   # sticks crossing in the middle
        ang = i * TAU / 3 + .4
        p.limb((x + math.cos(ang) * .2, y + math.sin(ang) * .17, .02), (x + math.cos(ang) * .02, y + math.sin(ang) * .02, .14),
               .025, .02, seg=4, colour=C["bark_dark"])
    a.fire.cyl(.09, .005, .22, loc=(x, y, .12), seg=5, colour=C["fire"], smooth_shade=False)
    a.socket(glow, (x, y - .3, 0))
    a.socket(smoke, (x, y, .4))


def pennant(p, x, y, h, colour):
    """A thin pole with a long triangular player-colour pennant."""
    p.cyl(.028, .022, h, loc=(x, y, h / 2), seg=6, colour=C["plank_dark"])
    keep, p.player = p.player, True
    pts = [Vector((x + .03, y, h - .02)), Vector((x + .55, y - .04, h - .12)), Vector((x + .03, y, h - .24))]
    p.prism([tuple(q) for q in pts], (0, .025, 0), colour)
    p.player = keep


def sieve(p, x, y, yaw=0.0, seed=0):
    """A riddle (gravel sieve) propped at a slant on two legs, with a little cone of sifted grit under it."""
    ca, sa = math.cos(yaw), math.sin(yaw)

    def at(u, v, z):
        return (x + u * ca - v * sa, y + u * sa + v * ca, z)
    tilt = .75
    zc = .42
    for u in (-.3, .3):                                         # side frame boards
        p.box((.05, .62, .09), loc=at(u, 0, zc), rot=(tilt, 0, yaw), colour=C["plank_dark"], wobble=0)
    for v in (-.29, .29):
        p.box((.62, .05, .09), loc=at(0, v * math.cos(tilt), zc + v * math.sin(tilt)), rot=(tilt, 0, yaw),
              colour=C["plank_dark"], wobble=0)
    p.box((.56, .56, .015), loc=at(0, 0, zc), rot=(tilt, 0, yaw), colour=mix(C["thatch_dark"], C["stone_dark"], .5),
          wobble=0)                                                                                       # the wire mesh
    for k in (-.14, .14):                                       # cross wires and a few stones caught on it
        p.box((.56, .02, .025), loc=at(0, k * math.cos(tilt), zc + .015 + k * math.sin(tilt)), rot=(tilt, 0, yaw),
              colour=C["iron_light"], wobble=0)
        p.box((.02, .56, .025), loc=at(k, 0, zc + .015), rot=(tilt, 0, yaw), colour=C["iron_light"], wobble=0)
    for i, (u, v) in enumerate(((-.12, .05), (.1, -.08), (.02, .15))):
        pr.rough_stone(p, at(u, v * math.cos(tilt), zc + .05 + v * math.sin(tilt)), (.06, .05, .04), seed=seed + i)
    for u in (-.28, .28):                                       # the prop legs behind
        p.limb(at(u, .18, zc + .22), at(u, .5, 0), .022, .02, seg=4, colour=C["beam"])
    p.sphere(1.0, loc=at(0, -.3, .05), scale=(.3, .22, .12), ico=1, jitter=.15, seed=seed, smooth_shade=True,
             colour=lambda co, n: mix(C["paved"], C["stone_dark"], .3 + .4 * noise.noise(co * 6)))


def shack(a):
    """The prospector's shack: cheap, temporary, at a mountain foot (see the module docstring)."""
    p, r, v = a.p, a.rng, a.variant
    roof = ("canvas", "plank", "canvas", "canvas", "plank", "canvas")[v % 6]
    walls = ("plank", "plank", "wattle", "plank", "wattle", "plank")[v % 6]
    fire = ("brazier", "camp", "camp", "brazier", "camp", "brazier")[v % 6]
    a.mirror = v % 2 == 1
    w, d = r.uniform(1.55, 1.75), r.uniform(1.25, 1.4)
    cx, cy = -.45, .35
    hf, hb = r.uniform(1.3, 1.4), r.uniform(.95, 1.05)     # lean-to: high front, low back
    door_x = cx + r.uniform(-.2, .05)
    fy = cy - d / 2

    p.stage = 1   # sill logs on flat stones and a plank floor: no masonry, it's temporary
    for sx in (-1, 1):
        for sy in (-1, 1):
            pr.rough_stone(p, (cx + sx * (w / 2 - .05), cy + sy * (d / 2 - .05), .04), (.13, .12, .07), seed=v * 4 + sx + 2 * sy)
    for sy in (-1, 1):
        kit.log_x(p, (cx, cy + sy * (d / 2 - .05), .13), length=w + .15, r=.075)
    p.box((w - .05, d - .05, .05), loc=(cx, cy, .19), colour=C["plank_dark"], bevel=.01)
    p.box((.55, .26, .08), loc=(door_x, fy - .2, .04), colour=C["stone"], bevel=.02)   # doorstep slab
    z0 = .21

    p.stage = 2   # corner posts and a top rail
    for sx in (-1, 1):
        for sy in (-1, 1):
            h = (hf if sy < 0 else hb) - z0
            p.box((.09, .09, h), loc=(cx + sx * (w / 2 - .02), cy + sy * (d / 2 - .02), z0 + h / 2), colour=C["beam"], bevel=.01)

    p.stage = 3   # walls: rough vertical planks or wattle, a door, one small window
    if walls == "plank":
        n = 7
        for side in ("front", "back"):
            yy = fy if side == "front" else cy + d / 2
            h = (hf if side == "front" else hb) - z0 - .04
            for i in range(n):
                xx = cx - w / 2 + (i + .5) * w / n
                if side == "front" and abs(xx - door_x) < .3:
                    continue
                p.box((w / n * .96, .05, h - .03 * (i % 3)), loc=(xx, yy, z0 + h / 2), colour=mix(C["plank_dark"], C["plank"], .2 + .15 * (i % 3)),
                      wobble=.01)
        for sx in (-1, 1):
            for i in range(5):
                yy = fy + (i + .5) * d / 5
                h = hf + (hb - hf) * (i + .5) / 5 - z0 - .05
                p.box((.05, d / 5 * .96, h), loc=(cx + sx * w / 2, yy, z0 + h / 2), colour=mix(C["plank_dark"], C["plank"], .2 + .15 * (i % 3)),
                      wobble=.01)
    else:   # wattle panels between the posts
        def wat(co, nn):
            k = noise.noise(Vector((co.x * 9, co.y * 9, co.z * 22)))
            return mix(C["bark"], C["thatch_dark"], .35 + .35 * k)
        for side in ("front", "back"):
            yy = fy if side == "front" else cy + d / 2
            h = (hf if side == "front" else hb) - z0 - .05
            if side == "front":
                lw = door_x - .27 - (cx - w / 2)
                rw = cx + w / 2 - (door_x + .27)
                p.box((lw, .06, h), loc=(cx - w / 2 + lw / 2, yy, z0 + h / 2), colour=wat)
                p.box((rw, .06, h), loc=(door_x + .27 + rw / 2, yy, z0 + h / 2), colour=wat)
                p.box((.54, .06, h - .82), loc=(door_x, yy, z0 + .82 + (h - .82) / 2), colour=wat)
            else:
                p.box((w, .06, h), loc=(cx, yy, z0 + h / 2), colour=wat)
        for sx in (-1, 1):
            hh = (hf + hb) / 2 - z0 - .05
            p.box((.06, d, hh), loc=(cx + sx * w / 2, cy, z0 + hh / 2), colour=wat)
    sm_door = (C["door"], C["plank_dark"])[v % 2]
    p.box((.48, .06, .8), loc=(door_x, fy - .02, z0 + .4), colour=sm_door, bevel=.015)
    p.box((.04, .04, .04), loc=(door_x + .15, fy - .06, z0 + .42), colour=C["iron"])
    a.wnd.box((.22, .05, .18), loc=(cx - w / 2 - .01, cy + .1, z0 + .72), rot=(0, 0, math.pi / 2), colour=C["window"])
    p.box((.06, .3, .05), loc=(cx - w / 2 - .03, cy + .1, z0 + .84), colour=C["beam"], wobble=0)
    p.box((.06, .3, .05), loc=(cx - w / 2 - .03, cy + .1, z0 + .6), colour=C["beam"], wobble=0)

    p.stage = 4   # roof
    if roof == "plank":
        pr.lean_to_roof(p, cx, cy, w, d, hf, hb, oh=.2, th=.07, kind="plank")
    else:
        # a canvas sheet over two ridge poles, tied down with ropes to pegs
        ang = math.atan2(hf - hb, d)
        L = (d + .45) / math.cos(ang)
        zc = (hf + hb) / 2 + .06
        for k in (-.3, .3):
            p.stage = 4.1 + (k + .3)
            p.box((w + .25, .07, .07), loc=(cx, cy + k * d, zc - .05 - k * d * math.tan(ang)), colour=C["beam"], wobble=0)
        p.stage = 4.5
        p.box((w + .4, L, .04), loc=(cx, cy, zc + .01), rot=(-ang, 0, 0), colour=canvas, bevel=.01, sag=.05)
        p.stage = 4.8
        for sx in (-1, 1):   # side flaps hanging over the gable edges
            p.box((.035, L * .9, .22), loc=(cx + sx * (w / 2 + .2), cy, zc - .1), rot=(-ang, 0, 0), colour=canvas, wobble=.01)
        for sx in (-1, 1):   # guy ropes to pegs at the front corners
            p.limb((cx + sx * (w / 2 + .2), fy - .2, hf - .02), (cx + sx * (w / 2 + .45), fy - .45, .0), .008, .008, seg=4,
                   colour=C["sack_tie"])
            p.box((.04, .04, .14), loc=(cx + sx * (w / 2 + .45), fy - .45, .05), colour=C["plank"], wobble=0)
    # stovepipe? no: the fire is outside. A hanging lantern under the front eave by the door.
    p.stage = 5
    life.lantern(a, door_x + .4, fy - .04, hf - .05, "glow_0", out=(0, -1), bracket=.18)

    p.stage = 5   # finishing: job props and clutter
    # sorting tray on trestles at the right, worker standing beside it (facing the tray from the front)
    tx, ty = cx + w / 2 + .75, cy + .25
    sorting_tray(p, tx, ty, yaw=math.pi / 2 + r.uniform(-.1, .1), seed=v)
    a.socket("work_0", (tx - .45, ty - .15, 0), yaw=math.pi / 2)      # left of the tray, facing +x
    # the little rock pile with chips in the front-right yard: broken rock carried down from the mountain
    rx, ry = tx + .05, fy - .6
    pr.chippings(p, rx, ry, rx=.48, ry=.36, seed=v * 3 + 1)
    pile = [(-.12, .02, .17), (.15, -.05, .14), (.02, .14, .13), (-.02, -.1, .11), (.24, .13, .09), (-.27, -.14, .08)]
    for i, (dx, dy, s_) in enumerate(pile[:(6, 5, 6, 4, 5, 6)[v % 6]]):
        pr.rough_stone(p, (rx + dx, ry + dy, s_ * .55 + (.08 if i == 2 else 0)), (s_ * 1.2, s_, s_ * .85), seed=v * 9 + i, yaw=i * 1.3)
    gd.lump(p, .07, (rx + .2, ry - .2, .03), (1.2, 1, .7), gd.speckle(C["stone"], C["ore_rust"]), seed=v + 40)
    # pick rack on the left wall
    pick_rack(p, cx - w / 2 - .1, cy - .2 + r.uniform(-.05, .05), facing=-1, seed=v)
    # fire in the front-left yard, clear of the door and the work spot
    fx, fyy = cx - w / 2 + .1, fy - .75
    if fire == "brazier":
        brazier(a, fx, fyy, "glow_1", "smoke_0")
    else:
        camp_fire(a, fx, fyy, "glow_1", "smoke_0", r)
    # a sample sack and an open crate of samples against the front wall, right of the door
    sx0 = cx + w / 2 - .2
    gd.sack(p, sx0, fy - .22, 0, .55, mix(C["sack"], C["sack_tie"], .35), C["sack_tie"], squash=.8, seed=v)
    sample_crate(p, sx0 - .35, fy - .25, yaw=r.uniform(-.2, .2), seed=v)
    if v % 2 == 0:
        sm.crate(p, cx + w / 2 + .12, cy + d / 2 - .2, s=.3, yaw=r.uniform(-.3, .3), dark=True)
    pennant(p, cx + w / 2 + .05, fy - .05, r.uniform(1.75, 1.95), C["p_blue"])

    # ---- back (batch 6, every side counts): a gravel sieve with its grit cone and a pile of sample sacks
    # behind the shack, a shovel by the sieve; a canvas roof is tied down front and back with ropes over it
    rr = Y.rng(a, 101)
    by = cy + d / 2
    sieve(p, cx + .25, by + .55, yaw=math.pi + rr.uniform(-.2, .2), seed=v)
    p.limb((cx + .75, by + .3, .0), (cx + .7, by + .1, 1.0), .022, .02, seg=4, colour=C["plank"])           # shovel
    p.box((.17, .05, .2), loc=(cx + .755, by + .3, .1), rot=(.2, 0, 0), colour=C["iron_light"], wobble=0)
    for i, (dx, dy, dz) in enumerate(((-.25, 0, 0), (.08, .05, 0), (-.09, .02, .24))):
        gd.sack(p, cx - w / 2 + .35 + dx * 1.6, by + .45 + dy, dz * 1.7, .85 + .08 * (i % 2), mix(C["sack"], C["sack_tie"], .25 + .1 * i),
                C["sack_tie"], squash=.8, seed=v + i)
    Y.ridge_pennant(p, cx - w / 2 + .05, by - .02, hb + .02, C["p_blue"], h=.5)                               # colour at the back
    if roof == "canvas":
        ang = math.atan2(hf - hb, d)
        for sx in (-1, 1):   # guy ropes to pegs at the back corners
            p.limb((cx + sx * (w / 2 + .2), by + .2, hb - .02), (cx + sx * (w / 2 + .42), by + .45, .0), .008, .008, seg=4,
                   colour=C["sack_tie"])
            p.box((.04, .04, .14), loc=(cx + sx * (w / 2 + .42), by + .45, .05), colour=C["plank"], wobble=0)
        for k in (-.28, .28):   # tie ropes over the canvas, front to back
            x = cx + k * w
            z_f, z_b = hf + .1, hb + .1
            p.limb((x, fy - .22, z_f), (x, by + .22, z_b), .012, .012, seg=4, colour=C["sack_tie"])
            for yy, zz in ((fy - .22, z_f), (by + .22, z_b)):
                p.limb((x, yy, zz), (x, yy + (-.05 if yy < cy else .05), zz - .3), .01, .01, seg=3, colour=C["sack_tie"])

    a.socket("door", (door_x, fy - .28, 0))
    a.socket("entry", (door_x, fy - 1.15, 0))
    pr.construction_site_at(p, cx, w, d, z0, hf - z0, cy=cy)


# ================================================================ visible clay deposit
CLAY_STAGES = 4    # full, dug into, half gone, a wet hollow


def clay_outcrop(a, stage):
    """A low bank of wet clay pushing out of the ground (clay is a visible deposit, like stone).
    Stage 0: a grassy hummock with a raw clay slip on its face. Each stage digs it lower: flat, paler
    spade-cut tops and fresh cuts; the last stage is a muddy hollow with a puddle. Kept low and rounded
    so it never reads as the quarry's grey crag or as a pile of the clay good."""
    from parts import earthfire as ef
    p, v = a.p, a.variant
    r = nt.rng("clay-outcrop", v)
    yaw = r.uniform(0, TAU)
    H = r.uniform(.5, .62)
    lumps = []
    for i in range(r.randint(3, 4)):
        ang = yaw + i * TAU / 3.5 + r.uniform(-.4, .4)
        d = 0 if i == 0 else r.uniform(.45, .7)
        rad = (r.uniform(.75, .9) if i == 0 else r.uniform(.42, .58))
        lumps.append((math.cos(ang) * d, math.sin(ang) * d * .85, rad, H * (1 if i == 0 else r.uniform(.5, .75)),
                      r.randrange(999), r.uniform(0, TAU)))
    cuts = [(r.uniform(0, TAU), r.uniform(.3, .7)) for _ in range(5)]
    puddle = (r.uniform(-.3, .3), r.uniform(-.35, -.1), r.uniform(.28, .38))
    cut = (None, H * .7, H * .42, H * .14)[stage]
    face = Vector((math.cos(yaw + 1.3), math.sin(yaw + 1.3), 0))       # the raw clay slip faces this way

    def col(co, nn):
        k = noise.noise(co * 2.8 + Vector((v * 3.1, 2.0, 0)))
        clay = ef.wet_clay(co, nn)
        if cut is not None and nn.z > .8 and co.z > cut - .03:
            return mix(mix(C["clay"], C["brick"], .2), C["clay_wet"], .25 + .3 * k)   # fresh flat dig
        if stage == 0:
            slip = smooth(.1, .6, co.normalized().dot(face) if co.length > 1e-4 else 0) + .3 * k
            turf = mix(C["grass_dark"], C["grass"], .3 + .3 * k)
            t = smooth(H * .6, H * .82, co.z) * (1 - min(1.0, slip))
            return mix(clay, turf, t)
        return mix(clay, C["dirt_dark"], .25 * smooth(.2, .7, nn.z) * (1 - smooth(0, H * .4, co.z)))
    # the trampled wet ground round it grows as it is dug
    ground_r = (.0, .95, 1.1, 1.2)[stage]
    if ground_r:
        nt.blob(p, (0, 0, -.03), ground_r, ef.pit_floor, scale=(1.2, .95, .045), ico=2, jitter=.3, seed=v * 7 + 3,
                smooth_shade=True)
    for i, (x, y, rad, h, sd, yw) in enumerate(lumps):
        if cut is not None and stage == 3 and i > 0:
            h = min(h, H * .12)
        p.mark()
        ef.lump(p, rad, (x, y, 0), (1.25, 1.0, h / rad), col, seed=sd, rough=.16, u=10, vv=6, yaw=yw)
        if cut is not None:
            lim = max(.03, cut - .09 * i)    # stepped terraces, one per lump
            new = p.since()
            for q in new:
                if q.co.z > lim:
                    q.co.z = lim
            faces = {f for q in new for f in q.link_faces}
            for f in faces:
                f.normal_update()
            p.paint(new, col, False)
    # spade cuts in the dug faces, more as it is worked
    x0, y0, R0 = lumps[0][0], lumps[0][1], lumps[0][2]
    for ang, dd in cuts[:(0, 3, 4, 3)[stage]]:
        rr = R0 * (.55 + .25 * dd)
        z = max(.06, (cut or H) - .07)
        ef.spade_cut(p, x0 + math.cos(ang) * rr, y0 + math.sin(ang) * rr * .85, z, ang + math.pi / 2,
                     mix(C["clay"], C["brick"], .35))
    if stage >= 1:   # loose clods knocked off by the diggers
        for k in range((0, 3, 5, 4)[stage]):
            ang = cuts[k % 5][0] + k
            d = R0 * 1.25 + .1 * (k % 2)
            gd.lump(p, .06, (math.cos(ang) * d, math.sin(ang) * d * .85, .02), (1.2, 1, .7),
                    lambda co, nn: ef.wet_clay(co, nn, .2), seed=v * 11 + k)
    if stage >= 2:   # rain water standing on the dug floor
        px, py, pr_ = puddle
        pr_ *= (1, 1, .8, 1.15)[stage]
        p.cyl(pr_, pr_ * .9, .02, loc=(x0 + px * .6, y0 + py * .6, cut + .005), seg=9,
              colour=mix(C["water"], C["clay_wet"], .4), scale=(1.2, .8, 1), smooth_shade=False)
