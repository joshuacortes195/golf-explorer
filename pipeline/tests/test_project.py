import numpy as np
import pytest
from pyproj import Geod

from golfpipe.project import Frame, utm_epsg

BOX = (33.0, -118.01, 33.01, -118.0)


def test_zone():
    assert utm_epsg(33, -118.4) == 32611
    assert utm_epsg(-33, 151) == 32756


# the middle of the box is the middle of the world, east is plus x and north is minus z
def test_directions():
    f = Frame(*BOX)
    x, z = f.from_lonlat(f.lon, f.lat)
    assert abs(x) < 1 and abs(z) < 1
    x2, z2 = f.from_lonlat(f.lon + 0.001, f.lat + 0.001)
    assert x2 > x and z2 < z


# mercator has to land on the same spot as lon lat
def test_mercator_matches_lonlat():
    f = Frame(*BOX)
    r = 6378137.0
    mx = np.radians(-118.003) * r
    my = np.log(np.tan(np.pi / 4 + np.radians(33.004) / 2)) * r
    assert np.allclose(f.from_mercator(mx, my), f.from_lonlat(-118.003, 33.004), atol=0.01)


# distances have to be real metres. raw mercator would be 19% too long here
def test_distances_are_real():
    f = Frame(*BOX)
    _, _, true = Geod(ellps="WGS84").inv(-118.008, 33.002, -118.002, 33.008)
    a, b = np.array(f.from_lonlat(-118.008, 33.002)), np.array(f.from_lonlat(-118.002, 33.008))
    assert np.hypot(*(a - b)) == pytest.approx(true, rel=5e-4)


# box sizes are multiples of 40 so the 2 m error grid and the 20 m far grid both fit
def test_box():
    f = Frame(*BOX)
    assert f.size_x % 40 == 0 and f.size_z % 40 == 0
    assert np.allclose(f.from_lonlat(*f.to_lonlat(100, -200)), (100, -200), atol=1e-3)
    # every corner of our box has to be inside the box we ask lidar for
    x0, y0, x1, y1 = f.mercator_box()
    for a in (-1, 1):
        for b in (-1, 1):
            mx, my = f._back.transform(f.e0 + a * f.size_x / 2, f.n0 + b * f.size_z / 2)
            assert x0 - 1e-6 <= mx <= x1 + 1e-6 and y0 - 1e-6 <= my <= y1 + 1e-6
