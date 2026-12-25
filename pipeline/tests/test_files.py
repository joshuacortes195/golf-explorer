import json
from pathlib import Path

import numpy as np
import pytest

from golfpipe import files
from golfpipe.project import Frame

COURSES = Path(__file__).parents[2] / "web" / "public" / "courses"


# writes a small made up course
def small(tmp_path):
    f = Frame(33.0, -118.002, 33.002, -118.0)
    z, x = np.mgrid[:f.size_z + 1, :f.size_x + 1].astype(float)
    h = 40 + 0.05 * x - 0.03 * z
    gap = np.zeros(h.shape, bool)
    gap[10:20, 10:20] = True
    surf = np.zeros((f.size_z * 2, f.size_x * 2), np.uint8)
    surf[:60] = 2
    pin = [0.0, round(-f.size_z / 2 + 10, 2)]
    hole = {"number": 1, "par": 3, "line": [[0.0, 50.0], pin], "tee": [0.0, 50.0], "pin": pin, "pinSlope": 5.83,
            "green": [[-5, pin[1]], [5, pin[1]], [0, pin[1] + 5]]}
    r, c = 100, 120
    tree = np.array([[c - f.size_x / 2, r - f.size_z / 2, h[r, c], 9, 3]], np.float32)
    lidar = {"dataset": "x", "year": 2020, "groundPointsPerM2": 5.0}
    folder = tmp_path / "small"
    # far ground made from the same slope, so the edges have to meet
    line = np.arange(301) * 20.0 - 3000
    fx, fz = np.meshgrid(line + f.size_x / 2, line + f.size_z / 2)
    far = {"height": 40 + 0.05 * fx - 0.03 * fz, "land": np.zeros((300, 300), np.uint8), "cell": 20, "sea": None}
    files.write(folder, {"id": "small", "name": "Small", "place": "Nowhere"}, f, h, np.full(h.shape, 0.01), gap,
                surf, 0.5, tree, [hole], lidar, ["USGS", "OpenStreetMap contributors"], far)
    return folder, h, gap


def test_round_trip(tmp_path):
    folder, h, gap = small(tmp_path)
    assert files.problems(folder) == []
    c, back, err, surf, trees = files.read(folder)
    # heights survive to within half a step
    assert np.abs(back - h).max() <= c["height"]["scale"] * 0.51
    assert np.isnan(err[7, 7]) and err[40, 40] == pytest.approx(0.01)
    assert surf[0, 0] == 2 and surf[-1, 0] == 0
    assert trees[0, 3] == 9


# the checker has to notice when something is off
def test_checker_catches_problems(tmp_path):
    folder, _, _ = small(tmp_path)
    good = (folder / "course.json").read_text()
    c = json.loads(good)
    c["holes"][0]["pin"] = [0, 60]
    (folder / "course.json").write_text(json.dumps(c))
    assert any("pin" in p for p in files.problems(folder))
    (folder / "course.json").write_text(good)
    v = np.fromfile(folder / "far.bin", "<u2")
    (folder / "far.bin").write_bytes((v + 500).astype("<u2").tobytes())
    assert any("step" in p for p in files.problems(folder))
    (folder / "height.bin").write_bytes(b"short")
    assert any("height" in p for p in files.problems(folder))


def finished():
    index = COURSES / "index.json"
    return [r["id"] for r in json.loads(index.read_text())] if index.exists() else []


# every course we ship has to follow the format
@pytest.mark.parametrize("cid", finished())
def test_finished_course(cid):
    assert files.problems(COURSES / cid) == []
    c = json.loads((COURSES / cid / "course.json").read_text())
    assert len(c["holes"]) == 18
    # hole lines should be about as long as holes really are. chambers bay has a par 4 of 530 yards from the back
    for h in c["holes"]:
        d = np.hypot(*np.diff(np.array(h["line"]), axis=0).T).sum()
        low, high = {3: (70, 260), 4: (220, 500), 5: (380, 620)}[h["par"]]
        assert low < d < high, (cid, h["number"], d)
