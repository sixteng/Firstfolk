"""One course of dry-stone walling for the terrace under a building on a slope.

1 x 1 world units in plan (2 x 2 kit metres), one course tall (0.15 units), origin on the bottom of
the course at its centre. The renderer stacks these from the cap down to the ground, scaling x/z to
the footprint, each lower course 4% wider (the batter), and picks the variant by a hash of tile and
course, so stacked courses don't repeat. Stones on the outer faces only; a dark mortar core with a
top fills the inside, so the ledge of a wider course below never shows a hole."""
from parts.foundation import COURSE, HALF, core, course_ring

META = {"id": "foundation-course", "kind": "prop", "variants": 4, "name": "Terrace course"}


def build(a):
    p, rng = a.p, a.rng
    core(p, HALF, 0, COURSE)
    course_ring(p, rng, HALF, 0, COURSE, split=(.2, .42, .3, .45)[a.variant])
