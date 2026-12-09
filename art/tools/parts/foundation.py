"""Dry-stone terrace courses: the foundation the renderer stacks under buildings on slopes
(foundation-course, foundation-cap, foundation-steps).

All three are one course tall (COURSE kit metres = 0.15 world units), with the origin on the
bottom of the course. The renderer scales course and cap in x/y to the building's footprint, so a
course is drawn 2 x 2 kit metres (1 x 1 world unit) in plan. Stones sit on the outer faces only;
each course keeps a dark core with a top, so the ledge a wider course below shows (the batter)
reads as mortar, never as a hole.
"""
from mathutils import Vector
from kit import C, mix, mul

COURSE = .30            # course height, kit metres
HALF = 1.0              # half the plan size of a course, kit metres
DEPTH = .16             # how far a stone reaches into the wall


def stone_colour(rng):
    """A weathered fieldstone: grey with a little warmth, now and then a mossy one."""
    c = mix(mul(C["stone_dark"], .85), C["stone"], rng.uniform(0, 1.0))
    if rng.random() < .25:
        c = mix(c, C["stone_block"], rng.uniform(.2, .5))
    if rng.random() < .15:
        c = mix(c, C["moss"], rng.uniform(.15, .35))
    return c


def drop_faces(p, verts, keep):
    """Delete the faces of a fresh box whose normal fails keep(normal): hidden backs, tops, bottoms."""
    import bmesh
    faces = {f for v in verts for f in v.link_faces}
    gone = [f for f in faces if not keep(f.normal)]
    bmesh.ops.delete(p.bm, geom=gone, context='FACES_ONLY')
    loose = [v for v in verts if v.is_valid and not v.link_faces]
    if loose:
        bmesh.ops.delete(p.bm, geom=loose, context='VERTS')


def core(p, half, z0, h, top=True):
    """The mortar core: dark, a little inside the stones, with a top so a ledge never shows a hole."""
    v = p.box((2 * half - .04, 2 * half - .04, h), loc=(0, 0, z0 + h / 2),
              colour=mul(C["stone_dark"], .72), wobble=0)
    drop_faces(p, v, lambda n: n.z > -.5 if top else abs(n.z) < .5)


def stone(p, rng, x0, x1, side, z0, z1, half, out=0.0, top=True):
    """One stone along a side, from x0 to x1 along it, between heights z0 and z1.
    side: 0 front (-y), 1 right (+x), 2 back (+y), 3 left (-x). Only the outer face, the two ends and
    the top are kept."""
    gap = .012
    length = max(.04, x1 - x0 - gap)
    h = max(.04, z1 - z0 - gap)
    d = DEPTH + rng.uniform(-.03, .02)
    jut = out + rng.uniform(-.015, .03)
    along = (x0 + x1) / 2
    across = half + jut - d / 2
    if side == 0:
        loc, size, rot, outward = (along, -across, (z0 + z1) / 2), (length, d, h), (0, 0, 0), Vector((0, -1, 0))
    elif side == 2:
        loc, size, rot, outward = (-along, across, (z0 + z1) / 2), (length, d, h), (0, 0, 0), Vector((0, 1, 0))
    elif side == 1:
        loc, size, rot, outward = (across, along, (z0 + z1) / 2), (d, length, h), (0, 0, 0), Vector((1, 0, 0))
    else:
        loc, size, rot, outward = (-across, -along, (z0 + z1) / 2), (d, length, h), (0, 0, 0), Vector((-1, 0, 0))
    v = p.box(size, loc=loc, rot=rot, colour=stone_colour(rng), wobble=0, ao=.25)
    drop_faces(p, v, lambda n: n.dot(outward) > -.5 and (n.z < .5 or top) and n.z > -.5)
    # rough the face a touch: pull a corner or two in, so no two stones are boxes alike
    for x in v:
        if x.is_valid and rng.random() < .35:
            x.co += outward * -rng.uniform(.0, .014)
    return v


def side_runs(rng, length, lo=.28, hi=.6):
    """Split a side into stone lengths that add up to it."""
    out, x = [], 0.0
    while length - x > lo * 1.4:
        s = rng.uniform(lo, hi)
        if length - x - s < lo * .8:
            break
        out.append((x, x + s))
        x += s
    out.append((x, length))
    return out


def course_ring(p, rng, half, z0, h, out=0.0, top=True, split=.35):
    """A ring of stones round a square of half size `half`, one course from z0 to z0 + h. Front and
    back run the full width and the sides fit between them, so the corners interlock; a share of
    the stones (`split`) are two smaller stones stacked."""
    for side in range(4):
        full = side in (0, 2)
        a = -half if full else -half + DEPTH * .8
        b = half if full else half - DEPTH * .8
        for x0, x1 in side_runs(rng, b - a):
            x0, x1 = a + x0, a + x1
            if rng.random() < split and x1 - x0 > .3:
                mid = z0 + h * rng.uniform(.4, .6)
                stone(p, rng, x0, x1 - rng.uniform(0, .1), side, z0, mid, half, out, top)
                cut = x0 + (x1 - x0) * rng.uniform(.35, .65)
                stone(p, rng, x0, cut, side, mid, z0 + h, half, out, top)
                stone(p, rng, cut, x1, side, mid, z0 + h, half, out, top)
            else:
                stone(p, rng, x0, x1, side, z0, z0 + h, half, out, top)


def tuft(p, rng, x, y, z):
    """A little grass or moss tuft on a capstone edge."""
    col = mix(C["grass_dark"], C["moss"], rng.uniform(0, .6))
    p.cyl(.05 + rng.uniform(0, .03), .01, .07 + rng.uniform(0, .04), loc=(x, y, z + .03), seg=4,
          colour=col, smooth_shade=False)
