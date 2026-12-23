"""turns a course name and a box on the map into the files the web page loads"""
import argparse
import json
import os
import shutil
import time
from pathlib import Path

import numpy as np
from scipy import ndimage
from shapely.affinity import translate

from golfpipe import align, ept, far, files, ground, osm, picture, pins, surface, trees
from golfpipe.net import fetch
from golfpipe.project import Frame

HERE = Path(__file__).parent
OUT = HERE.parent / "web" / "public" / "courses"
CREDITS = [
    "Ground and trees: USGS 3D Elevation Program lidar, public domain, courtesy of the U.S. Geological Survey",
    "Land around the course: USGS 3DEP elevation and NLCD 2021 land cover, public domain. Sea level: NOAA tide gauges",
    "Course map: © OpenStreetMap contributors, Open Database License (ODbL), openstreetmap.org/copyright",
]
FOOTPRINTS = "https://raw.githubusercontent.com/hobuinc/usgs-lidar/master/boundaries/resources.geojson"


# the saved courses
def presets():
    return json.loads((HERE / "courses.json").read_text())


# lists the lidar surveys that cover a box, for when you don't know which one to use
def find_lidar(bbox):
    import shapely
    from shapely.geometry import shape
    s, w, n, e = bbox
    box = shapely.box(w, s, e, n)
    for f in fetch(FOOTPRINTS).json()["features"]:
        g = shapely.make_valid(shape(f["geometry"]))
        if g.intersects(box):
            p = f["properties"]
            print(f"{p['name']}  covers {g.intersection(box).area / box.area:.0%}  {p.get('count', 0) / 1e9:.1f} billion points")


# works out the flat level of the sea or a pond
def water_levels(h, masks, shapes_, blocks, frame):
    level = None
    if masks["ocean"].any():
        wet = []
        for r, c, nz, nx, x0, z0, _ in ground.chunks(blocks, frame, 0.0):
            m = masks["ocean"][r:r + nz, c:c + nx]
            if m.any():
                p = blocks.read(x0, z0, x0 + nx, z0 + nz)
                p = p[np.isin(p["cls"], ground.WATER)]
                ci, ri = (p["x"] - x0).astype(int), (p["z"] - z0).astype(int)
                wet.append(p["h"][m[ri, ci]])
        wet = np.concatenate(wet)
        # laser hits marked as water tell us the sea level that day. no hits, use the lowest ground
        level = float(np.median(wet)) if len(wet) > 100 else float(np.nanquantile(h[masks["ocean"]], 0.02))
        # only flood what is really low, so a sloppy coastline can't drown a cliff
        flood = masks["ocean"] & ~(h > level + 0.3)
        h = np.where(flood, level, h)
        masks["sea"] = flood
    # each pond gets one flat level, taken from the low side of its bank
    for g in getattr(shapes_["ponds"], "geoms", [shapes_["ponds"]]):
        if g.area < 5:
            continue
        m = node_mask(g, frame)
        rim = ndimage.binary_dilation(m, iterations=2) & np.isfinite(h)
        if m.any() and rim.any():
            h = np.where(m, np.quantile(h[rim], 0.05), h)
    return h, level


# which grid corners fall inside a shape
def node_mask(geom, frame):
    # same painter as the surface grid, with the box grown by half a cell so cell middles land on corners
    return surface.burn(geom, frame.size_z + 1, frame.size_x + 1, 1.0, frame.size_x + 1, frame.size_z + 1)


# the slow part: test the ground fit, compare flight lines, then make the real grid.
# the answer is saved so changing trees or map stuff doesn't redo it
def measured_ground(blocks, frame, ease, masks, cache, say, settings):
    save = cache / "ground.npz"
    key = json.dumps({**settings, "rough": ground.ROUGH_FIT})
    if save.exists():
        old = np.load(save)
        if str(old["key"]) == key:
            say("using the saved ground grid")
            return old["h"], old["se"], old["seen"], json.loads(str(old["heldout"])), json.loads(str(old["lines"]))
    green = tuple(settings["green"])
    # first pass leaves out 5% of the points and tries to guess them
    held, _, _ = ground.grid(blocks, frame, ease, skip=(1,), green=green)
    heldout = ground.check(blocks, frame, held, {"everywhere": np.ones(held.shape, bool), **masks})
    say("held out points", json.dumps(heldout))
    del held
    lines = ground.line_error(blocks, frame, {k: masks[k] for k in ("green", "fairway")})
    say("line against line", json.dumps(lines))
    # second pass uses everything
    h, se, seen = ground.grid(blocks, frame, ease, green=green)
    np.savez(save, h=h, se=se, seen=seen, key=key, heldout=json.dumps(heldout), lines=json.dumps(lines))
    return h, se, seen, heldout, lines


