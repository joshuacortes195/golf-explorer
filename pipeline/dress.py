# second step, after build_course.py: makes a finished course look like the real place. it adds the scorecard's tees on their real
# tee boxes, the kind of every plant, the real buildings and landmarks, and the ground's own colors from an aerial photo.
# it reads the course folder the first step wrote and writes back into it, and running it twice gives the same thing
import argparse
import json
import shutil
import sys
from pathlib import Path

import numpy as np
import shapely
from scipy import ndimage

from golfpipe import osm, photo, plants, tees, things
from golfpipe.project import Frame
from golfpipe.surface import BUNKER, FAIRWAY, GREEN, PATH, TEE, WATER, burn

HERE = Path(__file__).parent
CREDIT = "Aerial photo: USDA National Agriculture Imagery Program, public domain, hosted by Microsoft Planetary Computer"
# half the size of the photo around the course is the course's own plus this
AROUND = 950


# the map for a course, asked once and kept. more kinds of things than the first step needs
def world(spec, cache):
    save = cache / f"{spec['id']}.json"
    if not save.exists():
        box = ",".join(f"{v:.6f}" for v in spec["bbox"])
        keys = ['"building"', '"barrier"', '"power"', '"man_made"', '"bridge"']
        body = "".join(f"way[{k}]({box});relation[{k}]({box});" for k in keys)
        save.write_text(json.dumps(osm.overpass(f"[out:json][timeout:120];({body});out geom;")))
    return json.loads(save.read_text())


# a tee that isn't on the map goes on the line of the hole, exactly as far out as the card says
def on_line(hole, yards):
    line, mid = hole["line"], tees.middle_of(hole["green"])
    a = np.linspace(0, 1, 60)[:, None]
    pts = np.concatenate([np.asarray(p) + (np.asarray(q) - np.asarray(p)) * a for p, q in zip(line[:-1], line[1:])])
    far = np.array([walk_from(p, line, mid) for p in pts])
    return [round(float(v), 1) for v in pts[np.abs(far - yards * tees.YARD).argmin()]]


# like tees.walk, but it knows which bends are already behind the spot
def walk_from(p, line, mid):
    ahead = [q for q in line[1:-1] if np.hypot(*(np.asarray(q) - mid)) < np.hypot(*(p - mid)) - 5]
    chain = [p, *[np.asarray(q) for q in ahead], mid]
    return sum(float(np.hypot(*(b - a))) for a, b in zip(chain[:-1], chain[1:]))


