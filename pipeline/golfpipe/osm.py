import json
import re
import time
from pathlib import Path

import numpy as np
import shapely
from shapely.geometry import LineString, Polygon
from shapely.ops import linemerge, polygonize, unary_union

from .net import fetch

SERVERS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]


# asks overpass for everything we draw, and saves the answer so we only ask once
def download(bbox, cache: Path):
    if cache.exists():
        data = json.loads(cache.read_text())
        # only good if it was for this same box
        if data.get("asked") == list(bbox):
            return data
    box = ",".join(f"{v:.6f}" for v in bbox)
    keys = ['"golf"', '"leisure"="golf_course"', '"natural"', '"building"', '"highway"',
            '"amenity"="parking"', '"landuse"', '"waterway"']
    body = "".join(f"way[{k}]({box});relation[{k}]({box});" for k in keys)
    data = overpass(f"[out:json][timeout:120];({body});out geom;")
    data["asked"] = list(bbox)
    cache.write_text(json.dumps(data))
    return data


# sends one question to overpass and keeps trying, slower each time
def overpass(query, empty_ok=False):
    for i in range(8):
        try:
            data = fetch(SERVERS[i % 2], tries=1, timeout=150, data={"data": query}).json()
            # a busy server can answer 200 with a remark and no data
            if "remark" not in data and (data.get("elements") or empty_ok and "elements" in data):
                return data
        except (RuntimeError, ValueError) as e:
            print("  overpass busy:", e)
        time.sleep(15 * (i + 1))
    raise RuntimeError("overpass never answered")


# one mapped thing, already in local metres
class Feature:
    def __init__(self, tags, geom, osm_id):
        self.tags, self.geom, self.id = tags, geom, osm_id


def _ring(frame, pts):
    x, z = frame.from_lonlat([p["lon"] for p in pts], [p["lat"] for p in pts])
    return np.column_stack([x, z])


# turns raw overpass json into shapes. closed ways become polygons,
# relations get stitched from their outer and inner pieces
def features(data, frame):
    out = []
    for el in data["elements"]:
        tags = el.get("tags", {})
        if el["type"] == "way" and el.get("geometry"):
            pts = _ring(frame, el["geometry"])
            line_like = tags.get("golf") in ("hole", "cartpath", "path") or "highway" in tags \
                or tags.get("natural") == "coastline" or "waterway" in tags
            closed = len(pts) > 3 and np.allclose(pts[0], pts[-1])
            if closed and not (line_like and tags.get("area") != "yes"):
                geom = shapely.make_valid(Polygon(pts))
            elif len(pts) > 1:
                geom = LineString(pts)
            else:
                continue
            out.append(Feature(tags, geom, f"way/{el['id']}"))
        elif el["type"] == "relation":
            parts = {"outer": [], "inner": []}
            for m in el.get("members", []):
                if m["type"] == "way" and m.get("geometry"):
                    role = "inner" if m.get("role") == "inner" else "outer"
                    parts[role].append(LineString(_ring(frame, m["geometry"])))
            outer = unary_union(list(polygonize(unary_union(parts["outer"])))) if parts["outer"] else None
            if outer is None or outer.is_empty:
                continue
            if parts["inner"]:
                outer = outer.difference(unary_union(list(polygonize(unary_union(parts["inner"])))))
            out.append(Feature(tags, outer, f"relation/{el['id']}"))
    return out


def polygons(feats, test):
    return [f for f in feats if f.geom.geom_type in ("Polygon", "MultiPolygon", "GeometryCollection") and test(f.tags)]


