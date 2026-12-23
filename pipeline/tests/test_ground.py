import numpy as np
import pytest

from golfpipe import ept, ground
from golfpipe.project import Frame


# fake laser points spread at random over a patch
def cloud(f, n=60000, half=25, noise=0.0, seed=1):
    rng = np.random.default_rng(seed)
    x, z = rng.uniform(-half, half, n), rng.uniform(-half, half, n)
    return x, z, f(x, z) + rng.normal(0, noise, n)


# a tilted plane has to come back with the same tilt
@pytest.mark.parametrize("sigma,deg", [(0.7, 1), (1.5, 2)])
def test_plane_slope(sigma, deg):
    x, z, h = cloud(lambda x, z: 100 + 0.03 * x - 0.05 * z)
    got, se, _ = ground.fit(x, z, h, -15, -15, 31, 31, sigma, deg)
    down, right = np.gradient(got)
    assert np.allclose(right, 0.03, atol=1e-6)
    assert np.allclose(down, -0.05, atol=1e-6)
    assert abs(got[15, 15] - 100) < 1e-6
    assert se.max() < 1e-4


# a bowl should be exact with the bending fit
def test_curved_fit():
    x, z, h = cloud(lambda x, z: 0.002 * x * x + 0.001 * x * z - 0.003 * z * z)
    got, _, _ = ground.fit(x, z, h, -10, -10, 21, 21, 1.5, 2)
    c = np.arange(-10, 11)
    xx, zz = np.meshgrid(c, c)
    assert np.allclose(got, 0.002 * xx * xx + 0.001 * xx * zz - 0.003 * zz * zz, atol=1e-6)


# the error we claim has to match the error we really make
@pytest.mark.parametrize("sigma,deg", [(0.7, 1), (1.5, 2)])
def test_error_is_honest(sigma, deg):
    x, z, h = cloud(lambda x, z: 0.02 * x, n=20000, noise=0.05)
    got, se, _ = ground.fit(x, z, h, -20, -20, 41, 41, sigma, deg)
    true = np.meshgrid(np.arange(-20, 21), np.arange(-20, 21))[0] * 0.02
    score = (got - true) / se
    assert 0.8 < score.std() < 1.25


# no points on one side means no answer, not a wild guess
def test_gap_is_left_empty():
    x, z, h = cloud(lambda x, z: 0 * x)
    keep = x < 0
    got, _, _ = ground.fit(x[keep], z[keep], h[keep], -15, -15, 31, 31, 0.7, 1)
    assert np.isfinite(got[:, :14]).all()
    assert np.isnan(got[:, 17:]).all()


# a hole in a slope gets filled by the same slope
def test_fill_follows_the_slope():
    xx, zz = np.meshgrid(np.arange(60.0), np.arange(50.0))
    h = 0.1 * xx - 0.2 * zz
    holed = h.copy()
    holed[20:35, 15:40] = np.nan
    assert np.allclose(ground.fill(holed), h, atol=1e-3)


# the whole grid step, with points going through the files on disk
def test_grid_and_held_out_points(tmp_path):
    f = Frame(33.0, -118.0, 33.0024, -117.9971)
    hx, hz = f.size_x / 2 + ept.PAD, f.size_z / 2 + ept.PAD
    rng = np.random.default_rng(3)
    n = 500000
    p = np.zeros(n, ept.POINT)
    p["x"], p["z"] = rng.uniform(-hx, hx, n) * 0.999, rng.uniform(-hz, hz, n) * 0.999
    p["h"] = 50 + 0.04 * p["x"] + 0.02 * p["z"] + rng.normal(0, 0.03, n)
    p["cls"], p["pick"] = 2, rng.random(n) < 0.05
    # one flight line sits 4 cm higher than the other
    p["line"] = rng.integers(1, 3, n)
    p["h"][p["line"] == 2] += 0.04
    b = ept.Blocks(tmp_path, f)
    b.add(p)
    h, se, seen = ground.grid(b, f, np.zeros((f.size_z + 1, f.size_x + 1)), skip=(1,))
    down, right = np.gradient(h)
    assert np.isfinite(h).all()
    assert abs(right.mean() - 0.04) < 1e-4 and abs(down.mean() - 0.02) < 1e-4
    everywhere = np.ones(h.shape, bool)
    got = ground.check(b, f, h, {"all": everywhere})["all"]
    assert abs(got["rmse"] - np.hypot(0.03, 0.02)) < 0.003 and abs(got["bias"]) < 0.002
    gap = ground.line_error(b, f, {"all": everywhere})["all"]
    assert abs(gap["sigmaPerLine"] - 0.04 / np.sqrt(2)) < 0.002
    assert np.median(seen) == 2
