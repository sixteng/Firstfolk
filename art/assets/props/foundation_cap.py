"""The top course of a building's terrace: a short course of stones under flat capstones that
overhang a little, with grass and moss on the edge. Same frame as foundation-course (1 x 1 world
units in plan, one course tall, origin on the bottom); the building's floor sits on its top."""
from kit import C, mix
from parts.foundation import COURSE, HALF, core, course_ring, stone_colour, side_runs, tuft, drop_faces

META = {"id": "foundation-cap", "kind": "prop", "variants": 2, "name": "Terrace capstones"}

SLAB = .09          # capstone thickness
OVER = .05          # overhang past the course below


def build(a):
    p, rng = a.p, a.rng
    low = COURSE - SLAB
    core(p, HALF, 0, low, top=False)
    course_ring(p, rng, HALF, 0, low, split=0, top=False)
    # the floor under the building, and big flat capstones round the rim
    p.box((2 * HALF - .2, 2 * HALF - .2, .02), loc=(0, 0, COURSE - .01), colour=mix(C["stone_dark"], C["dirt"], .3), wobble=0)
    rim = .34
    h = HALF + OVER
    for side in range(4):
        full = side in (0, 2)
        lo_, hi_ = (-h, h) if full else (-h + rim, h - rim)
        for x0, x1 in side_runs(rng, hi_ - lo_, .4, .75):
            x0, x1 = lo_ + x0 + .008, lo_ + x1 - .008
            along, l = (x0 + x1) / 2, x1 - x0
            w = rim + rng.uniform(-.04, .03)
            t = SLAB + rng.uniform(-.015, .01)
            c = mix(stone_colour(rng), C["stone_block"], .3)
            z = COURSE - t / 2 + rng.uniform(-.008, .006)
            if side == 0:
                loc, size = (along, -h + w / 2, z), (l, w, t)
            elif side == 2:
                loc, size = (-along, h - w / 2, z), (l, w, t)
            elif side == 1:
                loc, size = (h - w / 2, along, z), (w, l, t)
            else:
                loc, size = (-h + w / 2, -along, z), (w, l, t)
            v = p.box(size, loc=loc, rot=(rng.uniform(-.02, .02), rng.uniform(-.02, .02), 0), colour=c,
                  wobble=0)
            drop_faces(p, v, lambda n: n.z > -.5)
    # grass and moss where soil gathered on the edge
    for i in range(4):
        side = rng.randrange(4)
        t = rng.uniform(-.85, .85)
        e = h - rng.uniform(.03, .12)
        x, y = [(t, -e), (e, t), (-t, e), (-e, -t)][side]
        tuft(p, rng, x, y, COURSE)
