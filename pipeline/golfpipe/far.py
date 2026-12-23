import io
import json

import numpy as np
import shapely
from PIL import Image
from scipy import ndimage
from scipy.spatial import cKDTree

from .ground import sample
from .net import fetch
from .osm import features, ocean, overpass
from .surface import burn

HALF = 3000
CELL = 20
ELEVATION = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage"
LANDCOVER = "https://www.mrlc.gov/geoserver/mrlc_display/NLCD_2021_Land_Cover_L48/wms"
TIDES = "https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/{}/datums.json?units=metric"
OPEN, TREES, BUILT, WET = range(4)

# land cover colours and what we call them. mowed ground like golf courses (221, 201, 201) counts as open
COLOURS = [
    ((71, 107, 160), WET), ((221, 201, 201), OPEN), ((216, 147, 130), BUILT), ((237, 0, 0), BUILT),
    ((170, 0, 0), BUILT), ((178, 173, 163), OPEN), ((104, 170, 99), TREES), ((28, 99, 48), TREES),
    ((181, 201, 142), TREES), ((204, 186, 124), OPEN), ((226, 226, 193), OPEN), ((219, 216, 61), OPEN),
    ((170, 112, 40), OPEN), ((186, 216, 234), TREES), ((112, 163, 186), OPEN),
]


# saves a download so reruns don't bother the servers
def _saved(path, get):
    if not path.exists():
        path.write_bytes(get())
    return path.read_bytes()


def _image(url, args):
    return fetch(url + "?" + "&".join(f"{k}={v}" for k, v in args.items()), timeout=120).content


# national elevation model on our own axes, one height per far corner
def elevation(frame, cache):
    # 5 m pixels, with the pixel middles landing on our corners. asking for 10 m makes the
    # server switch to an older model that sat 0.4 m too high at Los Verdes
    n, r = 2 * HALF // 5 + 1, HALF + 2.5
    box = f"{frame.e0 - r},{frame.n0 - r},{frame.e0 + r},{frame.n0 + r}"
    raw = _saved(cache / f"{frame.e0}-{frame.n0}-far.tif", lambda: _image(ELEVATION, {
        "bbox": box, "bboxSR": frame.epsg, "imageSR": frame.epsg, "size": f"{n},{n}", "format": "tiff",
        # naming the empty value matters, without it the server smears garbage along the shore
        "pixelType": "F32", "noData": -9999, "interpolation": "RSP_BilinearInterpolation", "f": "image"}))
    a = np.array(Image.open(io.BytesIO(raw))).astype(np.float32)
    a[~np.isfinite(a) | (a < -500) | (a > 9000)] = np.nan
    # soften a little before taking every fourth pixel, so ridges don't turn into teeth
    known = np.isfinite(a)
    weight = ndimage.gaussian_filter(known.astype(float), 1.5)
    soft = ndimage.gaussian_filter(np.where(known, a, 0), 1.5) / np.maximum(weight, 1e-9)
    return np.where(known, soft, np.nan)[::4, ::4]


# open, trees, built up or water for each far cell
def landcover(frame, cache):
    n = 2 * HALF // CELL
    box = f"{frame.e0 - HALF},{frame.n0 - HALF},{frame.e0 + HALF},{frame.n0 + HALF}"
    raw = _saved(cache / f"{frame.e0}-{frame.n0}-far-land.tif", lambda: _image(LANDCOVER, {
        "service": "WMS", "version": "1.1.1", "request": "GetMap", "layers": "NLCD_2021_Land_Cover_L48",
        "styles": "", "srs": f"EPSG:{frame.epsg}", "bbox": box, "width": n, "height": n, "format": "image/geotiff"}))
    rgb = np.array(Image.open(io.BytesIO(raw)).convert("RGB"), int)
    # match each pixel to the closest colour in the official legend
    legend = np.array([c for c, _ in COLOURS])
    best = ((rgb[:, :, None] - legend) ** 2).sum(-1).argmin(-1)
    return np.array([k for _, k in COLOURS], np.uint8)[best]


