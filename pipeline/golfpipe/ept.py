import io
import json
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from pathlib import Path

import laspy
import numpy as np

from .net import fetch

BUCKET = "https://s3-us-west-2.amazonaws.com/usgs-lidar-public/"
BLOCK = 200.0
PAD = 15.0

# how one laser point sits on disk, 20 bytes
POINT = np.dtype([("x", "<f4"), ("z", "<f4"), ("h", "<f4"), ("inten", "<u2"), ("line", "<u2"),
                  ("cls", "u1"), ("ret", "u1"), ("nret", "u1"), ("pick", "u1")])


# walks the octree and lists every tile that touches the box
def nodes(info, tree, box, load):
    x0, y0, z0, x1, *_ = info["bounds"]
    width = x1 - x0
    out, todo = [], [(0, 0, 0, 0)]
    while todo:
        d, x, y, z = todo.pop()
        key = f"{d}-{x}-{y}-{z}"
        side = width / 2 ** d
        ax, ay = x0 + x * side, y0 + y * side
        if ax > box[2] or ax + side < box[0] or ay > box[3] or ay + side < box[1]:
            continue
        if key not in tree:
            continue
        # -1 means the rest of this branch lives in its own file
        if tree[key] == -1:
            tree.update(load(key))
        if tree[key] > 0:
            out.append((key, tree[key]))
        todo += [(d + 1, 2 * x + i, 2 * y + j, 2 * z + k) for i in (0, 1) for j in (0, 1) for k in (0, 1)]
    return out


# turns the laser clock into a date, or none if the file uses week seconds
def flight_day(gps):
    if gps < 1e7:
        return None
    return (datetime(1980, 1, 6) + timedelta(seconds=gps + 1e9 - 18)).strftime("%Y-%m-%d")


