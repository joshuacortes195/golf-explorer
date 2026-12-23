import numpy as np

from golfpipe import far
from golfpipe.project import Frame
from shapely.geometry import Polygon


# made up land: the big model sits 1.5 m too high, with sea on the west side
def test_far_meets_the_course(monkeypatch, tmp_path):
    f = Frame(33.0, -118.004, 33.004, -118.0)
    hill = lambda x, z: 60 + 0.01 * x + 0.02 * z
    c = np.arange(301) * 20.0 - 3000
    xx, zz = np.meshgrid(c, c)
    monkeypatch.setattr(far, "elevation", lambda *_: hill(xx, zz) + 1.5)
    monkeypatch.setattr(far, "landcover", lambda *_: np.zeros((300, 300), np.uint8))
    monkeypatch.setattr(far, "sea_shape", lambda *_: Polygon([(-3100, -3100), (-2105, -3100), (-2105, 3100), (-3100, 3100)]))
    x, z = np.meshgrid(np.arange(f.size_x + 1) - f.size_x / 2, np.arange(f.size_z + 1) - f.size_z / 2)
    course = hill(x, z)
    got, report = far.build(f, course, np.zeros(course.shape, bool), 0.8, tmp_path)
    # the offset gets noticed, and the edge still meets exactly
    assert abs(report["modelMinusCourseMedian"] - 1.5) < 1e-6
    assert report["seamAtSharedCorners"] < 1e-9 and report["seamBetweenCornersMax"] < 1e-6
    # no jump one step outside the edge, and the plain model again far away
    row, col = 150, int((f.size_x / 2 + 3000) / 20) + 1
    assert abs(got["height"][row, col] - hill(xx[row, col], zz[row, col])) < 0.1
    assert abs(got["height"][150, 290] - hill(xx[150, 290], 0) - 1.5) < 1e-6
    # sea is flat and marked
    assert (got["height"][:, :45] == 0.8).all() and (got["land"][:, :45] == far.WET).all()
    assert got["land"][150, 200] == far.OPEN and got["sea"] == 0.8
