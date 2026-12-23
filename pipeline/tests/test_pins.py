import numpy as np
import pytest
from shapely.geometry import Point

from golfpipe import pins
from golfpipe.project import Frame


@pytest.fixture
def land():
    f = Frame(33.0, -118.002, 33.002, -118.0)
    x, z = np.meshgrid(np.arange(f.size_x + 1) - f.size_x / 2, np.arange(f.size_z + 1) - f.size_z / 2)
    return f, x, z


def circle(r):
    return list(Point(0, 0).buffer(r).exterior.coords)[:-1]


# steep green with one flat shelf on the east side, the pin has to find the shelf
def test_finds_the_flat_shelf(land):
    f, x, z = land
    h = 0.05 * np.minimum(x, 4)
    pin, slope = pins.choose(h, f, circle(14))
    assert 5 <= pin[0] <= 10 and slope < 0.3
    assert 14 - np.hypot(*pin) >= 3.9
    # nearest the middle among the flat spots
    assert abs(pin[1]) < 1.5


# an even slope has nothing flatter to offer, so stay in the middle
def test_even_slope_stays_central(land):
    f, x, z = land
    pin, slope = pins.choose(0.02 * x + 0.01 * z, f, circle(12))
    assert np.hypot(*pin) < 0.5
    assert slope == pytest.approx(np.hypot(2, 1), abs=0.01)


# a green too small for 4 m of room still gets a pin, as deep in as it can
def test_small_green(land):
    f, x, z = land
    pin, _ = pins.choose(0.05 * x * 0, f, circle(3))
    assert np.hypot(*pin) < 0.6