def dress(spec, look, card, folder, cache):
    info = json.loads((folder / "course.json").read_text())
    frame = Frame(*spec["bbox"])
    size = info["size"]
    half = (size["x"] / 2, size["z"] / 2)
    raw = cache / f"{spec['id']}-trees.bin"
    # the laser's own list of trees, kept aside so this can run again
    if "kinds" not in info["trees"]:
        shutil.copy(folder / "trees.bin", raw)
    trees = np.fromfile(raw, "<f4").reshape(-1, 5)
    s, hgt = info["surface"], info["height"]
    surf = np.fromfile(folder / "surface.bin", np.uint8).reshape(s["rows"], s["cols"])
    heights = np.fromfile(folder / "height.bin", "<u2").reshape(hgt["rows"], hgt["cols"]) * hgt["scale"] + hgt["min"]
    ground = lambda x, z: heights[np.round(np.asarray(z) + half[1]).astype(int).clip(0, hgt["rows"] - 1),
                                  np.round(np.asarray(x) + half[0]).astype(int).clip(0, hgt["cols"] - 1)]
    feats = osm.features(world(spec, cache), frame)
    pic, day = photo.aerial(frame, *half, 0.5, cache, spec["id"])
    if pic.shape[1:] != surf.shape:
        raise SystemExit(f"{spec['id']}: the photo is {pic.shape}, the course is {surf.shape}")

    # tees
    note = []
    if card:
        sets = [t for t in card["tees"] if t.get("on_scorecard", True)]
        found = tees.boxes(surf, s["cell"], (size["x"], size["z"]))
        on, by_line = 0, 0
        for i, h in enumerate(info["holes"]):
            yards = [t["holes"][i] for t in sets]
            at, off = tees.place(h, yards, found, [o for o in info["holes"] if o is not h])
            h["tees"] = []
            for y, p, o in zip(yards, at, off):
                if p is None or abs(o) > 9:
                    p = on_line(h, y)
                    by_line += 1
                else:
                    on += 1
                h["tees"].append({"at": p, "yards": y})
        info["tees"] = [{"name": t["name"], "color": t["color"], "total": t["total"], "rating": t.get("rating"), "slope": t.get("slope")} for t in sets]
        info["card"] = look.get("card", "")
        note.append(f"{on} tees on real tee boxes, {by_line} placed by the card's yards")

    # plants
    wet = surf == WATER
    sea = info["far"]["seaLevel"] if info.get("far") else None
    ocean = (ndimage.zoom(heights[:-1, :-1], 2, order=0) < sea + 0.5) if sea is not None else np.zeros(surf.shape, bool)
    sea_far = ndimage.distance_transform_edt(~ocean) * s["cell"] if ocean.any() else np.full(surf.shape, 1e6)
    # the laser hits power lines too, and they come out as a tidy row of thin trees
    lines = things.lines(feats, look, half)
    trees = plants.off_wires(trees, [t["at"] for t in lines if t["kind"] in ("wires", "poles")])
    kind, tint, _ = plants.sort(trees, pic, half, s["cell"], look, plants.at(sea_far, trees[:, 0], trees[:, 1], half, s["cell"]))
    golf = np.isin(surf, (FAIRWAY, GREEN, TEE, BUNKER, WATER, PATH))
    clear = ndimage.binary_dilation(golf, iterations=3)
    # how far each spot is from grass somebody plays on
    playing = ndimage.distance_transform_edt(~ndimage.binary_dilation(np.isin(surf, (FAIRWAY, GREEN, TEE, PATH)), iterations=16)) * s["cell"]
    trees, kind, tint = plants.plant_cane(trees, kind, tint, look.get("cane", []), lambda x, z: plants.at(clear, x, z, half, s["cell"]), ground,
                                          lambda x, z: plants.at(playing, x, z, half, s["cell"]))
    # single trees people know by name get the right kind by hand
    for x, z, reach, name in look.get("is", []):
        kind[np.hypot(trees[:, 0] - x, trees[:, 1] - z) < reach] = plants.KINDS.index(name)
    for gone in look.get("gone", []):
        ok = np.hypot(trees[:, 0] - gone[0], trees[:, 1] - gone[1]) > gone[2]
        trees, kind, tint = trees[ok], kind[ok], tint[ok]
    (folder / "trees.bin").write_bytes(trees.astype("<f4").tobytes())
    (folder / "kinds.bin").write_bytes(np.column_stack([kind, tint]).astype(np.uint8).tobytes())
    info["trees"] = {"file": "trees.bin", "count": len(trees), "kinds": "kinds.bin"}
    note.append(", ".join(f"{(kind == i).sum()} {n}" for i, n in enumerate(plants.KINDS) if (kind == i).any()))

    # buildings and landmarks
    built = things.buildings(feats, look, pic, half, s["cell"])
    (folder / "things.json").write_text(json.dumps({"buildings": built, "things": lines}, separators=(",", ":")))
    info["things"] = "things.json"
    note.append(f"{len(built)} buildings, " + ", ".join(sorted({t['kind'] for t in lines})))

    # ground colors: a sharp picture of the course and a coarser one of what's around it
    hide = np.zeros(surf.shape, bool)
    rows, cols = surf.shape
    dots = np.zeros(surf.shape, np.float32)
    r, c = ((trees[:, 1] + half[1]) / s["cell"]).astype(int), ((trees[:, 0] + half[0]) / s["cell"]).astype(int)
    ok = (r >= 0) & (r < rows) & (c >= 0) & (c < cols) & (trees[:, 3] > 1.5)
    np.maximum.at(dots, (r[ok], c[ok]), trees[ok, 4] / s["cell"] + 2)
    # every crown as a disc: far enough inside the closest treetop's reach
    away, (ir, ic) = ndimage.distance_transform_edt(dots == 0, return_indices=True)
    hide |= away < dots[ir, ic]
    for b in built:
        hide |= burn(shapely.Polygon(np.reshape(b["at"], (-1, 2))).buffer(1.5), rows, cols, s["cell"], size["x"], size["z"])
    flat = photo.ground_color(pic, hide)
    step = 2 if max(rows, cols) <= 4096 else 3
    flat = np.stack([ndimage.uniform_filter(f.astype(np.float32), step)[::step, ::step] for f in flat]).astype(np.uint8)
    photo.save(folder / "photo.webp", flat)
    wide, _ = photo.aerial(frame, half[0] + AROUND, half[1] + AROUND, 2.5, cache, spec["id"] + "-around")
    photo.save(folder / "around.webp", ndimage.gaussian_filter(wide[:3].astype(np.float32), (0, 0.5, 0.5)).astype(np.uint8), 78)
    info["photo"] = {"file": "photo.webp", "around": "around.webp", "reach": AROUND, "taken": day}
    if CREDIT not in info["credits"]:
        info["credits"].insert(1, CREDIT)
    (folder / "course.json").write_text(json.dumps(info, separators=(",", ":"), ensure_ascii=False))
    print(f"{spec['id']}: photo from {day}. " + ". ".join(note), flush=True)


def main():
    a = argparse.ArgumentParser(description=__doc__)
    a.add_argument("ids", nargs="*")
    a.add_argument("--out", type=Path, default=HERE.parent / "web/public/courses")
    a.add_argument("--cache", type=Path, default=HERE / "cache/dress")
    args = a.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    looks = json.loads((HERE / "looks.json").read_text())
    cards = json.loads((HERE / "scorecards.json").read_text())
    for spec in json.loads((HERE / "courses.json").read_text()):
        if args.ids and spec["id"] not in args.ids:
            continue
        dress(spec, looks.get(spec["id"], {}), cards.get(spec["id"]), args.out / spec["id"], args.cache)


if __name__ == "__main__":
    sys.exit(main())