# the whole chain for one course
def build(spec, cache_root, out_root, checks, keep=False):
    t0 = time.time()
    say = lambda *a: print(f"[{time.time() - t0:5.0f}s]", *a, flush=True)
    cache = cache_root / spec["id"]
    cache.mkdir(parents=True, exist_ok=True)
    frame = Frame(*spec["bbox"])
    # some older surveys use their own class numbers, the preset can name extra ground ones
    ground.GROUND = (2, 8, *spec.get("groundClasses", []))
    say(spec["name"], f"{frame.size_x} x {frame.size_z} m, epsg {frame.epsg}")

    feats = osm.features(osm.download(spec["bbox"], cache / "osm.json"), frame)
    blocks, survey = ept.stream(spec["dataset"], frame, cache, spec.get("unit", 1.0))
    say("points ready, flown", survey["days"])

    # line the map up with the laser scan using the bunkers
    total, count = align.brightness(blocks, frame)
    shift, score = align.best_shift(total, count, surface.shapes(feats, frame, osm.course_area(feats, spec["match"]))["bunker"], frame)
    mid = score.shape[0] // 2
    lined = {"east": shift[0], "south": shift[1], "scoreAtBest": round(float(score.max()), 4),
             "scoreAtZero": round(float(score[mid, mid]), 4), "applied": bool(np.hypot(*shift) <= 4)}
    say("map slide", lined)
    if lined["applied"]:
        for f in feats:
            f.geom = translate(f.geom, *shift)

    area = osm.course_area(feats, spec["match"])
    shp = surface.shapes(feats, frame, area)
    holes, notes = osm.holes(feats, area, spec.get("holeTag"))
    say(f"{len(holes)} holes, par {sum(h['par'] for h in holes)}", notes or "")
    masks = {k: node_mask(shp[k], frame) for k in ("course", "green", "fairway", "bunker", "ocean", "building")}
    # greens fade from the edge fit to the green fit over the first two metres
    ease = np.clip(ndimage.distance_transform_edt(masks["green"]) / 2.0, 0, 1)

    test = {k: masks[k] for k in ("course", "green", "fairway", "bunker")}
    h, se, seen, heldout, lines = measured_ground(blocks, frame, ease, test, cache, say, {
        "green": spec.get("greenFit", ground.GREEN_FIT), "classes": ground.GROUND, "slide": shift, "bbox": spec["bbox"]})
    gap = np.isnan(h)
    # scatter part plus the offset part, which shrinks with more flight lines
    offset = next((v["sigmaPerLine"] for v in (lines["fairway"], lines["green"]) if v), 0.03)
    err = np.sqrt(np.nan_to_num(se) ** 2 + offset ** 2 / seen)
    h, sea = water_levels(h, masks, shp, blocks, frame)
    full = ground.fill(h)
    say(f"ground done, {gap.mean():.1%} filled in, heights {full.min():.1f} to {full.max():.1f} m")

    # move each pin from the middle of the green to the flattest sensible spot
    middle = [round(float(pins.slope_at(full, frame, *hole["pin"])[0]), 2) for hole in holes]
    for hole in holes:
        hole["pin"], hole["pinSlope"] = pins.choose(full, frame, hole["green"])
    say("slope at the pins", [hole["pinSlope"] for hole in holes], "middle of the green was", middle)

    # trees
    top, hits, split = trees.canopy(blocks, frame, full)
    cols, rows = int(frame.size_x / surface.CELL), int(frame.size_z / surface.CELL)
    roofs = surface.burn(shp["building"], rows, cols, surface.CELL, frame.size_x, frame.size_z)
    found, dropped = trees.find(top, hits, split, roofs, lambda x, z: ground.sample(full, frame, x, z), frame)
    say(f"{len(found)} trees, {dropped} tall things turned down")

    # the land around the course. sea level comes from the scan if it saw the sea, otherwise a tide gauge
    if sea is None and spec.get("tideStation"):
        sea = far.mean_sea(spec["tideStation"])
    around, far_report = far.build(frame, full, gap, sea, cache)
    say("far ground", json.dumps(far_report))

    # ground types
    surf = surface.paint(shp, frame, trees.thick(top, roofs))
    if "sea" in masks:
        wet = np.repeat(np.repeat(masks["sea"][:-1, :-1], 2, 0), 2, 1)
        surf[wet] = surface.WATER
    share = {surface.NAMES[i]: round(float((surf == i).mean()), 4) for i in range(9)}

    # how many ground points per square metre on the course itself
    seen_pts = sum(int(masks["course"][r:r + nz, c:c + nx][
        (p["z"] - z0).astype(int).clip(0, nz - 1), (p["x"] - x0).astype(int).clip(0, nx - 1)].sum())
        for r, c, nz, nx, x0, z0, p in ground.chunks(blocks, frame, 0.0))
    density = round(seen_pts / float(masks["course"].sum()), 2)
    days = sorted(d for d in survey["days"] if d != "None")
    lidar = {"dataset": spec["dataset"], "year": int(days[0][:4]) if days else spec.get("year"),
             "groundPointsPerM2": density, "flown": days,
             "heldOutRmse": {"course": heldout["course"]["rmse"], "greens": heldout["green"]["rmse"]}}
    if spec.get("note"):
        lidar["note"] = spec["note"]

    meta = {k: spec[k] for k in ("id", "name", "place")}
    folder = out_root / spec["id"]
    files.write(folder, meta, frame, full, err, gap, surf, surface.CELL, found, holes, lidar, CREDITS, around)
    broken = files.problems(folder)
    size = {f.name: f.stat().st_size for f in sorted(folder.iterdir()) if f.is_file()}

    on = lambda m, a: round(float(np.median(a[m & ~gap])), 4) if (m & ~gap).any() else None
    result = {"id": spec["id"], "survey": survey, "mapSlide": lined, "heldOut": heldout, "lineAgainstLine": lines,
              "typicalSigma": {k: on(masks[k], err) for k in ("course", "green", "fairway")},
              "scatterOnlySigma": {k: on(masks[k], se) for k in ("course", "green", "fairway")},
              "filledIn": {"everywhere": round(float(gap.mean()), 4), "course": round(float(gap[masks["course"]].mean()), 4),
                           "green": round(float(gap[masks["green"]].mean()), 4)},
              "seaLevel": around["sea"], "far": far_report, "groundPointsPerM2": density, "trees": len(found), "surfaceShare": share,
              "holeNotes": notes,
              "pinSlope": {h_["number"]: {"pin": h_["pinSlope"], "middleOfGreen": m} for h_, m in zip(holes, middle)}, "bytes": size, "problems": broken}
    (HERE / "results").mkdir(exist_ok=True)
    (HERE / "results" / f"{spec['id']}.json").write_text(json.dumps(result, indent=1))

    # pictures to look at
    checks.mkdir(exist_ok=True)
    picture.draw(checks / f"{spec['id']}.jpg", frame, full, surf, surface.CELL, found, holes, show_trees=False)
    picture.draw(checks / f"{spec['id']}-trees.jpg", frame, full, surf, surface.CELL, found, holes, tint=0.35)
    picture.draw_far(checks / f"{spec['id']}-far.jpg", frame, full, around)
    # and a close up of the green with the most bunkers around it
    sand = np.array([(surf[int((h_["pin"][1] + frame.size_z / 2) * 2) - 60:, :][:120,
                      max(int((h_["pin"][0] + frame.size_x / 2) * 2) - 60, 0):][:, :120] == 4).sum() for h_ in holes])
    x, z = holes[int(sand.argmax())]["pin"]
    picture.draw(checks / f"{spec['id']}-green.jpg", frame, full, surf, surface.CELL, found, holes,
                 window=(x - 70, z - 70, x + 70, z + 70), scale=5, tint=0.3)
    # the laser points are big, so clear them out once the course is good
    if not broken and not keep:
        for d in ("laz", "blocks"):
            shutil.rmtree(cache / d, ignore_errors=True)
        (cache / "points.json").unlink(missing_ok=True)
    say("done", f"{sum(size.values()) / 1e6:.1f} MB", "problems:", broken or "none")
    return not broken


