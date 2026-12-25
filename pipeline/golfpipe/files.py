import json
from pathlib import Path

import numpy as np

ERR_SCALE = 0.002


# heights as whole numbers from 0 to 65535, with the lowest point and step kept in the json
def pack_height(h):
    low, high = float(h.min()), float(h.max())
    scale = max(high - low, 0.001) / 65535
    return np.round((h - low) / scale).astype("<u2"), low, scale


# error grid. every value is whole steps of ERR_SCALE, 255 means we never saw the ground there
def pack_error(se, gap, step=2):
    # each spot speaks for its neighbours too, so take the worst of the 3x3 around it
    pad_e = np.pad(np.where(gap, 0, se), 1)
    pad_g = np.pad(gap.astype(np.uint8), 1, mode="edge")
    rows, cols = se.shape
    worst, missing = np.zeros(se.shape), np.zeros(se.shape, int)
    for i in range(3):
        for j in range(3):
            worst = np.maximum(worst, pad_e[i:i + rows, j:j + cols])
            missing += pad_g[i:i + rows, j:j + cols]
    v = np.clip(np.ceil(worst / ERR_SCALE), 1, 254).astype(np.uint8)
    v[(missing >= 5) | gap] = 255
    return v[::step, ::step]


# writes one course folder in the shape the web page expects
def write(folder: Path, meta, frame, height, se, gap, surface, cell, trees, holes, lidar, credits, far):
    folder.mkdir(parents=True, exist_ok=True)
    hv, low, scale = pack_height(height)
    ev = pack_error(se, gap)
    (folder / "height.bin").write_bytes(hv.tobytes())
    (folder / "error.bin").write_bytes(ev.tobytes())
    (folder / "surface.bin").write_bytes(surface.astype(np.uint8).tobytes())
    (folder / "trees.bin").write_bytes(trees.astype("<f4").tobytes())
    fv, flow, fscale = pack_height(far["height"])
    (folder / "far.bin").write_bytes(fv.tobytes())
    (folder / "farland.bin").write_bytes(far["land"].astype(np.uint8).tobytes())
    info = {
        **meta,
        "origin": {"lat": round(frame.lat, 7), "lon": round(frame.lon, 7), "epsg": frame.epsg,
                   "e0": frame.e0, "n0": frame.n0},
        "size": {"x": frame.size_x, "z": frame.size_z},
        "height": {"file": "height.bin", "cols": hv.shape[1], "rows": hv.shape[0], "cell": 1,
                   "min": low, "scale": scale},
        "error": {"file": "error.bin", "cols": ev.shape[1], "rows": ev.shape[0], "cell": 2, "scale": ERR_SCALE},
        "surface": {"file": "surface.bin", "cols": surface.shape[1], "rows": surface.shape[0], "cell": cell},
        "trees": {"file": "trees.bin", "count": len(trees)},
        "far": {"height": {"file": "far.bin", "cols": fv.shape[1], "rows": fv.shape[0], "cell": far["cell"],
                           "min": flow, "scale": fscale},
                "land": {"file": "farland.bin", "cols": far["land"].shape[1], "rows": far["land"].shape[0],
                         "cell": far["cell"]},
                "seaLevel": far["sea"]},
        "holes": holes, "lidar": lidar, "credits": credits,
    }
    (folder / "course.json").write_text(json.dumps(info, separators=(",", ":")))
    # adds or updates this course in the list
    index = folder.parent / "index.json"
    rows = json.loads(index.read_text()) if index.exists() else []
    rows = [r for r in rows if r["id"] != meta["id"]] + [{k: meta[k] for k in ("id", "name", "place")}]
    index.write_text(json.dumps(sorted(rows, key=lambda r: r["id"]), indent=1))
    return info


# loads a finished course back in as real numbers
def read(folder: Path):
    c = json.loads((folder / "course.json").read_text())
    def raw(part, kind):
        a = np.fromfile(folder / c[part]["file"], kind)
        return a.reshape(c[part]["rows"], c[part]["cols"])
    h = raw("height", "<u2") * c["height"]["scale"] + c["height"]["min"]
    e = raw("error", np.uint8)
    err = np.where(e == 255, np.nan, e * c["error"]["scale"])
    trees = np.fromfile(folder / c["trees"]["file"], "<f4").reshape(-1, 5)
    return c, h, err, raw("surface", np.uint8), trees


