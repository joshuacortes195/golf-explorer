import numpy as np
import pytest
import shapely
from shapely.geometry import LineString, Polygon

from golfpipe import osm, surface, trees
from golfpipe.osm import Feature
from golfpipe.project import Frame


@pytest.fixture
def frame():
    return Frame(33.0, -118.002, 33.002, -118.0)


# a little fake course with one of everything
def little_course(frame):
    box = shapely.box
    return [
        Feature({"leisure": "golf_course", "name": "Test Links"}, box(-80, -80, 80, 80), "way/1"),
        Feature({"golf": "fairway"}, box(-20, -60, 20, 60), "way/2"),
        Feature({"golf": "green"}, box(-10, -60, 10, -40), "way/3"),
        Feature({"golf": "bunker"}, box(8, -50, 18, -40), "way/4"),
        Feature({"golf": "bunker"}, box(-2, -52, 2, -48), "way/5"),
        Feature({"golf": "tee"}, box(-5, 50, 5, 58), "way/6"),
        Feature({"golf": "cartpath"}, LineString([(-70, 20), (70, 20)]), "way/7"),
        Feature({"natural": "water"}, box(40, 40, 60, 60), "way/8"),
        Feature({"natural": "wood"}, box(-75, -75, -50, -50), "way/9"),
        Feature({"golf": "hole", "ref": "1", "par": "4"}, LineString([(0, 54), (3, 0), (0, -50)]), "way/10"),
    ]


def test_burn_area_and_place():
    m = surface.burn(shapely.box(0, -10, 5, 0), 40, 40, 0.5, 20, 20)
    # 5 by 10 metres in half metre cells, up and to the right of the middle
    assert m.sum() == 200
    r, c = np.nonzero(m)
    assert r.max() < 20 and c.min() == 20


def test_burn_keeps_holes():
    ring = Polygon([(-8, -8), (8, -8), (8, 8), (-8, 8)], [[(-4, -4), (4, -4), (4, 4), (-4, 4)]])
    m = surface.burn(ring, 40, 40, 0.5, 20, 20)
    assert m.sum() * 0.25 == 16 * 16 - 8 * 8


def test_paint_order(frame):
    feats = little_course(frame)
    s = surface.shapes(feats, frame, osm.course_area(feats, "test links"))
    g = surface.paint(s, frame)
    at = lambda x, z: g[int((z + frame.size_z / 2) * 2), int((x + frame.size_x / 2) * 2)]
    assert at(0, 0) == surface.FAIRWAY
    assert at(5, -45) == surface.GREEN
    assert at(9, -45) == surface.GREEN  # green wins where a bunker outline spills over it
    assert at(14, -45) == surface.BUNKER  # bunker wins over fairway
    assert at(0, -50) == surface.BUNKER  # a bunker in the middle of a green stays
    assert at(0, 54) == surface.TEE
    assert at(0, 20) == surface.PATH
    assert at(50, 50) == surface.WATER
    assert at(-60, -60) == surface.WOODS
    assert at(-60, 0) == surface.ROUGH
    assert at(-88, 0) == surface.OUTSIDE


def test_holes(frame):
    feats = little_course(frame)
    area = osm.course_area(feats, "Test Links")
    got, _ = osm.holes(feats, area)
    assert [h["number"] for h in got] == [1]
    assert got[0]["pin"] == [0, -50] and got[0]["tee"] == [0, 54] and got[0]["par"] == 4
    # same thing drawn backwards comes out the right way round
    feats[-1].geom = LineString([(0, -50), (3, 0), (0, 54)])
    assert osm.holes(feats, area)[0][0]["tee"] == [0, 54]


# coast running north to south with the sea on its right. heading south, right is west
def test_ocean_side():
    box = shapely.box(-100, -100, 100, 100)
    south = Feature({"natural": "coastline"}, LineString([(-20, -150), (-25, 0), (-20, 150)]), "way/1")
    sea = osm.ocean([south], box)
    assert sea.contains(shapely.Point(-60, 0)) and not sea.contains(shapely.Point(60, 0))
    north = Feature({"natural": "coastline"}, LineString([(-20, 150), (-25, 0), (-20, -150)]), "way/1")
    assert osm.ocean([north], box).contains(shapely.Point(60, 0))


# three fake trees and a house. trees come back, the house doesn't
def test_tree_finder(frame):
    rows, cols = int(frame.size_z * 2), int(frame.size_x * 2)
    z, x = np.mgrid[:rows, :cols]
    x, z = (x + 0.5) / 2 - frame.size_x / 2, (z + 0.5) / 2 - frame.size_z / 2
    top = np.zeros((rows, cols), np.float32)
    real = [(-40, -30, 12, 4), (10, 20, 8, 3), (17, 20, 9, 3)]
    for tx, tz, h, r in real:
        d = np.hypot(x - tx, z - tz)
        top = np.maximum(top, np.where(d < r, h * (1 - 0.5 * (d / r) ** 2), 0).astype(np.float32))
    house = (np.abs(x - 50) < 6) & (np.abs(z + 40) < 6)
    top[house] = 5
    hits = np.where(top > 0, 4, 0)
    split = np.where(house, 0, hits // 2)
    found, _ = trees.find(top, hits, split, np.zeros_like(house), lambda a, b: a * 0 + 7, frame)
    assert len(found) == 3
    for tx, tz, h, r in real:
        t = found[np.hypot(found[:, 0] - tx, found[:, 1] - tz).argmin()]
        assert np.hypot(t[0] - tx, t[1] - tz) < 1.0
        assert abs(t[3] - h) < 0.5 and abs(t[4] - r) < 0.8 and t[2] == 7