def main():
    a = argparse.ArgumentParser(description=__doc__)
    a.add_argument("ids", nargs="*", help="courses from courses.json, or leave empty and use --bbox")
    a.add_argument("--id")
    a.add_argument("--name", help="course name as it should show up")
    a.add_argument("--match", help="part of the name OpenStreetMap uses, defaults to --name")
    a.add_argument("--place", default="")
    a.add_argument("--bbox", nargs=4, type=float, metavar=("SOUTH", "WEST", "NORTH", "EAST"))
    a.add_argument("--dataset", help="folder name in the usgs lidar bucket")
    a.add_argument("--unit", type=float, default=1.0, help="metres per height unit, 0.3048006096 for us feet")
    a.add_argument("--find-lidar", action="store_true", help="just list surveys that cover --bbox")
    a.add_argument("--cache", type=Path, default=Path(os.environ.get("GOLF_CACHE", HERE / "cache")))
    a.add_argument("--out", type=Path, default=OUT)
    a.add_argument("--checks", type=Path, default=HERE / "checks")
    a.add_argument("--tide-station", help="noaa gauge number for sea level, only for courses near the coast")
    a.add_argument("--keep", action="store_true", help="keep the laser points on disk for quick reruns")
    args = a.parse_args()

    if args.find_lidar:
        if not args.bbox:
            a.error("--find-lidar needs --bbox")
        return find_lidar(args.bbox)
    known = {c["id"]: c for c in presets()}
    if args.ids:
        missing = [i for i in args.ids if i not in known]
        if missing:
            a.error(f"not in courses.json: {', '.join(missing)}")
        todo = [known[i] for i in args.ids]
    elif args.id and args.name and args.bbox and args.dataset:
        todo = [{"id": args.id, "name": args.name, "place": args.place, "match": args.match or args.name,
                 "bbox": args.bbox, "dataset": args.dataset, "unit": args.unit,
                 "tideStation": args.tide_station}]
    else:
        a.error("give course ids, or all of --id --name --bbox --dataset")
    ok = [build(c, args.cache, args.out, args.checks, args.keep) for c in todo]
    raise SystemExit(0 if all(ok) else 1)


if __name__ == "__main__":
    main()
