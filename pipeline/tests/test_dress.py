import numpy as np

from golfpipe import plants, tees
from golfpipe.surface import TEE

HOLE = {"line": [[0, 200], [0, 0], [100, -100]], "tee": [0, 200], "green": [[95, -105], [105, -105], [105, -95], [95, -95]]}


# walking a bent hole goes round the bend, not straight at the flag
def test_walk_follows_the_hole():
    far = tees.walk([0, 200], HOLE["line"], [100, -100])[0]
    assert abs(far - (200 + np.hypot(100, 100))) < 1e-6


# a tee lands on the painted box at the card's distance
def test_tee_lands_on_its_box():
    surface = np.zeros((1000, 1000), np.uint8)
    # a box 10 m wide and 40 m long, starting at the back
    surface[860:940, 490:510] = TEE
    found = tees.boxes(surface, 0.5, (500, 500))
    assert len(found) == 1
    yards = (195 + np.hypot(100, 100)) / tees.YARD
    at, off = tees.place(HOLE, [yards, None], found, [])
    assert abs(off[0]) < 1 and at[1] is None
    assert abs(at[0][0]) < 5 and abs(at[0][1] - 195) < 3


# thin things under a power line aren't trees, a big tree next to it is
def test_wires_are_not_trees():
    trees = np.array([[0, 0, 0, 20, 2], [50, 3, 0, 20, 2], [50, 0, 0, 15, 6], [0, 40, 0, 20, 2]], np.float32)
    kept = plants.off_wires(trees, [[-100, 0, 100, 0]])
    assert len(kept) == 2 and set(kept[:, 4]) == {6, 2}


# cane replaces the odd round trees in its field, and leaves the paths alone
def test_cane_fills_its_field():
    trees = np.array([[5, 5, 1, 6, 4], [8, 8, 1, 14, 5], [90, 90, 1, 9, 3]], np.float32)
    kind, tint = np.zeros(3, np.uint8), np.zeros(3, np.uint8)
    t, k, c = plants.plant_cane(trees, kind, tint, [[[0, 0], [20, 0], [20, 20], [0, 20]]], lambda x, z: x > 15,
                                lambda x, z: np.ones(len(x)), lambda x, z: np.zeros(len(x)))
    cane = t[k == plants.CANE]
    assert len(t) == len(k) == len(c) and len(cane) > 40
    assert (cane[:, 0] <= 15).all() and (cane[:, 3] > 3).all()
    # the tall tree in it and the one outside stay
    assert (k != plants.CANE).sum() == 2