# the only thing that knows where blocks live on disk
class Blocks:
    def __init__(self, folder: Path, frame):
        self.folder = folder
        self.hx, self.hz = frame.size_x / 2, frame.size_z / 2
        self.nx = int(np.ceil((frame.size_x + 2 * PAD) / BLOCK))
        self.nz = int(np.ceil((frame.size_z + 2 * PAD) / BLOCK))

    def path(self, bx, bz):
        return self.folder / f"{bx}_{bz}.pts"

    # splits points by block and adds them to the files
    def add(self, pts):
        bx = ((pts["x"] + self.hx + PAD) // BLOCK).astype(int)
        bz = ((pts["z"] + self.hz + PAD) // BLOCK).astype(int)
        code = bx * 1000 + bz
        order = np.argsort(code, kind="stable")
        pts, code = pts[order], code[order]
        cuts = np.flatnonzero(np.diff(code)) + 1
        for part, c in zip(np.split(pts, cuts), code[np.r_[0, cuts]] if len(code) else []):
            with open(self.path(c // 1000, c % 1000), "ab") as f:
                f.write(part.tobytes())

    # every point inside a rectangle, reads only the blocks it needs
    def read(self, x0, z0, x1, z1):
        got = []
        for bx in range(max(int((x0 + self.hx + PAD) // BLOCK), 0), min(int((x1 + self.hx + PAD) // BLOCK) + 1, self.nx)):
            for bz in range(max(int((z0 + self.hz + PAD) // BLOCK), 0), min(int((z1 + self.hz + PAD) // BLOCK) + 1, self.nz)):
                if self.path(bx, bz).exists():
                    p = np.fromfile(self.path(bx, bz), POINT)
                    got.append(p[(p["x"] >= x0) & (p["x"] < x1) & (p["z"] >= z0) & (p["z"] < z1)])
        return np.concatenate(got) if got else np.empty(0, POINT)


# streams the lidar for one course into block files, a tile at a time
def stream(dataset, frame, cache: Path, unit=1.0):
    done = cache / "points.json"
    blocks = Blocks(cache / "blocks", frame)
    want = [dataset, frame.e0, frame.n0, frame.size_x, frame.size_z]
    if done.exists() and json.loads(done.read_text()).get("box") == want:
        return blocks, json.loads(done.read_text())
    blocks.folder.mkdir(parents=True, exist_ok=True)
    for old in blocks.folder.glob("*.pts"):
        old.unlink()
    raw = cache / "laz"
    raw.mkdir(exist_ok=True)

    base = BUCKET + dataset + "/"
    info = fetch(base + "ept.json").json()
    if info["srs"].get("horizontal") != "3857" or info["dataType"] != "laszip":
        raise ValueError("this reader only knows web mercator laszip tiles")

    def load(key):
        return fetch(f"{base}ept-hierarchy/{key}.json").json()

    box = frame.mercator_box(PAD)
    todo = nodes(info, load("0-0-0-0"), box, load)
    print(f"  {len(todo)} tiles, {sum(n for _, n in todo) / 1e6:.1f}M points in them")

    # grabs one tile, from disk if we already have it
    def grab(item):
        path = raw / f"{item[0]}.laz"
        if not path.exists():
            data = fetch(f"{base}ept-data/{item[0]}.laz").content
            path.write_bytes(data)
        return item[0], path

    classes, days, size = Counter(), Counter(), 0
    hx, hz = frame.size_x / 2 + PAD, frame.size_z / 2 + PAD
    with ThreadPoolExecutor(6) as pool:
        # small batches so finished tiles don't pile up in memory
        for s in range(0, len(todo), 24):
            for key, path in pool.map(grab, todo[s:s + 24]):
                size += path.stat().st_size
                las = laspy.read(io.BytesIO(path.read_bytes()))
                mx, my = np.asarray(las.x), np.asarray(las.y)
                # quick crop first, then the exact one in local metres
                near = (mx > box[0]) & (mx < box[2]) & (my > box[1]) & (my < box[3])
                if not near.any():
                    continue
                x, z = frame.from_mercator(mx[near], my[near])
                keep = (np.abs(x) < hx) & (np.abs(z) < hz)
                cls = np.asarray(las.classification)[near]
                classes.update(dict(zip(*[a.tolist() for a in np.unique(cls[keep], return_counts=True)])))
                # 7 and 18 are noise
                keep &= (cls != 7) & (cls != 18)
                if not keep.any():
                    continue
                p = np.empty(int(keep.sum()), POINT)
                p["x"], p["z"] = x[keep], z[keep]
                p["h"] = np.asarray(las.z)[near][keep] * unit
                p["inten"] = np.asarray(las.intensity)[near][keep]
                p["line"] = np.asarray(las.point_source_id)[near][keep]
                p["cls"] = cls[keep]
                p["ret"] = np.asarray(las.return_number)[near][keep]
                p["nret"] = np.asarray(las.number_of_returns)[near][keep]
                # mark a random 5% for the final test and another 5% for picking settings
                # seeded by the tile name so reruns pick the same points
                rng = np.random.default_rng([int(v) for v in key.split("-")])
                u = rng.random(len(p))
                p["pick"] = np.where(u < 0.05, 1, np.where(u < 0.10, 2, 0))
                g = np.asarray(las.gps_time)[near][keep]
                for t, n in zip(*np.unique((g // 3600), return_counts=True)):
                    days[flight_day(t * 3600)] += int(n)
                blocks.add(p)
            print(f"  {min(s + 24, len(todo))}/{len(todo)} tiles, {size / 1e6:.0f} MB", flush=True)

    meta = {"dataset": dataset, "box": want, "tiles": len(todo), "megabytes": round(size / 1e6, 1),
            "classes": {str(k): int(v) for k, v in sorted(classes.items())},
            "days": {str(k): v for k, v in sorted(days.items(), key=str)}}
    done.write_text(json.dumps(meta, indent=1))
    return blocks, meta