# the coarse ground around the course
def read_far(folder, c):
    fh, fl = c["far"]["height"], c["far"]["land"]
    far = np.fromfile(folder / fh["file"], "<u2").reshape(fh["rows"], fh["cols"]) * fh["scale"] + fh["min"]
    return far, np.fromfile(folder / fl["file"], np.uint8).reshape(fl["rows"], fl["cols"])


# goes through every rule of the file format and lists what's broken
def problems(folder: Path):
    bad = []
    def need(ok, text):
        if not ok:
            bad.append(text)
    need((folder / "course.json").exists(), "no course.json")
    if bad:
        return bad
    c = json.loads((folder / "course.json").read_text())
    want = {"id", "name", "place", "origin", "size", "height", "error", "surface", "trees", "far", "holes", "lidar", "credits"}
    # courses that went through dress.py have a few more
    dressed = "things" in c
    if dressed:
        want |= {"things", "photo"}
    need(set(c) - {"tees", "card"} == want, f"wrong keys {set(c) ^ want}")
    need(set(c["origin"]) == {"lat", "lon", "epsg", "e0", "n0"}, "origin keys")
    need(set(c["height"]) == {"file", "cols", "rows", "cell", "min", "scale"}, "height keys")
    need(set(c["error"]) == {"file", "cols", "rows", "cell", "scale"}, "error keys")
    need(set(c["surface"]) == {"file", "cols", "rows", "cell"}, "surface keys")
    need({"dataset", "year", "groundPointsPerM2"} <= set(c["lidar"]), "lidar keys")
    need(c["id"] == folder.name, "id and folder name differ")
    # file sizes have to match the grid sizes
    for part, width in (("height", 2), ("error", 1), ("surface", 1)):
        size = (folder / c[part]["file"]).stat().st_size
        need(size == c[part]["cols"] * c[part]["rows"] * width, f"{part} file size")
    need((folder / c["trees"]["file"]).stat().st_size == c["trees"]["count"] * 20, "trees file size")
    # corner grids have one more sample than cells, the surface grid doesn't
    sx, sz = c["size"]["x"], c["size"]["z"]
    for part, extra in (("height", 1), ("error", 1), ("surface", 0)):
        g = c[part]
        need((g["cols"] - extra) * g["cell"] == sx and (g["rows"] - extra) * g["cell"] == sz, f"{part} grid doesn't span the box")
    # the far ground: sizes, codes, and the shared corners along the course edge have to match
    fh, fl = c["far"]["height"], c["far"]["land"]
    need(set(c["far"]) == {"height", "land", "seaLevel"}, "far keys")
    need((folder / fh["file"]).stat().st_size == fh["cols"] * fh["rows"] * 2, "far file size")
    need((folder / fl["file"]).stat().st_size == fl["cols"] * fl["rows"], "farland file size")
    need((fh["cols"] - 1) * fh["cell"] == fl["cols"] * fl["cell"], "far grids cover different ground")
    need(sum((folder / g["file"]).stat().st_size for g in (fh, fl)) < 1e6, "far files over 1 MB")
    if bad:
        return bad
    c, h, err, surf, trees = read(folder)
    far, land = read_far(folder, c)
    need(land.max() <= 3, "unknown far land code")
    line = np.arange(fh["cols"]) * fh["cell"] - (fh["cols"] - 1) * fh["cell"] / 2
    ci, ri = np.flatnonzero(np.abs(line) <= sx / 2), np.flatnonzero(np.abs(line) <= sz / 2)
    need(line[ci[0]] == -sx / 2 and line[ri[0]] == -sz / 2, "far lines miss the course edge")
    step = far[np.ix_(ri, ci)] - h[np.ix_((line[ri] + sz / 2).astype(int), (line[ci] + sx / 2).astype(int))]
    edge = np.concatenate([step[0], step[-1], step[:, 0], step[:, -1]])
    need(np.abs(edge).max() <= fh["scale"] + c["height"]["scale"], "step between the course and the far ground")
    need(surf.max() <= 8, "unknown surface code")
    need(np.isfinite(h).all(), "bad heights")
    need(np.isfinite(trees).all(), "bad trees")
    need((np.abs(trees[:, 0]) <= sx / 2).all() and (np.abs(trees[:, 1]) <= sz / 2).all(), "tree outside the box")
    need((trees[:, 3] > 0).all() and (trees[:, 4] > 0).all(), "tree with no size")
    # tree feet should be on the ground
    c0 = np.round(trees[:, 0] + sx / 2).astype(int).clip(0, h.shape[1] - 1)
    r0 = np.round(trees[:, 1] + sz / 2).astype(int).clip(0, h.shape[0] - 1)
    if len(trees):
        need(np.quantile(np.abs(h[r0, c0] - trees[:, 2]), 0.95) < 1.0, "trees don't stand on the ground")
    # holes: in order, inside the box, and the pin on a green cell
    nums = [x["number"] for x in c["holes"]]
    need(nums == sorted(set(nums)), "hole numbers out of order or doubled")
    for x in c["holes"]:
        keys = {"number", "par", "line", "tee", "pin", "pinSlope", "green"} | ({"tees"} if "tees" in c else set())
        need(set(x) == keys, f"hole {x['number']} keys")
        # every tee on the card needs a spot on every hole
        need(len(x.get("tees", [])) == len(c.get("tees", [])), f"hole {x['number']} is missing tees")
        for t in x.get("tees", []):
            need(abs(t["at"][0]) <= sx / 2 and abs(t["at"][1]) <= sz / 2, f"hole {x['number']} tee leaves the box")
        need(3 <= x["par"] <= 6, f"hole {x['number']} par")
        need(len(x["line"]) >= 2 and len(x["green"]) >= 3, f"hole {x['number']} shapes")
        for a, b in x["line"] + x["green"] + [x["tee"], x["pin"]]:
            need(abs(a) <= sx / 2 and abs(b) <= sz / 2, f"hole {x['number']} leaves the box")
        a, b = x["pin"]
        cell = c["surface"]["cell"]
        code = surf[min(int((b + sz / 2) / cell), surf.shape[0] - 1), min(int((a + sx / 2) / cell), surf.shape[1] - 1)]
        need(code == 2, f"hole {x['number']} pin is on surface {code}, not green")
        need(0 <= x["pinSlope"] < 15, f"hole {x['number']} pin slope")
        need(x["tee"] == x["line"][0], f"hole {x['number']} tee isn't the start of the line")
    need(any("OpenStreetMap" in t for t in c["credits"]), "OpenStreetMap credit missing")
    need(any("USGS" in t or "Geological" in t for t in c["credits"]), "USGS credit missing")
    # the card's own totals have to match its holes
    for i, t in enumerate(c.get("tees", [])):
        need(sum(x["tees"][i]["yards"] for x in c["holes"]) == t["total"], f"{t['name']} tee yards don't add up")
    if dressed:
        kinds = np.fromfile(folder / c["trees"]["kinds"], np.uint8)
        need(kinds.size == len(trees) * 2, "kinds file size")
        need(kinds[::2].max(initial=0) < 8, "unknown kind of plant")
        for name in (c["photo"]["file"], c["photo"]["around"]):
            need((folder / name).exists(), f"no {name}")
        built = json.loads((folder / c["things"]).read_text())
        need(set(built) == {"buildings", "things"}, "things keys")
        need(all(b["tall"] > 0 and len(b["at"]) >= 6 for b in built["buildings"]), "bad building")
        need(any("Agriculture" in t for t in c["credits"]), "photo credit missing")
    index = json.loads((folder.parent / "index.json").read_text())
    need(any(r == {k: c[k] for k in ("id", "name", "place")} for r in index), "not in index.json")
    return bad
