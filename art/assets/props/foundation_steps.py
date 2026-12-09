"""One course of stone steps up a building's terrace to its door: a tread slab on a block of
rubble, 0.3 world units wide (0.6 kit metres), one course tall (0.15 units), one tread deep,
stepping out to the front. Origin on the bottom at the back edge (where it meets the step above);
the block reaches out from there to the front (kit -y, glTF +z).

The renderer stands one column of these per step in front of the door socket, each column one
course lower and one tread further out, stacked down to the ground; the columns hide each other's
fronts, so only the treads, risers and sides show."""
from kit import C, mix
from parts.foundation import COURSE, stone_colour, drop_faces

META = {"id": "foundation-steps", "kind": "prop", "variants": 2, "name": "Terrace steps"}

WIDTH = .6          # kit metres
TREAD = .26         # kit metres: 0.13 world units


def build(a):
    p, rng = a.p, a.rng
    slab = .08
    low = COURSE - slab
    # rubble under the tread: two or three stones across, sides and front only
    cuts = [0.0, rng.uniform(.25, .4), 1.0] if a.variant == 0 else [0.0, .3, rng.uniform(.6, .72), 1.0]
    for i in range(len(cuts) - 1):
        x0 = -WIDTH / 2 + cuts[i] * WIDTH + .006
        x1 = -WIDTH / 2 + cuts[i + 1] * WIDTH - .006
        v = p.box((x1 - x0, TREAD - .02, low - .01), loc=((x0 + x1) / 2, -TREAD / 2 - .01, low / 2),
                  colour=stone_colour(rng), wobble=0, ao=.3)
        drop_faces(p, v, lambda n: n.z > -.5 and n.y < .5)
    # the tread: one worn slab, a little proud at the front
    c = mix(stone_colour(rng), C["stone_block"], .4)
    p.box((WIDTH + .02, TREAD + .03, slab), loc=(rng.uniform(-.01, .01), -TREAD / 2 - .02, low + slab / 2),
          rot=(0, 0, rng.uniform(-.04, .04)), colour=c, wobble=0, bevel=.012)