# the coastline for the big box
def sea_shape(frame, cache):
    path = cache / f"{frame.e0}-{frame.n0}-far-coast.json"
    if not path.exists():
        lon, lat = frame.to_lonlat([-HALF, HALF, -HALF, HALF], [-HALF, -HALF, HALF, HALF])
        box = f"{min(lat):.5f},{min(lon):.5f},{max(lat):.5f},{max(lon):.5f}"
        # an empty answer is fine here, plenty of courses are nowhere near the sea
        path.write_text(json.dumps(overpass(f'[out:json][timeout:60];way["natural"="coastline"]({box});out geom;', True)))
    # one cell bigger than the box, so corners right on the rim count too
    r = HALF + CELL
    return ocean(features(json.loads(path.read_text()), frame), shapely.box(-r, -r, r, r))


# average sea level at a tide gauge, in the same height system as the ground
def mean_sea(station):
    d = {x["name"]: x["value"] for x in fetch(TIDES.format(station)).json()["datums"]}
    return round(d["MSL"] - d["NAVD88"], 3)


# builds the coarse land around the course and glues it to the course edge
def build(frame, course, gap, sea_level, cache):
    n = 2 * HALF // CELL + 1
    line = np.arange(n) * CELL - HALF
    xx, zz = np.meshgrid(line.astype(float), line.astype(float))
    model = elevation(frame, cache)
    land = landcover(frame, cache)

    # compare with the course wherever both exist, this shows if the two agree on height
    hx, hz = frame.size_x / 2, frame.size_z / 2
    inside = (np.abs(xx) <= hx) & (np.abs(zz) <= hz)
    mine = sample(course, frame, xx[inside], zz[inside])
    seen = ~gap[(zz[inside] + hz).astype(int), (xx[inside] + hx).astype(int)]
    off = (mine - model[inside])[seen]
    off = off[np.isfinite(off)]

    sea = sea_shape(frame, cache)
    wet = burn(sea, n, n, CELL, 2 * HALF + CELL, 2 * HALF + CELL)
    if sea_level is None:
        wet[:] = False
    height = model.copy()
    height[inside] = mine
    # spots with no height that aren't sea take the nearest height we do have
    blank = np.isnan(height) & ~wet
    if blank.any():
        near = ndimage.distance_transform_edt(np.isnan(height), return_distances=False, return_indices=True)
        height[blank] = height[tuple(i[blank] for i in near)]

    # outside the box, bend the big model to meet the course edge and let that fade over 200 m
    edge = inside & ((np.abs(xx) == hx) | (np.abs(zz) == hz))
    miss = np.nan_to_num(height[edge] - model[edge])
    out = ~inside
    dist, who = cKDTree(np.column_stack([xx[edge], zz[edge]])).query(np.column_stack([xx[out], zz[out]]), k=4)
    w = 1 / np.maximum(dist, 1) ** 2
    pull = (miss[who] * w).sum(1) / w.sum(1)
    t = np.clip(dist[:, 0] / 200, 0, 1)
    height[out] += pull * (1 - t * t * (3 - 2 * t))
    if sea_level is not None:
        height[wet & out] = sea_level
        cells = burn(sea, n - 1, n - 1, CELL, 2 * HALF, 2 * HALF)
        land[cells] = WET

    # walk the course edge every metre and see how far the coarse line strays from it
    a, b = np.arange(-hx, hx + 1), np.arange(-hz, hz + 1)
    ex = np.concatenate([a, a, 0 * b - hx, 0 * b + hx])
    ez = np.concatenate([0 * a - hz, 0 * a + hz, b, b])
    big = type("Big", (), {"size_x": 2 * HALF / CELL, "size_z": 2 * HALF / CELL})
    seam = sample(height, big, ex / CELL, ez / CELL) - sample(course, frame, ex, ez)
    corner = (ex % CELL == 0) & (ez % CELL == 0)
    report = {
        "modelMinusCourseMedian": round(float(-np.median(off)), 3),
        "modelMinusCourseMedianAbs": round(float(np.median(np.abs(off))), 3), "comparedSpots": int(len(off)),
        "seamAtSharedCorners": round(float(np.abs(seam[corner]).max()), 4),
        "seamBetweenCornersRms": round(float(np.sqrt((seam ** 2).mean())), 3),
        "seamBetweenCornersP95": round(float(np.quantile(np.abs(seam), 0.95)), 3),
        "seamBetweenCornersMax": round(float(np.abs(seam).max()), 3),
        "landShare": {k: round(float((land == i).mean()), 4) for i, k in enumerate(("open", "trees", "built", "water"))},
    }
    return {"height": height, "land": land, "cell": CELL, "sea": sea_level if wet.any() else None}, report
