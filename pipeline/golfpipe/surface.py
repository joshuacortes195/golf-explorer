import numpy as np
import shapely
from shapely.geometry import Polygon
from shapely.ops import unary_union

from .osm import ocean, polygons

ROUGH, FAIRWAY, GREEN, TEE, BUNKER, WATER, PATH, WOODS, OUTSIDE = range(9)
NAMES = ["rough", "fairway", "green", "tee", "bunker", "water", "path", "woods", "outside"]
CELL = 0.5
PATH_WIDTH = 2.4


# marks every cell whose middle falls inside a shape. row 0 is the north edge
def burn(geom, rows, cols, cell, size_x, size_z):
    out = np.zeros((rows, cols), bool)
    if geom.is_empty:
        return out
    parts = list(geom.geoms) if hasattr(geom, "geoms") else [geom]
    for g in parts:
        if g.is_empty or g.area == 0:
            continue
        x0, z0, x1, z1 = g.bounds
        c0 = max(int((x0 + size_x / 2) / cell) - 1, 0)
        c1 = min(int((x1 + size_x / 2) / cell) + 2, cols)
        r0 = max(int((z0 + size_z / 2) / cell) - 1, 0)
        r1 = min(int((z1 + size_z / 2) / cell) + 2, rows)
        if c0 >= c1 or r0 >= r1:
            continue
        x = (np.arange(c0, c1) + 0.5) * cell - size_x / 2
        z = (np.arange(r0, r1) + 0.5) * cell - size_z / 2
        xx, zz = np.meshgrid(x, z)
        shapely.prepare(g)
        out[r0:r1, c0:c1] |= shapely.contains_xy(g, xx, zz)
    return out


# gathers map shapes into one shape per kind of ground
def shapes(feats, frame, area):
    def pick(test):
        got = polygons(feats, test)
        return unary_union([f.geom for f in got]) if got else Polygon()

    box = shapely.box(-frame.size_x / 2, -frame.size_z / 2, frame.size_x / 2, frame.size_z / 2)
    golf = lambda *names: pick(lambda t: t.get("golf") in names)
    paths = [f.geom for f in feats if f.tags.get("golf") in ("cartpath", "path")
             or (f.tags.get("golf_cart") in ("yes", "designated") and "highway" in f.tags)]
    lines = [p.buffer(PATH_WIDTH / 2) if p.geom_type == "LineString" else p for p in paths]
    s = {
        "course": area,
        # the course next door still gets drawn as golf ground
        "neighbours": pick(lambda t: t.get("leisure") == "golf_course"),
        "fairway": golf("fairway", "driving_range"),
        "green": golf("green"),
        "tee": golf("tee"),
        "bunker": golf("bunker"),
        "ponds": pick(lambda t: t.get("golf") in ("water_hazard", "lateral_water_hazard") or t.get("natural") == "water"),
        "ocean": ocean(feats, box),
        "path": unary_union(lines) if lines else Polygon(),
        "woods": pick(lambda t: t.get("natural") in ("wood", "scrub") or t.get("landuse") == "forest"),
        "building": pick(lambda t: t.get("building") not in (None, "no")),
        "parking": pick(lambda t: t.get("amenity") == "parking"),
    }
    return s


# paints the shapes in order, later ones win
def paint(s, frame, canopy=None):
    cols, rows = int(frame.size_x / CELL), int(frame.size_z / CELL)
    cut = lambda g: burn(g, rows, cols, CELL, frame.size_x, frame.size_z)
    out = np.full((rows, cols), OUTSIDE, np.uint8)
    golf_ground = cut(unary_union([s["course"], s["neighbours"]]))
    out[golf_ground] = ROUGH
    # thick tree cover seen by the laser counts as woods too, but only over rough
    out[cut(s["woods"]) & golf_ground] = WOODS
    if canopy is not None:
        out[canopy & (out == ROUGH)] = WOODS
    out[cut(unary_union([s["building"], s["parking"]]))] = OUTSIDE
    out[cut(s["fairway"])] = FAIRWAY
    out[cut(s["path"])] = PATH
    out[cut(s["ponds"])] = WATER
    out[cut(s["tee"])] = TEE
    out[cut(s["bunker"])] = BUNKER
    # greens go on top of bunkers so a sloppy bunker outline can't eat a green edge
    out[cut(s["green"])] = GREEN
    # unless the bunker really sits inside the green
    inside = [b for b in getattr(s["bunker"], "geoms", [s["bunker"]])
              if b.area > 0 and b.intersection(s["green"]).area > 0.8 * b.area]
    if inside:
        out[cut(unary_union(inside))] = BUNKER
    return out