# the sea. coastline ways always have water on their right hand side,
# so cut the box along them and keep the pieces on the right
def ocean(feats, box):
    lines = [f.geom for f in feats if f.tags.get("natural") == "coastline"]
    lines = [l for l in lines if l.intersects(box)]
    if not lines:
        return Polygon()
    merged = unary_union(lines)
    pieces = polygonize(unary_union([merged.intersection(box), box.boundary]))
    joined = linemerge(lines) if len(lines) > 1 else lines[0]
    runs = list(joined.geoms) if joined.geom_type == "MultiLineString" else [joined]
    wet = []
    for piece in pieces:
        p = piece.representative_point()
        run = min(runs, key=lambda r: r.distance(p))
        # look at which side of the nearest bit of coast this piece is on
        d = run.project(p)
        a, b = run.interpolate(max(d - 1, 0)), run.interpolate(min(d + 1, run.length))
        # z points south here, so a positive cross product means right hand side
        cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
        if cross > 0:
            wet.append(piece)
    return unary_union(wet) if wet else Polygon()


# finds the course outline by name
def course_area(feats, name):
    want = name.lower()
    hits = [f for f in polygons(feats, lambda t: t.get("leisure") == "golf_course")
            if want in f.tags.get("name", "").lower()]
    if not hits:
        names = [f.tags.get("name") for f in feats if f.tags.get("leisure") == "golf_course"]
        raise ValueError(f"no golf course called {name!r} in the box, found {names}")
    return unary_union([h.geom for h in hits])


# pulls out the holes of one course: number, par, line, tee, pin and green outline
def holes(feats, area, course_tag=None):
    greens = polygons(feats, lambda t: t.get("golf") == "green")
    tees = polygons(feats, lambda t: t.get("golf") == "tee")
    found, notes = {}, []
    for f in feats:
        t = f.tags
        if t.get("golf") != "hole" or f.geom.geom_type != "LineString":
            continue
        # keep the ones on this course. a name tag wins, otherwise the line has to sit inside the outline
        tag = t.get("golf:course:name")
        share = f.geom.intersection(area).length / f.geom.length
        if (course_tag and tag and course_tag.lower() not in tag.lower()) or share < 0.6:
            continue
        num = re.match(r"\d+", t.get("ref", ""))
        par = re.match(r"\d+", t.get("par", ""))
        if not num or not par:
            notes.append(f"{f.id} has no number or par, skipped")
            continue
        num, par = int(num.group()), int(par.group())
        pts = np.array(f.geom.coords)
        # lines should run tee to green. flip it if the start is on a green and the end isn't
        d_start = min(g.geom.distance(shapely.Point(pts[0])) for g in greens)
        d_end = min(g.geom.distance(shapely.Point(pts[-1])) for g in greens)
        tee_end = min((g.geom.distance(shapely.Point(pts[-1])) for g in tees), default=1e9)
        if d_start < 5 and d_end > 5 and tee_end < 15:
            pts = pts[::-1]
            notes.append(f"hole {num} was drawn green to tee, flipped")
        green = min(greens, key=lambda g: g.geom.distance(shapely.Point(pts[-1])))
        gap = green.geom.distance(shapely.Point(pts[-1]))
        if gap > 20:
            notes.append(f"hole {num} ends {gap:.0f} m from the nearest green, skipped")
            continue
        poly = green.geom if green.geom.geom_type == "Polygon" else max(
            (g for g in green.geom.geoms if g.geom_type == "Polygon"), key=lambda g: g.area)
        # middle of the green, unless the green bends so much that the middle is off it
        pin = poly.centroid if poly.contains(poly.centroid) else poly.representative_point()
        item = {"number": num, "par": par,
                "line": [[round(float(x), 2), round(float(z), 2)] for x, z in pts],
                "tee": [round(float(v), 2) for v in pts[0]],
                "pin": [round(pin.x, 2), round(pin.y, 2)],
                "green": [[round(float(x), 2), round(float(z), 2)] for x, z in poly.exterior.coords[:-1]],
                "_share": share, "_id": f.id}
        if num in found:
            notes.append(f"hole {num} mapped twice ({found[num]['_id']} and {f.id}), kept the one further inside")
            if found[num]["_share"] >= share:
                continue
        found[num] = item
    clean = [{k: v for k, v in found[n].items() if k[0] != "_"} for n in sorted(found)]
    return clean, notes
